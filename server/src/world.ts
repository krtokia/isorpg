import { RULES } from '../../shared/src/generated/tables.js'
import { applyFrontReduction, attackDamage, COMBAT, isFrontAttack, magicDamage, poisonChance, poisonDamage, reflectedDamage } from '../../shared/src/combat.js'
import type { AttackType } from '../../shared/src/combat.js'
import { dungeonFloor, FLOOR_BY_MAP } from '../../shared/src/floors.js'
import type { Waystone } from '../../shared/src/floors.js'
import { DESTINATIONS, landingTiles } from '../../shared/src/travel.js'
import type { DestinationId } from '../../shared/src/travel.js'
import { ZONE_BY_ID } from '../../shared/src/zones.js'
import { isTrophy } from '../../shared/src/boss-gear.js'
import { bossAction, resetBoss, tickBossHealing } from './boss.js'
import { isMorph, MORPH_DURATION_MS, MORPHS } from '../../shared/src/morph.js'
import type { MorphId } from '../../shared/src/morph.js'
import type { DerivedStats } from '../../shared/src/stats.js'
import { canRaiseStat, CREATION_POINTS, spentPoints, basicRange, movementMs, deriveStats, mpRecovery, noAllocation, pointsLeft, REGEN_MS, resetPrice } from '../../shared/src/stats.js'
import { beginCast, finishCast, learnError, tickKeeperEffects, visibleEnemy } from './magic.js'
import type { Aim } from './magic.js'
import { availability, isKeeperBuff, learnedSkills, isSkill, JOBS, MAGIC, SKILLS } from '../../shared/src/skills.js'
import {
  acceptsGear, gearSpec, isTwoHanded, isBoss, equipDestination, enhancementType, wornSlot, BUFF_ITEMS, deathXpLoss, DROP_LIFETIME_MS, enhancementChance, gainXp, gearName,
  isGear, isScroll, isBlessed, isWard, scrollGain, ITEMS, MAP_COMBAT, HEAL_ITEMS, monsterStats, PLAYER_STEP_MS, POTION_COOLDOWN_MS, RETURN_CAST_MS, rollDamage, rollLoot,
  BUFFS, SPEED_BUFFS, xpNeeded,
} from '../../shared/src/content.js'
import { maintainsBuff } from '../../shared/src/auto.js'
import type { AutoAction } from '../../shared/src/auto.js'
import type { Binding, BuffId, BuffTimes, ConsumableId, ItemId, MonsterKind } from '../../shared/src/content.js'
import {
  floorEntrance, distance, exitAt, facing, FIELD_MAP, MAPS, inWitchRoom, isSideMap, sideSection, isMonsterWalkable, isSafe, isWalkable, MAP_IDS, MERCHANT, samePoint, SPAWN,
} from '../../shared/src/map.js'
import type { MapId, Point } from '../../shared/src/map.js'
import { canStep, findPath, findPathToAny, lineClear, neighbors } from '../../shared/src/path.js'
import type { Walkable } from '../../shared/src/path.js'
import type { BossWarning, GameMessage, DropView, GameEvent, MonsterView, PlayerView, ServerMessage } from '../../shared/src/protocol.js'
import { resetEmptyWitchRoom, strikeImage, witchAction } from './witch.js'
import { arrive, position, stepTo } from './motion.js'
import type { Motion } from './motion.js'
import { autoDrops, autoSupplies, autoTargets, autoWalkable } from './auto.js'
import { addToBag, bagCapacity, bagSlots, canAddToBag, consume, equippedGear, wearsGoldEarring, removeGear } from './bag.js'
import { restoreBag } from './progress.js'
import type { Progress } from './progress.js'

type Intent = { type: 'move'; path: Point[] }
  | { type: 'attack' | 'pickup'; id: string; target?: Point; path: Point[] }
  | { type: 'shopOpen'; target?: Point; path: Point[] }

export interface Player extends Omit<Progress, 'buffs' | 'skillCooldowns' | 'morphRemainingMs'>, Motion {
  id: string
  name: string
  poisonTickAt?: number
  slowedUntil?: number
  stunnedUntil?: number
  attackAt: number
  morphUntil: number
  buffUntil: BuffTimes
  regenAt: number
  cast?: Aim & { until: number }
  cooldowns: Partial<Record<Binding, number>>
  travel?: { item: Waystone | 'homeSeal' | 'bless_teleport'; until: number; to: { map: MapId; at: Point } }
  shop: boolean
  intent?: Intent
  auto?: { center: Point; action: AutoAction; roamAt: number; stoneHintUntil?: number }
}

export interface Monster extends Motion {
  id: string
  kind: MonsterKind
  spec: ReturnType<typeof monsterStats>
  pack?: string
  home: Point
  hp: number
  attackAt: number
  roamAt: number
  respawnAt: number
  target?: string
  stunnedUntil: number
  slowedUntil: number
  boss?: {
    readyAt: number
    enraged: boolean
    usedHeal?: boolean
    reviveAt?: number
    healing?: { rootId: string; nextAt: number; ticksLeft: number }
    cast?: { warning: BossWarning; until: number }
  }
  summoner?: string
  retinue?: boolean
  returning: boolean
}

interface Drop {
  view: DropView
  expiresAt: number
}

type State = Extract<ServerMessage, { type: 'state' }>
type GameplayMessage = Exclude<GameMessage, { type: 'chat' }>
type Reply = Extract<ServerMessage, { type: 'notice' | 'chooseEnhancement' | 'chooseMorph' | 'chooseDestination' }>

function notice(text: string): Reply {
  return { type: 'notice', text }
}

function activeTimes<Key extends string>(times: Partial<Record<Key, number>>, now: number) {
  const remaining: Partial<Record<Key, number>> = {}
  for (const key of Object.keys(times) as Key[]) {
    const ms = times[key]! - now
    if (ms > 0) remaining[key] = Math.ceil(ms)
  }
  return remaining
}

function nextTo(from: Point, to: Point, walkable: Walkable): boolean {
  return samePoint(from, to) || canStep(from, to, walkable)
}

export interface Area {
  players: Map<string, Player>
  monsters: Map<string, Monster>
  drops: Map<string, Drop>
  events: GameEvent[]
  view: Pick<State, 'players' | 'monsters' | 'drops'>
}

export class World {
  private players = new Map<string, Player>()
  private areas = new Map<MapId, Area>()
  private announcements: { map?: MapId; text: string }[] = []
  private number = 0
  private tickNumber = 0
  private now = 0

  constructor(private random: () => number = Math.random, private lootRandom = random) {
    for (const map of MAP_IDS) {
      const area: Area = {
        players: new Map(), monsters: new Map(), drops: new Map(), events: [],
        view: { players: [], monsters: [], drops: [] },
      }
      for (const { kind, at, pack } of MAP_COMBAT[map].spawns) {
        this.spawn(area, map, kind, at, undefined, undefined, pack)
      }
      this.areas.set(map, area)
    }
  }

  private spawn(area: Area, map: MapId, kind: MonsterKind, at: Point, summoner?: string, retinue?: boolean, pack?: string): string {
    const id = this.id('m')
    const spec = monsterStats(kind, map)
    if (isSideMap(map) && !isBoss(kind)) spec.sight = sideSection(map, at).sight
    if (summoner && !retinue && kind !== 'treant_root') spec.hp = Math.round(spec.hp * RULES.boss_summon_hp)
    const monster: Monster = {
      id, kind, spec, pack, home: at, tile: at, direction: 2, hp: spec.hp, returning: false, stunnedUntil: 0, slowedUntil: 0,
      boss: isBoss(kind) ? { readyAt: 0, enraged: false } : undefined, summoner, retinue,
      attackAt: 0, respawnAt: 0, roamAt: this.nextRoamAt(map),
    }
    area.monsters.set(id, monster)
    if (kind === 'necromancer' && !summoner) this.spawnRetinue(monster, area, map)
    return id
  }

  private spawnRetinue(boss: Monster, area: Area, map: MapId) {
    const walk = (p: Point) => isMonsterWalkable(p, map) && distance(p, boss.home) <= boss.spec.leash
    const spots = neighbors(boss.home, walk).filter(p => ![...area.monsters.values()].some(m => m.hp > 0 && samePoint(p, m.tile)))
    for (const [index, kind] of (['skeletonSoldier', 'skeleton_archer'] as const).entries()) {
      const at = spots[index] ?? boss.home
      const id = this.spawn(area, map, kind, at, boss.id, true)
      if (boss.target) area.monsters.get(id)!.target = boss.target
    }
  }

  private isStunned(player: Player): boolean {
    return (player.stunnedUntil ?? 0) > this.now
  }

  private stunPlayer(player: Player, durationMs: number) {
    player.stunnedUntil = Math.max(player.stunnedUntil ?? 0, this.now + durationMs)
    player.step = undefined
    player.cast = undefined
    this.cancelReturn(player)
    if (player.intent?.type === 'move') player.intent = undefined
    else if (player.intent) player.intent.target = undefined
  }

  private area(map: MapId): Area {
    return this.areas.get(map)!
  }

  private emit(player: Player, event: GameEvent) {
    this.area(player.map).events.push(event)
  }

  private changeMap(player: Player, map: MapId, tile: Point) {
    const previous = this.area(player.map)
    previous.players.delete(player.id)
    if (player.map === 'manor') resetEmptyWitchRoom(previous)
    player.cast = undefined
    player.slowedUntil = undefined
    player.stunnedUntil = undefined
    player.map = map
    player.tile = tile
    player.direction = 0
    player.step = undefined
    player.arrivedAt = undefined
    player.shop = false
    player.intent = undefined
    player.auto = undefined
    this.area(map).players.set(player.id, player)
  }

  private id(prefix: string): string {
    return prefix + ++this.number
  }

  addPlayer(name: string, { buffs, wards, skillCooldowns, morphRemainingMs, ...progress }: Progress): string {
    const id = this.id('p')
    const buffUntil: BuffTimes = {}
    for (const buff of Object.keys(buffs) as BuffId[]) buffUntil[buff] = this.now + buffs[buff]!
    const skills = learnedSkills(progress.job, progress.level, progress.skills)
    const player: Player = {
      ...progress, allocated: { ...progress.allocated }, ...restoreBag(progress), quickbar: progress.quickbar.map(item => isSkill(item) && !skills.includes(item) ? null : item), autoSettings: { ...progress.autoSettings },
      id, name, morphUntil: this.now + morphRemainingMs, direction: 0, attackAt: 0, buffUntil, shop: false, regenAt: this.now + REGEN_MS,
      skills, wards: {}, cooldowns: {},
    }
    if (buffs.poison) player.poisonTickAt = this.now + ((buffs.poison % COMBAT.poisonInterval) || COMBAT.poisonInterval)
    for (const skill of player.skills) {
      if (wards[skill]) player.wards[skill] = this.now + wards[skill]!
      if (skillCooldowns[skill]) player.cooldowns[skill] = this.now + skillCooldowns[skill]!
    }
    this.players.set(id, player)
    this.area(player.map).players.set(id, player)
    return id
  }

  progress(id: string): Progress | undefined {
    const player = this.players.get(id)
    if (!player) return
    const { level, xp, gold, inventory, gear, equipped, nextGearId, quickbar, buffUntil, map, autoSettings, tile, hp } = player
    const skillCooldowns: Progress['skillCooldowns'] = {}
    for (const skill of player.skills) {
      const ms = (player.cooldowns[skill] ?? 0) - this.now
      if (ms > 0) skillCooldowns[skill] = Math.ceil(ms)
    }
    return { morph: player.morph, morphRemainingMs: this.morphRemaining(player), lastMorph: player.lastMorph,
      allocated: { ...player.allocated }, creationPending: player.creationPending, freeReset: player.freeReset, statNoticePending: player.statNoticePending,
      job: player.job, mp: player.mp, skills: [...player.skills], wards: activeTimes(player.wards, this.now), skillCooldowns,
      level, xp, gold, inventory: { ...inventory }, gear: gear.map(entry => ({ ...entry })),
      equipped: { ...equipped }, nextGearId, quickbar: [...quickbar], buffs: activeTimes(buffUntil, this.now),
      map, autoSettings: { ...autoSettings }, tile, hp }
  }

  removePlayer(id: string) {
    const player = this.players.get(id)
    if (!player) return
    const area = this.area(player.map)
    area.players.delete(id)
    if (player.map === 'manor') resetEmptyWitchRoom(area)
    area.view.players = area.view.players.filter(view => view.id !== id)
    this.players.delete(id)
  }

  input(id: string, message: GameplayMessage): Reply | undefined {
    const player = this.players.get(id)
    if (!player || player.hp <= 0) return
    const area = this.area(player.map)
    if (this.isStunned(player)) {
      if (message.type === 'use' || message.type === 'quickUse' || message.type === 'morph' || message.type === 'travel') {
        return notice('기절 상태에서는 행동할 수 없습니다.')
      }
      if (message.type === 'move' || message.type === 'attack' || message.type === 'pickup' || message.type === 'shopOpen') return
    }
    switch (message.type) {
      case 'morph':
        return this.transform(player, message.form)
      case 'travel':
        return this.travelTo(player, message.destination)
      case 'cancelMorph':
        if (player.morph) {
          this.clearMorph(player)
          player.autoSettings.maintainMorph = false
        }
        break
      case 'allocate':
        if (pointsLeft(player.level, player.allocated) <= 0) return notice('남은 포인트가 없습니다.')
        if (!canRaiseStat(player.job, player.allocated, message.stat)) return notice('생성 배분은 기본값 포함 18까지입니다.')
        player.allocated[message.stat]++
        player.creationPending = spentPoints(player.allocated) < CREATION_POINTS
        break
      case 'resetStats': {
        if (spentPoints(player.allocated) === 0) return notice('배분한 포인트가 없습니다.')
        const cost = resetPrice(player.level, player.freeReset)
        if (cost !== message.cost) return notice('재분배 비용을 다시 확인하세요.')
        if (cost && !this.canTrade(player)) return notice('상인에게 다가가 상점을 여세요.')
        if (player.gold < cost) return notice('금화가 부족합니다.')
        player.gold -= cost
        if (player.level > RULES.free_reset_level) player.freeReset = false
        player.allocated = noAllocation()
        player.creationPending = true
        this.clampHealth(player)
        return notice('능력치 포인트를 돌려받았습니다.')
      }
      case 'autoSettings': {
        if (!message.settings.priority.every(id => player.skills.includes(id))) return notice('익힌 공격 스킬을 선택하세요.')
        player.autoSettings = { ...message.settings }
        const auto = player.auto
        if (auto && auto.action !== 'return') {
          if (distance(player.step?.to ?? player.tile, auto.center) > message.settings.radius
            || distance(player.tile, auto.center) > message.settings.radius) {
            this.stopAuto(player)
            return notice('현재 위치가 새 사냥 반경을 벗어나 자동사냥을 멈췄습니다.')
          }
          player.intent = undefined
          player.cast = undefined
          auto.action = 'search'
        }
        break
      }
      case 'autoToggle':
        if (player.auto) this.stopAuto(player)
        else if (!player.travel) {
          player.shop = false
          player.intent = undefined
          if (player.step && exitAt(player.step.to, player.map)) player.step = undefined
          player.auto = { center: player.tile, action: 'search', roamAt: this.now }
        }
        break
      case 'move': {
        this.stopAuto(player)
        player.cast = undefined
        this.cancelReturn(player)
        player.shop = false
        if (player.intent?.type === 'shopOpen') player.intent = undefined
        const target = { x: message.x, y: message.y }
        const start = player.step?.to ?? player.tile
        const walkable = (point: Point) => isWalkable(point, player.map)
          && (!exitAt(point, player.map) || samePoint(point, start) || samePoint(point, target))
        const path = findPath(start, target, walkable)
        if (path) player.intent = { type: 'move', path }
        break
      }
      case 'attack': {
        this.stopAuto(player)
        const monster = area.monsters.get(message.id)
        if (monster?.hp && !isSafe(monster.tile, player.map)) this.approach(player, { type: 'attack', id: monster.id, path: [] })
        break
      }
      case 'pickup':
        this.stopAuto(player)
        if (area.drops.has(message.id)) this.approach(player, { type: 'pickup', id: message.id, path: [] })
        break
      case 'equip': {
        const gear = player.gear.find(entry => 'gearId' in message ? message.gearId === entry.id : message.item === entry.item)
        if (gear) {
          const worn = wornSlot(player.equipped, gear)
          const slot = ('slot' in message && message.slot) || worn || equipDestination(player.equipped, gear.item)
          if (!acceptsGear(slot, gear.item) || (worn && worn !== slot)) return notice('맞지 않는 장비 칸입니다.')
          if (slot === 'weapon' && player.morph && MORPHS[player.morph].naturalWeapon !== null
            && player.equipped.weapon !== gear.id) return notice('이 모습에서는 무기를 쓸 수 없습니다.')
          const spec = gearSpec(gear.item)
          if (!worn && spec.job && spec.job !== player.job) return notice('마법사 전용 장비입니다.')
          if (!worn && slot === 'shield') {
            const weapon = equippedGear(player, 'weapon')
            if (weapon && isTwoHanded(weapon.item)) return notice('방패를 들려면 양손 무기를 먼저 해제하세요.')
            if (spec.heavy && player.job !== 'keeper') return notice('무거운 방패는 기사 전용입니다.')
          }
          const stowShield = !worn && isTwoHanded(gear.item) && player.equipped.shield !== null
          const equipped = { ...player.equipped, [slot]: worn ? null : gear.id }
          if (stowShield) equipped.shield = null
          const after = { ...player, equipped }
          const used = bagSlots(after), capacity = bagCapacity(after)
          if (used > capacity && (used > bagSlots(player) || capacity < bagCapacity(player))) {
            return notice(`가방이 가득 찹니다. 변경 후 ${capacity}칸에 ${used}칸이 필요합니다.`)
          }
          player.equipped = equipped
          if (!worn && spec.poisonResist && deriveStats(player).poisonResist === 1) {
            delete player.buffUntil.poison
            player.poisonTickAt = undefined
          }
          this.clampHealth(player)
          if (stowShield) return notice('양손 무기를 장착하고 방패를 가방에 넣었습니다.')
        }
        break
      }
      case 'use':
        if (!isGear(message.item)) return this.useManually(player, message.item)
        break
      case 'quickBind':
        if (isSkill(message.item) && availability(message.item) === 'retired') return notice('더 이상 쓸 수 없는 기술입니다.')
        if (message.slot >= 0 && message.slot < player.quickbar.length
          && (isSkill(message.item) ? player.skills.includes(message.item) : message.item === null || player.inventory[message.item])) player.quickbar[message.slot] = message.item
        break
      case 'quickUse': {
        const item = player.quickbar[message.slot]
        if (isSkill(item)) {
          this.stopAuto(player)
          const error = beginCast(player, { skill: item, id: message.id, point: message.point }, area, this.now)
          if (error) return notice(error)
          break
        }
        if (item === 'morphScroll' && player.lastMorph) return this.transform(player, player.lastMorph)
        if (item) return this.useManually(player, item)
        break
      }
      case 'shopOpen':
        this.stopAuto(player)
        if (player.map !== FIELD_MAP) return
        this.approach(player, { type: 'shopOpen', path: [] })
        break
      case 'shopClose':
        player.shop = false
        if (player.intent?.type === 'shopOpen') player.intent = undefined
        break
      case 'buy':
        return this.buy(player, message.item)
      case 'sell':
        return this.sell(player, message)
      case 'enhance':
        return this.enhance(player, message)
    }
  }

  private morphRemaining(player: Player) {
    return player.morph ? Math.max(0, Math.ceil(player.morphUntil - this.now)) : 0
  }

  private transform(player: Player, form: MorphId) {
    if (!isMorph(form)) return notice('모습을 다시 고르세요.')
    if (MORPHS[form].level > player.level) return notice(`레벨 ${MORPHS[form].level}에 변신할 수 있습니다.`)
    if (!consume(player, 'morphScroll')) return notice('변신 주문서가 없습니다.')
    player.morph = player.lastMorph = form
    player.morphUntil = this.now + MORPH_DURATION_MS
    this.emit(player, { kind: 'morph', target: player.id, at: position(player, this.now) })
  }

  private clearMorph(player: Player) {
    player.morph = null
    player.morphUntil = 0
    this.emit(player, { kind: 'morph', target: player.id, at: position(player, this.now) })
  }

  private clampHealth(player: Player) {
    const { maxHp, maxMp } = deriveStats(player, this.now)
    player.hp = Math.min(player.hp, maxHp)
    player.mp = Math.min(player.mp, maxMp)
  }

  private stopAuto(player: Player) {
    if (!player.auto) return
    player.cast = undefined
    if (player.auto.action === 'return') this.cancelReturn(player)
    player.auto = undefined
    player.intent = undefined
  }

  private useManually(player: Player, item: ConsumableId) {
    const wasCasting = !!player.travel
    const reply = this.use(player, item)
    if (!wasCasting && player.travel) this.stopAuto(player)
    return reply
  }

  private approach(player: Player, intent: Intent) {
    this.cancelReturn(player)
    player.shop = false
    player.intent = intent
  }

  private cancelReturn(player: Player) {
    if (!player.travel) return
    const home = player.travel.item === 'homeSeal'
    player.travel = undefined
    this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: home ? '귀환이 취소됐습니다.' : '이동 시전이 취소됐습니다.' })
  }

  private use(player: Player, item: ConsumableId): Reply | undefined {
    if (!player.inventory[item] || this.now < (player.cooldowns[item] ?? 0)) return
    if (isScroll(item)) return { type: 'chooseEnhancement', scroll: item }
    const spec = ITEMS[item]
    if (spec.kind === 'material') return notice('가속을 시전할 때 마력석을 사용합니다.')
    if (spec.kind === 'revive') return notice('소지 중 사망하면 자동으로 1개 소모해 부활합니다.')
    if (spec.kind === 'morph') return { type: 'chooseMorph' }
    if (spec.kind === 'travel') return { type: 'chooseDestination' }
    if (spec.kind === 'teleport') return this.scatter(player, item)
    if ('job' in spec && spec.job !== player.job) return notice(`${JOBS[spec.job].name}만 쓸 수 있다.`)
    if (spec.kind === 'book') {
      const error = learnError(player, spec.skill)
      if (error) return notice(error)
      consume(player, item)
      player.skills = learnedSkills(player.job, player.level, [...player.skills, spec.skill])
      return notice(`${SKILLS[spec.skill].name} 스킬을 익혔습니다.`)
    }
    if (spec.kind === 'return' || spec.kind === 'waystone') {
      if (spec.kind === 'waystone' && spec.destination === player.map) return notice('이미 그 층에 있습니다.')
      if (spec.kind === 'waystone' && player.step) return notice('멈춘 뒤 이동석을 사용하세요.')
      if (spec.kind === 'return' && isSafe(player.tile, player.map)) return notice('이미 변방 마을에 있습니다.')
      if (player.travel) return
      player.intent = undefined
      player.cast = undefined
      const floor = spec.kind === 'waystone' ? FLOOR_BY_MAP[spec.destination] : undefined
      player.travel = { item: floor?.stone ?? 'homeSeal', until: this.now + RETURN_CAST_MS,
        to: floor ? { map: floor.map, at: floorEntrance(floor) } : { map: FIELD_MAP, at: SPAWN } }
      return
    }
    if (spec.kind === 'heal') {
      const stats = deriveStats(player, this.now)
      const amount = Math.min(Math.round(spec.heal * (1 + stats.potionBonus)), stats.maxHp - player.hp)
      if (!amount) return
      player.hp += amount
      this.emit(player, { kind: 'heal', target: player.id, at: player.tile, amount })
    } else if (spec.kind === 'mana') {
      const amount = Math.min(spec.restore, deriveStats(player, this.now).maxMp - player.mp)
      if (!amount) return
      player.mp += amount
    } else {
      player.buffUntil[spec.buff] = this.now + BUFFS[spec.buff].duration
    }
    consume(player, item)
    if (spec.kind === 'heal') {
      for (const id of HEAL_ITEMS) player.cooldowns[id] = this.now + POTION_COOLDOWN_MS
    }
    player.cooldowns[item] = this.now + POTION_COOLDOWN_MS
  }

  // A plain scroll jumps at once within the current map.
  private scatter(player: Player, item: ConsumableId): Reply | undefined {
    const area = this.area(player.map)
    const taken = [...area.monsters.values()].filter(m => m.hp > 0)
    const spots = landingTiles(player.map).filter(p => distance(p, player.tile) >= RULES.teleport_min_distance
      && !taken.some(m => samePoint(m.tile, p) || (m.step && samePoint(m.step.to, p))))
    if (!spots.length) return notice('순간이동할 자리가 없습니다.')
    player.travel = undefined
    consume(player, item)
    this.changeMap(player, player.map, spots[Math.floor(this.random() * spots.length)])
    player.cooldowns[item] = this.now + RULES.teleport_cooldown_ms
    this.emit(player, { kind: 'return', target: player.id, at: player.tile })
  }

  private travelTo(player: Player, id: DestinationId): Reply | undefined {
    if (!player.inventory.bless_teleport) return notice('축복 순간이동 주문서가 없습니다.')
    if (player.travel || this.now < (player.cooldowns.bless_teleport ?? 0)) return
    if (player.step) return notice('멈춘 뒤 주문서를 사용하세요.')
    const { map, at } = DESTINATIONS[id]
    this.stopAuto(player)
    player.intent = undefined
    player.cast = undefined
    player.shop = false
    player.travel = { item: 'bless_teleport', until: this.now + RETURN_CAST_MS, to: { map, at } }
  }

  private enhance(player: Player, { scroll, gearId, level, confirmRisk }: Extract<GameMessage, { type: 'enhance' }>) {
    const gear = player.gear.find(entry => entry.id === gearId)
    if (!player.inventory[scroll] || !gear || enhancementType(gear.item) !== ITEMS[scroll].slot || gear.level !== level) {
      return notice('주문서나 대상 장비가 달라졌습니다.')
    }
    const nextLevel = level + 1
    const chance = enhancementChance(ITEMS[scroll].slot, nextLevel, gear.item)
    if (chance < 1 && !confirmRisk) return notice('안전선을 넘는 강화에는 확인이 필요합니다.')
    consume(player, scroll)
    const success = chance === 1 || this.random() < chance
    const beforeName = gearName(gear)
    const retained = !success && isWard(scroll)
    if (success) gear.level += scrollGain(scroll, this.random)
    else if (!retained) {
      removeGear(player, gear)
      this.clampHealth(player)
    }
    const scrollText = isBlessed(scroll) || isWard(scroll) ? ITEMS[scroll].name + '로 ' : ''
    const text = success ? `${player.name} 님이 ${scrollText}${gearName(gear)} 강화에 성공했습니다.`
      : retained ? `${player.name} 님의 ${beforeName} 강화 실패 · 보호 주문서만 소모했습니다.`
      : `${player.name} 님의 ${beforeName} 장비가 ${scrollText}강화에 실패해 사라졌습니다.`
    this.emit(player, { kind: 'enhance', target: player.id, at: player.tile, success, retained, text,
      announce: !success || gear.level >= 7 })
    if (!success || gear.level >= 7) this.announcements.push({ map: player.map, text })
    console.log(JSON.stringify({ event: 'enhance', player: player.name, item: ITEMS[gear.item].name,
      before: level, after: success || retained ? gear.level : null, success }))
  }

  private canTrade(player: Player) {
    return player.map === FIELD_MAP && player.shop && !player.step && isSafe(player.tile)
      && nextTo(player.tile, MERCHANT, point => isWalkable(point))
  }

  private buy(player: Player, item: ItemId) {
    if (!this.canTrade(player)) return notice('상인에게 다가가 상점을 여세요.')
    const spec = ITEMS[item]
    if (spec.buy === null) return notice('상점에서 판매하지 않는 물건입니다.')
    if (spec.kind === 'book') {
      const error = learnError(player, spec.skill)
      if (error) return notice(error)
      if (player.inventory[item]) return notice('이미 가방에 있는 책입니다.')
    }
    if (player.gold < spec.buy) return notice('금화가 부족합니다.')
    if (!addToBag(player, item)) return notice('가방에 빈자리가 없거나 묶음이 가득 찼습니다.')
    player.gold -= spec.buy
    return notice(`${spec.name} 구매 · ${spec.buy} 금화`)
  }

  private sell(player: Player, message: Extract<GameMessage, { type: 'sell' }>) {
    if (!this.canTrade(player)) return notice('상인에게 다가가 상점을 여세요.')
    if ('gearId' in message) {
      const gear = player.gear.find(entry => entry.id === message.gearId)
      if (!gear) return notice('가방에 없는 장비입니다.')
      if (Object.values(player.equipped).includes(gear.id)) return notice('장비를 해제한 뒤 판매하세요.')
      removeGear(player, gear)
      player.gold += ITEMS[gear.item].sell
      return notice(`${gearName(gear)} 판매 · ${ITEMS[gear.item].sell} 금화`)
    }
    if (!consume(player, message.item)) return notice('가방에 없는 물건입니다.')
    const spec = ITEMS[message.item]
    player.gold += spec.sell
    return notice(`${spec.name} 판매 · ${spec.sell} 금화`)
  }

  tick(now: number) {
    const previous = this.now
    this.now = now
    this.tickNumber++
    for (const area of this.areas.values()) {
      for (const [id, drop] of area.drops) if (drop.expiresAt <= now) area.drops.delete(id)
      if (!area.players.size) continue
      for (const monster of area.monsters.values()) if (monster.hp) arrive(monster, now)
    }
    for (const player of this.players.values()) arrive(player, now)
    for (const player of this.players.values()) this.updatePlayer(player, previous)
    for (const [map, area] of this.areas) {
      if (!area.players.size && map !== FIELD_MAP) continue
      if (map === 'manor') resetEmptyWitchRoom(area)
      for (const monster of area.monsters.values()) {
        if (!area.players.size) {
          if (monster.kind !== 'necromancer' || (!monster.target && !monster.returning)) continue
          arrive(monster, now)
        }
        this.updateMonster(monster, map, area)
      }
    }
    for (const area of this.areas.values()) {
      if (!area.players.size) continue
      area.view = {
        players: [...area.players.values()].map((player): PlayerView => {
          const weapon = player.morph && MORPHS[player.morph].naturalWeapon !== null ? null : equippedGear(player, 'weapon')
          const spec = weapon && ITEMS[weapon.item]
          const helm = equippedGear(player, 'helm')
          const head = helm && ITEMS[helm.item]
          const armor = equippedGear(player, 'armor')
          const trophySlots = { weapon: !!weapon && isTrophy(weapon.item), helm: !!helm && isTrophy(helm.item),
            armor: !!armor && isTrophy(armor.item) }
          const glow = weapon?.level ?? 0
          return {
            ...position(player, now), id: player.id, name: player.name, job: player.job, morph: player.morph, level: player.level, direction: player.direction,
            hp: player.hp, maxHp: deriveStats(player, this.now).maxHp,
            bloodRush: (player.wards.blood_rush ?? 0) > now || undefined,
            ward: Object.keys(activeTimes(player.wards, now)).length > 0,
            hasted: Object.keys(activeTimes(player.buffUntil, now)).some(buff => Object.hasOwn(SPEED_BUFFS, buff)), casting: !!player.travel || !!player.cast,
            shield: player.equipped.shield !== null,
            orb: equippedGear(player, 'shield')?.item === 'crystalOrb' || undefined,
            reflectShield: equippedGear(player, 'shield')?.item === 'reflect_shield' || undefined,
            stunned: this.isStunned(player) || undefined,
            manorPieces: (['armor','gloves','greaves','boots'] as const)
              .filter(slot => equippedGear(player,slot)?.item === 'manor_' + slot).join(' ') || undefined,
            weapon: spec?.slot === 'weapon' ? spec.icon : null,
            helm: head?.slot === 'helm' ? head.icon : null,
            armored: !!armor && ITEMS[armor.item].icon !== 'robe',
            trophySlots: trophySlots.weapon || trophySlots.helm || trophySlots.armor ? trophySlots : undefined,
            glow: glow >= 9 ? 2 : glow >= 7 ? 1 : 0,
          }
        }),
        monsters: [...area.monsters.values()].filter(monster => monster.hp > 0).map((monster): MonsterView => ({
          ...position(monster, now), id: monster.id, kind: monster.kind, size: monster.spec.size, race: monster.spec.race, direction: monster.direction,
          shadowless: monster.kind === 'manor_witch' && !!monster.summoner || undefined,
          warning: monster.boss?.cast?.warning, enraged: monster.boss?.enraged || undefined,
          healing: !!monster.boss?.healing || undefined,
          stunned: monster.stunnedUntil > now, slowed: monster.slowedUntil > now, hp: monster.hp, maxHp: monster.spec.hp,
        })),
        drops: [...area.drops.values()].map(drop => drop.view),
      }
    }
  }

  state(id: string): State | undefined {
    const player = this.players.get(id)
    if (!player) return
    const inventory = { ...player.inventory }
    for (const gear of player.gear) inventory[gear.item] = (inventory[gear.item] ?? 0) + 1
    const area = this.area(player.map)
    const events = area.events.filter(event => event.kind !== 'notice' || event.target === id)
    const announcements = this.announcements.filter(entry => entry.map !== player.map).map(entry => entry.text)
    const action = player.auto?.action ?? null
    const target = action === 'attack' && player.intent?.type === 'attack' ? player.intent.id : undefined
    return { type: 'state', tick: this.tickNumber, map: player.map, online: this.players.size,
      ...area.view, events, announcements,
      self: {
        ...deriveStats(player, this.now), points: pointsLeft(player.level, player.allocated),
        allocated: { ...player.allocated }, creationPending: player.creationPending,
        resetCost: resetPrice(player.level, player.freeReset), freeReset: player.freeReset,
        xp: player.xp, nextXp: xpNeeded(player.level), gold: player.gold, inventory, bagSlots: bagSlots(player), bagCapacity: bagCapacity(player),
        gear: player.gear.map(gear => ({ ...gear })), equipped: { ...player.equipped }, quickbar: [...player.quickbar],
        morphRemainingMs: this.morphRemaining(player), lastMorph: player.lastMorph,
        buffs: activeTimes(player.buffUntil, this.now), cooldowns: activeTimes(player.cooldowns, this.now),
        mp: player.mp, skills: [...player.skills], wards: activeTimes(player.wards, this.now),
        shop: this.canTrade(player), safe: isSafe(player.tile, player.map),
        stunnedMs: this.isStunned(player) ? Math.ceil(player.stunnedUntil! - this.now) : undefined,
        auto: { settings: { ...player.autoSettings }, action, target,
          hint: (player.auto?.stoneHintUntil ?? 0) > this.now ? '마력석 없음 · 가속 대기' : undefined },
      },
    }
  }

  clearEvents() {
    for (const area of this.areas.values()) area.events = []
    this.announcements = []
  }

  private updatePlayer(player: Player, previous: number) {
    this.clampHealth(player)
    if ((player.wards.ash_breath ?? 0) > previous || (player.wards.blood_rush ?? 0) > previous) {
      tickKeeperEffects(player, previous, this.now, this.area(player.map).events)
    }
    while (player.poisonTickAt !== undefined && player.poisonTickAt <= this.now) {
      const damage = poisonDamage(deriveStats(player, this.now).maxHp)
      player.poisonTickAt += COMBAT.poisonInterval
      if (player.poisonTickAt > (player.buffUntil.poison ?? 0)) {
        player.poisonTickAt = undefined
        delete player.buffUntil.poison
      }
      this.emit(player, { kind: 'hit', attacker: 'poison', target: player.id, at: player.tile, damage, poison: true })
      this.loseHp(player, damage)
    }
    if (player.morph && player.morphUntil <= this.now) this.clearMorph(player)
    if (this.now >= player.regenAt) {
      const idle = !player.intent && !player.step && !player.cast && !player.auto && this.now >= player.attackAt
      const stats = deriveStats(player, this.now)
      player.hp = Math.min(stats.maxHp, player.hp + stats.hpRegen)
      player.mp = Math.min(stats.maxMp, player.mp + mpRecovery(stats.mpRegen, isSafe(player.tile, player.map), idle))
      player.regenAt = this.now + REGEN_MS
    }
    if (this.isStunned(player)) return
    if (player.cast) {
      if (this.now >= player.cast.until) {
        const area = this.area(player.map)
        finishCast(player, area, this.now, (mob, amount, stats) => this.damageMonster(player, mob, area, amount, player.job === 'keeper' ? 'melee' : 'magic', stats))
      }
      return
    }
    if (player.travel) {
      const { item, until, to } = player.travel
      if (item === 'homeSeal' && isSafe(player.tile, player.map)) {
        this.stopAuto(player)
        player.cast = undefined
        this.cancelReturn(player)
      } else if (this.now >= until) {
        player.travel = undefined
        if (consume(player, item)) {
          this.changeMap(player, to.map, to.at)
          player.cooldowns[item] = this.now + POTION_COOLDOWN_MS
          this.emit(player, { kind: 'return', target: player.id, at: player.tile })
        }
      }
      return
    }

    if (!player.auto && !player.step && (player.arrivedAt !== undefined || player.intent?.type === 'move')) {
      const exit = exitAt(player.tile, player.map)
      if (exit) {
        this.changeMap(player, exit.to, exit.arrival)
        return
      }
    }

    const area = this.area(player.map)
    const walking = player.auto ? autoWalkable(player.map, player.auto.center, player.autoSettings.radius)
      : (point: Point) => isWalkable(point, player.map)
    if (player.auto) this.updateAuto(player, area, walking)
    const since = player.arrivedAt ?? this.now
    const intent = player.intent
    if (!intent || player.step || player.cast) return
    const stepMs = movementMs(player, since)
    if (intent.type === 'move') {
      const to = intent.path.shift()
      if (to) stepTo(player, to, since, stepMs)
      else player.intent = undefined
      return
    }

    const monster = intent.type === 'attack' ? area.monsters.get(intent.id) : undefined
    const drop = intent.type === 'pickup' ? area.drops.get(intent.id) : undefined
    const merchant = intent.type === 'shopOpen'
    const target = merchant ? MERCHANT : monster?.hp ? monster.tile : drop?.view
    if (!target || (monster && isSafe(target, player.map))) {
      player.intent = undefined
      return
    }

    const interaction = monster ? (point: Point) => walking(point) && isMonsterWalkable(point, player.map) : walking
    if ((!monster || interaction(player.tile)) && (!merchant || isSafe(player.tile, player.map))
      && (monster ? visibleEnemy(player, target, basicRange(player)) : nextTo(player.tile, target, interaction))) {
      if (merchant) {
        player.shop = true
        player.intent = undefined
      }
      if (monster) this.hitMonster(player, monster, area)
      if (drop) this.pickup(player, drop, area)
      return
    }

    if (!intent.target || !samePoint(intent.target, target)) {
      const route = this.interactionPath(player.tile, target, walking, interaction, !monster)
      if (!route?.length) {
        player.intent = undefined
        return
      }
      intent.target = target
      intent.path = route
    }
    const to = intent.path.shift()
    if (to) stepTo(player, to, since, stepMs)
    else player.intent = undefined
  }

  private interactionPath(from: Point, target: Point, walking: Walkable, interaction: Walkable, includeTarget: boolean) {
    const goals = neighbors(target, interaction)
    if (includeTarget) goals.push(target)
    return findPathToAny(from, goals, walking)
  }

  private updateAuto(player: Player, area: Area, walking: Walkable) {
    const auto = player.auto!
    const settings = player.autoSettings
    // Quickbar slots refer to the same inventory stack used by the bag.
    const stats = deriveStats(player, this.now)
    const available = HEAL_ITEMS.filter(item => player.inventory[item])
    const potion = available.find(item => Math.round(ITEMS[item].heal * (1 + stats.potionBonus)) >= stats.maxHp - player.hp) ?? available.at(-1)
    const supplies = autoSupplies(settings, player.hp, stats.maxHp, !!potion, bagSlots(player), bagCapacity(player))
    if (supplies.stop) {
      this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: supplies.stop })
      if (!isSafe(player.tile, player.map)) this.use(player, 'homeSeal')
      if (player.travel) auto.action = 'return'
      else {
        this.stopAuto(player)
        this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: '자동사냥을 멈췄습니다.' })
      }
      return
    }

    if (supplies.heal && potion) this.use(player, potion)
    if (settings.maintainMorph && !player.morph && player.lastMorph && player.inventory.morphScroll) {
      this.transform(player, player.lastMorph)
    }
    if (settings.experience && (player.buffUntil.experience ?? 0) <= this.now) this.use(player, 'experiencePotion')
    if (settings.haste) {
      for (const item of BUFF_ITEMS) {
        const potion = ITEMS[item]
        if (item === 'flintPulse' && ((player.wards.blood_rush ?? 0) > this.now ||
          (player.skills.includes('blood_rush') && maintainsBuff(settings, 'blood_rush') && (!player.morph || MORPHS[player.morph].skills)))) continue
        if ('job' in potion && potion.job !== player.job) continue
        if ((player.buffUntil[potion.buff] ?? 0) <= this.now) this.use(player, item)
      }
    }
    const skillsAllowed = !player.morph || MORPHS[player.morph].skills
    const needsHaste = skillsAllowed && settings.maintainWard && player.skills.includes('haste')
      && (player.buffUntil.spark ?? 0) <= this.now
    if (needsHaste && !player.inventory.manaStone) auto.stoneHintUntil ??= this.now + 4_000
    else auto.stoneHintUntil = undefined
    if (player.step) return

    const hasMana = player.mp * 100 >= stats.maxMp * settings.mpFloor
    const ready = skillsAllowed && hasMana && player.attackAt <= this.now
    if (skillsAllowed && player.attackAt <= this.now) {
      for (const skill of player.skills) {
        const effect = SKILLS[skill].effect
        if (!hasMana && SKILLS[skill].mp > 0) continue
        const heal = effect.kind === 'heal' && player.hp * 100 < stats.maxHp * settings.skillHealHp
        const maintain = isKeeperBuff(skill) ? maintainsBuff(settings, skill) : effect.kind === 'ward' && settings.maintainWard
        const ward = maintain && (player.wards[skill] ?? 0) <= this.now
        const haste = effect.kind === 'haste' && needsHaste && !!player.inventory.manaStone
        if ((heal || ward || haste) && !beginCast(player, { skill }, area, this.now)) return
      }
    }

    const combatTile = (point: Point) => walking(point) && isMonsterWalkable(point, player.map)
    const intent = player.intent
    if (intent?.type === 'attack') {
      const target = area.monsters.get(intent.id)
      if (target?.hp && combatTile(target.tile)) {
        this.autoCombat(player, target, area, combatTile, ready)
        return
      }
    }

    const drops = autoDrops([...area.drops.values()].map(drop => drop.view), player.tile, settings, walking)
    if (intent?.type === 'pickup' && drops.some(drop => drop.id === intent.id)) return
    player.intent = undefined
    for (const drop of drops) {
      if (drop.kind === 'item' && !canAddToBag(player, drop.item, drop.amount)) continue
      const path = this.interactionPath(player.tile, drop, walking, walking, true)
      if (path === null) continue
      player.intent = { type: 'pickup', id: drop.id, target: drop, path }
      auto.action = 'pickup'
      return
    }
    for (const target of autoTargets(area.monsters.values(), player.tile, settings, combatTile)) {
      const alreadyNear = combatTile(player.tile) && visibleEnemy(player, target.tile, basicRange(player))
      const path = alreadyNear ? [] : this.interactionPath(player.tile, target.tile, walking, combatTile, false)
      if (path === null) continue
      player.intent = { type: 'attack', id: target.id, target: target.tile, path }
      auto.action = 'attack'
      this.autoCombat(player, target, area, combatTile, ready)
      return
    }
    auto.action = 'search'
    if (this.now < auto.roamAt) return
    const choices = neighbors(player.tile, walking)
    const next = choices[Math.floor(this.random() * choices.length)]
    if (next) stepTo(player, next, this.now, 480 * movementMs(player, this.now) / PLAYER_STEP_MS)
    auto.roamAt = this.now + 1200
  }

  private autoCombat(player: Player, target: Monster, area: Area, walking: Walkable, ready: boolean) {
    const gap = distance(player.tile, target.tile)
    const settings = player.autoSettings
    const retreat = (p: Point) => walking(p) && distance(p, target.home) <= target.spec.leash
    const safety = (p: Point) => {
      let closest = 5
      for (const mob of area.monsters.values()) {
        if (mob.hp) closest = Math.min(closest, distance(p, mob.step?.to ?? mob.tile))
      }
      return closest
    }
    const warning = target.boss?.cast?.warning
    if (player.job === 'weaver' && warning && (warning.pattern === 'slam' || warning.pattern === 'volley' || warning.pattern === 'necro_aoe' || warning.pattern === 'knife_fan')) {
      const gapFromWarning = (p: Point) => Math.hypot(p.x - warning.at.x, p.y - warning.at.y)
      const current = gapFromWarning(player.tile)
      if (current <= warning.radius) {
        const next = neighbors(player.tile, retreat).filter(p => gapFromWarning(p) > current)
          .sort((a, b) => gapFromWarning(b) - gapFromWarning(a) || safety(b) - safety(a))[0]
        if (next) {
          stepTo(player, next, this.now, movementMs(player, this.now))
          if (player.intent?.type === 'attack') player.intent.target = undefined
          return
        }
      }
    }
    if (ready && settings.blink && player.skills.includes('hemStep') && gap <= 2 && (player.cooldowns.hemStep ?? 0) <= this.now) {
      const choices = neighbors(player.tile, retreat).map(offset => ({
        x: player.tile.x + (offset.x - player.tile.x) * 3, y: player.tile.y + (offset.y - player.tile.y) * 3,
      })).filter(p => retreat(p) && distance(p, target.tile) >= 3 && lineClear(player.tile, p, retreat))
      choices.sort((a, b) => safety(b) - safety(a) || distance(a, target.home) - distance(b, target.home))
      for (const p of choices) if (!beginCast(player, { skill: 'hemStep', point: p }, area, this.now)) return
    }
    if (ready) {
      for (const skill of settings.priority) {
        if (!beginCast(player, { skill, id: target.id }, area, this.now)) return
      }
    }
    if (player.job === 'weaver' && basicRange(player) > 1 && gap <= 2 && player.attackAt > this.now) {
      const next = neighbors(player.tile, retreat).filter(p => distance(p, target.tile) > gap)
        .sort((a, b) => safety(b) - safety(a) || distance(a, player.auto!.center) - distance(b, player.auto!.center))[0]
      if (next) {
        stepTo(player, next, this.now, movementMs(player, this.now))
        if (player.intent?.type === 'attack') player.intent.target = undefined
      }
    }
  }

  private hitMonster(player: Player, monster: Monster, area: Area) {
    if (this.now < player.attackAt) return
    player.direction = facing(player.tile, monster.tile)
    const stats = deriveStats(player, this.now)
    player.attackAt = this.now + stats.attackMs
    const ranged = basicRange(player) > 1
    if (ranged) this.emit(player, { kind: 'skill', skill: player.morph === 'archer' ? 'arrow' : 'bolt', caster: player.id,
      target: monster.id, from: player.tile, at: monster.tile })
    const power = ranged ? stats.attack : stats.attackBySize[monster.spec.size]
    const hit = rollDamage(power, this.random, 1 - stats.hit)
    const damage = hit ? Math.max(1, hit - monster.spec.defense) : 0
    const type = !ranged ? 'melee' : player.morph === 'archer' ? 'ranged' : 'magic'
    this.damageMonster(player, monster, area, damage, type, stats)
  }

  private damageMonster(player: Player, monster: Monster, area: Area, base: number, type: AttackType, stats: DerivedStats) {
    if (monster.kind === 'manor_witch' && (!inWitchRoom(player.tile) || !area.monsters.has(monster.id) || !area.players.has(player.id))) return
    const { damage: rawDamage, critical } = attackDamage(base, type, monster.spec.race, stats, this.random)
    const reduced = !!(rawDamage && monster.spec.frontReduction && isFrontAttack(player.tile, monster.tile, monster.direction))
    const damage = reduced ? applyFrontReduction(rawDamage, monster.spec.frontReduction!) : rawDamage
    if (damage && type === 'melee' && stats.stun && !isBoss(monster.kind) && this.random() < COMBAT.stunChance) {
      monster.stunnedUntil = Math.max(monster.stunnedUntil, this.now + COMBAT.stunMs)
      monster.step = undefined
    }
    this.emit(player, {
      kind: 'hit', attacker: player.id, target: monster.id, at: monster.tile, damage,
      critical: critical || undefined, reduced: reduced || undefined,
    })
    if (!damage) return
    if (this.resolveImage(monster, area)) return
    this.leech(player, Math.min(monster.hp, damage), stats.maxHp)
    monster.hp = Math.max(0, monster.hp - damage)
    if (monster.hp > 0) {
      if ((player.map === FIELD_MAP || isSideMap(player.map)) && !monster.target && !monster.spec.immobile
        && !(monster.kind === 'necromancer' && monster.returning) && isMonsterWalkable(player.tile, player.map)
        && distance(player.tile, monster.home) <= monster.spec.leash && (monster.kind !== 'manor_witch' || inWitchRoom(player.tile))) {
        monster.target = player.id
        monster.returning = false
        this.alertPack(monster, player, player.map, area)
      }
      return
    }
    if (monster.pack) this.alertPack(monster, player, player.map, area)
    this.killMonster(player, monster, area)
  }

  private resolveImage(monster: Monster, area: Area) {
    if (monster.kind !== 'manor_witch') return false
    if (!area.monsters.has(monster.id)) return true
    return strikeImage(monster, area, this.now, (victim, power) => this.damagePlayer(monster, victim, power, 'magic'))
  }

  private leech(player: Player, dealt: number, maxHp: number) {
    if ((player.wards.blood_rush ?? 0) <= this.now) return
    const amount = Math.min(maxHp - player.hp, Math.round(dealt * SKILLS.blood_rush.effect.leech))
    if (amount > 0) {
      player.hp += amount
      this.emit(player, { kind: 'rushHp', target: player.id, at: player.tile, amount })
    }
  }

  private killMonster(player: Player, monster: Monster, area: Area, reflected = false) {
    monster.respawnAt = this.now + monster.spec.respawnMs
    this.emit(player, { kind: 'death', target: monster.id, at: monster.tile })
    if (monster.summoner) {
      area.monsters.delete(monster.id)
      return
    }
    if (monster.boss) {
      const floor = dungeonFloor(player.map)
      const place = floor ? `바위 동굴 ${floor.depth}층` : monster.spec.zone ? ZONE_BY_ID[monster.spec.zone].name : isSideMap(player.map) ? MAPS[player.map].name : '지상'
      this.announcements.push({ text: `${player.name} 님이 ${place}의 ${monster.spec.name} 처치에 성공했습니다.` })
      resetBoss(monster, area, true)
    }
    const progress = gainXp(player.level, player.xp, monster.spec.xp * ((player.buffUntil.experience ?? 0) > this.now ? RULES.experience_multiplier : 1))
    if (player.level !== progress.level) {
      player.level = progress.level
      const stats = deriveStats(player, this.now)
      player.hp = stats.maxHp
      player.mp = stats.maxMp
      this.emit(player, { kind: 'level', target: player.id, at: player.tile })
    }
    Object.assign(player, progress)
    const wearing = wearsGoldEarring(player)
    for (const [pileIndex, loot] of rollLoot(monster.kind, this.lootRandom, player.map, wearing).entries()) {
      if (monster.kind === 'bandit_chief' && loot.kind === 'gold') {
        player.gold += loot.amount
        this.emit(player, { kind: 'notice', target: player.id, at: monster.tile, text: `두목의 금화 주머니에서 금화 ${loot.amount}개를 얻었습니다.` })
        continue
      }
      const id = this.id('d')
      area.drops.set(id, { view: { ...monster.tile, ...loot, id, pileIndex }, expiresAt: this.now + DROP_LIFETIME_MS })
    }
    if (!reflected || (player.intent?.type === 'attack' && player.intent.id === monster.id)) player.intent = undefined
  }

  private alertPack(monster: Monster, player: Player, map: MapId, area: Area) {
    if (monster.pack || monster.spec.packRadius) {
      for (const ally of area.monsters.values()) {
        if (ally === monster || !ally.hp || ally.target || ally.returning) continue
        const samePack = monster.pack ? monster.pack === ally.pack
          : ally.kind === monster.kind && distance(monster.tile, ally.tile) <= (monster.spec.packRadius ?? 0)
        if (!samePack) continue
        if (isMonsterWalkable(player.tile, map) && distance(player.tile, ally.home) <= ally.spec.leash) {
          ally.target = player.id
        }
      }
    }
    const leaderId = monster.retinue ? monster.summoner : monster.kind === 'necromancer' ? monster.id : undefined
    if (leaderId) {
      for (const ally of area.monsters.values()) {
        if (ally === monster || !ally.hp || ally.target || ally.returning) continue
        if (ally.id !== leaderId && ally.summoner !== leaderId) continue
        if (isMonsterWalkable(player.tile, map) && distance(player.tile, ally.home) <= ally.spec.leash) {
          ally.target = player.id
        }
      }
    }
  }

  private pickup(player: Player, { view }: Drop, area: Area) {
    player.intent = undefined
    if (!area.drops.has(view.id)) return
    if (view.kind === 'item' && !addToBag(player, view.item, view.amount)) {
      this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: '가방이 가득 찼습니다.' })
      return
    }
    area.drops.delete(view.id)
    if (view.kind === 'gold') player.gold += view.amount
    this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: view.kind === 'gold'
      ? `금화 ${view.amount}개를 주웠습니다.` : `${ITEMS[view.item].name} ${view.amount}개를 주웠습니다.` })
  }

  private nextRoamAt(map: MapId) {
    // Guards hold their posts between fights so a patrol never merges two camps.
    return isSideMap(map) ? Infinity : this.now + (2200 + this.random() * 3600)
  }

  private updateMonster(monster: Monster, map: MapId, area: Area) {
    const { spec } = monster
    if (monster.kind === 'manor_witch' && monster.summoner) return
    if (!monster.hp) {
      if (this.now >= monster.respawnAt) {
        Object.assign(monster, {
          hp: spec.hp, tile: monster.home, step: undefined, target: undefined, returning: false, stunnedUntil: 0, slowedUntil: 0,
          attackAt: this.now, roamAt: this.nextRoamAt(map),
        })
        if (monster.kind === 'necromancer' && !monster.summoner) this.spawnRetinue(monster, area, map)
      }
      return
    }
    if (monster.boss?.healing) tickBossHealing(monster, area, this.now)
    // The split deadline runs even when its previous target walks out of sight.
    if (monster.kind === 'manor_witch' && monster.boss?.cast) {
      const target = [...area.players.values()].find(p => inWitchRoom(p.tile))
      if (target) this.actWitch(monster, target, area)
      return
    }
    const since = monster.arrivedAt ?? this.now
    if (monster.step || monster.stunnedUntil > this.now) return
    if (spec.immobile) {
      if (spec.attack <= 0) return
      const adjacent = [...area.players.values()]
        .filter(p => !isSafe(p.tile, map) && nextTo(monster.tile, p.tile, pt => isMonsterWalkable(pt, map)))
        .sort((a, b) => distance(monster.tile, a.tile) - distance(monster.tile, b.tile))
      if (adjacent.length) {
        monster.target = adjacent[0].id
        this.hitPlayer(monster, adjacent[0], 'melee')
      } else if (![...area.players.values()].some(p => !isSafe(p.tile, map) && distance(monster.tile, p.tile) <= spec.sight)) {
        monster.target = undefined
        monster.hp = spec.hp
      }
      return
    }
    const stepMs = monster.slowedUntil > this.now ? spec.stepMs * MAGIC.slowFactor : spec.stepMs
    const withinLeash = (point: Point) => isMonsterWalkable(point, map) && distance(point, monster.home) <= spec.leash
      && (monster.kind !== 'manor_witch' || inWitchRoom(point))
    const target = monster.target ? area.players.get(monster.target) : undefined
    if (monster.target && (!target || !withinLeash(target.tile) || (!isSideMap(map) && distance(monster.tile, target.tile) > spec.sight + 2))) {
      monster.target = undefined
      monster.returning = monster.kind !== 'manor_witch'
      if (monster.kind === 'necromancer') resetBoss(monster, area)
    }
    if (monster.returning) {
      if (monster.boss) monster.boss.cast = undefined
      if (samePoint(monster.tile, monster.home)) {
        monster.returning = false
        resetBoss(monster, area)
        if (monster.kind === 'necromancer' && !monster.summoner) this.spawnRetinue(monster, area, map)
        monster.hp = spec.hp
        monster.roamAt = this.nextRoamAt(map)
      } else {
        const to = findPath(monster.tile, monster.home, withinLeash)?.[0]
        if (to) stepTo(monster, to, since, stepMs)
      }
      return
    }

    const nearby = [...area.players.values()]
      .filter(player => withinLeash(player.tile) && distance(monster.tile, player.tile) <= spec.sight
        && (!isSideMap(map) || lineClear(monster.tile, player.tile, withinLeash)))
      .sort((a, b) => distance(monster.tile, a.tile) - distance(monster.tile, b.tile))
    const candidates = monster.target && target ? [target] : nearby
    const atkKind: AttackType = spec.race === 'caster' ? 'magic' : (spec.attackKind ?? 'melee')
    const atkRange = spec.race === 'caster' ? COMBAT.casterRange : (spec.range ?? 1)
    for (const player of candidates) {
      if (monster.kind === 'manor_witch' && this.actWitch(monster, player, area)) return
      if (monster.boss && bossAction(monster, player, map, area, this.now,
        (victim, power, type, stunMs) => this.damagePlayer(monster, victim, power, type, stunMs),
        (kind, at, retinue) => {
          const id = this.spawn(area, map, kind, at, monster.id, retinue)
          if (retinue && monster.target) area.monsters.get(id)!.target = monster.target
          return id
        })) return
      const inRange = atkRange > 1
        ? distance(monster.tile, player.tile) <= atkRange && lineClear(monster.tile, player.tile, withinLeash)
        : nextTo(monster.tile, player.tile, withinLeash)
      if (inRange) {
        monster.target = player.id
        this.alertPack(monster, player, map, area)
        this.hitPlayer(monster, player, atkKind)
        return
      }
      if (monster.boss?.healing) return
      const goals = neighbors(player.tile, withinLeash)
      const to = findPathToAny(monster.tile, goals, withinLeash)?.[0]
      if (to) {
        monster.target = player.id
        this.alertPack(monster, player, map, area)
        stepTo(monster, to, since, stepMs)
        return
      }
    }

    if (monster.target) {
      monster.target = undefined
      monster.returning = true
      return
    }
    if (this.now >= monster.roamAt) {
      const choices = neighbors(monster.tile, point => isMonsterWalkable(point, map) && distance(point, monster.home) <= 2)
      const to = choices[Math.floor(choices.length * this.random())]
      if (to) stepTo(monster, to, this.now, stepMs)
      monster.roamAt = this.nextRoamAt(map)
    }
  }

  private actWitch(witch: Monster, target: Player, area: Area) {
    return witchAction(witch, target, area, this.now, this.random, () => this.id('m'),
      (victim, power) => this.damagePlayer(witch, victim, power, 'magic'))
  }

  private hitPlayer(monster: Monster, player: Player, type: AttackType) {
    if (this.now < monster.attackAt || isSafe(player.tile, player.map)) return
    monster.direction = facing(monster.tile, player.tile)
    const { spec } = monster
    monster.attackAt = this.now + spec.attackMs * (monster.boss?.enraged ? RULES.boss_rage_interval : 1)
    if (type === 'magic') {
      this.emit(player, { kind: 'skill', skill: 'darkBolt', caster: monster.id, target: player.id, from: monster.tile, at: player.tile })
    } else if (type === 'ranged') {
      this.emit(player, { kind: 'skill', skill: spec.projectile ?? 'arrow', caster: monster.id, target: player.id, from: monster.tile, at: player.tile })
    }
    this.damagePlayer(monster, player, spec.attack, type)
  }

  private damagePlayer(monster: Monster, player: Player, power: number, type: 'melee' | 'ranged' | 'magic' | 'pattern', stunMs?: number) {
    const stats = deriveStats(player, this.now)
    const hit = rollDamage(power, this.random, stats.evade)
    const blocked = type === 'melee' && hit > 0 && stats.block > 0 && this.random() < stats.block
    const armor = type === 'magic' && (monster.spec.race === 'caster' || monster.spec.attackKind === 'magic')
      ? Math.floor(stats.defense * COMBAT.casterArmorFactor) : stats.defense
    const base = hit && !blocked ? Math.max(1, hit - armor) : 0
    const damage = type === 'magic' ? magicDamage(base, stats.mr) : base
    const stunApplied = !!(stunMs && hit > 0 && !blocked)
    this.emit(player, {
      kind: 'hit', attacker: monster.id, target: player.id, at: player.tile, damage,
      blocked: blocked || undefined, stun: stunApplied || undefined,
    })
    if (blocked && stats.reflect > 0 && monster.hp > 0) {
      const reflected = reflectedDamage(hit, stats.reflect)
      if (reflected > 0) {
        const area = this.area(player.map)
        this.emit(player, { kind: 'hit', attacker: player.id, target: monster.id, at: monster.tile, damage: reflected, reflect: true })
        if (this.resolveImage(monster, area)) return
        this.leech(player, Math.min(monster.hp, reflected), stats.maxHp)
        monster.hp = Math.max(0, monster.hp - reflected)
        if (monster.hp <= 0) this.killMonster(player, monster, area, true)
      }
    }
    if (damage && type === 'melee' && monster.spec.slowMs) player.slowedUntil = this.now + monster.spec.slowMs
    if (damage && type === 'melee' && monster.spec.race === 'poison' && !monster.boss
      && player.poisonTickAt === undefined && this.random() < poisonChance(stats.poisonResist)) {
      player.buffUntil.poison = this.now + COMBAT.poisonDuration
      player.poisonTickAt = this.now + COMBAT.poisonInterval
    }
    if (stunApplied) this.stunPlayer(player, stunMs!)
    this.loseHp(player, damage)
  }

  private loseHp(player: Player, damage: number) {
    player.hp -= damage
    if (player.hp <= 0) {
      if ((player.inventory.revive_stone ?? 0) > 0 && (player.buffUntil.revive_cd ?? 0) <= this.now && consume(player, 'revive_stone')) {
        delete player.buffUntil.poison
        player.poisonTickAt = undefined
        player.stunnedUntil = undefined
        player.slowedUntil = undefined
        const stats = deriveStats(player, this.now)
        player.hp = Math.max(1, Math.round(stats.maxHp * RULES.revive_stone_hp_fraction))
        player.buffUntil.revive_cd = this.now + RULES.revive_stone_cooldown_ms
        this.emit(player, { kind: 'revive', target: player.id, at: player.tile, amount: player.hp })
        this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: `부활의 돌이 발동해 HP ${player.hp}(으)로 즉시 부활했습니다.` })
        return
      }
      delete player.buffUntil.poison
      player.poisonTickAt = undefined
      player.stunnedUntil = undefined
      if (player.morph) this.clearMorph(player)
      this.cancelReturn(player)
      this.emit(player, { kind: 'death', target: player.id, at: player.tile })
      player.hp = deriveStats(player, this.now).maxHp
      player.xp -= deathXpLoss(player.xp)
      this.changeMap(player, FIELD_MAP, SPAWN)
      this.emit(player, { kind: 'respawn', target: player.id, at: SPAWN })
    }
  }
}
