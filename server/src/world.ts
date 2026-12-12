import {
  actionTimes, attackPower, BUFF_ITEMS, deathXpLoss, DROP_LIFETIME_MS, enhancementChance, gainXp, gearName, gearPower,
  isGear, isScroll, ITEMS, MAP_COMBAT, maxHp, monsterStats, POTION_COOLDOWN_MS, RETURN_CAST_MS, rollDamage, rollLoot,
  SPEED_BUFFS, xpNeeded,
} from '../../shared/src/content.js'
import type { AutoAction } from '../../shared/src/auto.js'
import type { BuffId, BuffTimes, ConsumableId, ItemId, MonsterKind } from '../../shared/src/content.js'
import {
  distance, exitAt, facing, FIELD_MAP, isMonsterWalkable, isSafe, isWalkable, MAP_IDS, MERCHANT, samePoint, SPAWN,
} from '../../shared/src/map.js'
import type { MapId, Point } from '../../shared/src/map.js'
import { canStep, findPath, findPathToAny, neighbors } from '../../shared/src/path.js'
import type { Walkable } from '../../shared/src/path.js'
import type { ClientMessage, DropView, GameEvent, MonsterView, PlayerView, ServerMessage } from '../../shared/src/protocol.js'
import { arrive, position, stepTo } from './motion.js'
import type { Motion } from './motion.js'
import { autoDrops, autoSupplies, autoTargets, autoWalkable } from './auto.js'
import { addToBag, bagSlots, canAddToBag, consume, equippedGear, removeGear } from './bag.js'
import { restoreBag } from './progress.js'
import type { Progress } from './progress.js'

type Intent = { type: 'move'; path: Point[] }
  | { type: 'attack' | 'pickup'; id: string; target?: Point; path: Point[] }
  | { type: 'shopOpen'; target?: Point; path: Point[] }

interface Player extends Omit<Progress, 'buffs'>, Motion {
  id: string
  name: string
  attackAt: number
  buffUntil: BuffTimes
  cooldowns: Partial<Record<ConsumableId, number>>
  returnAt?: number
  shop: boolean
  intent?: Intent
  auto?: { center: Point; action: AutoAction; roamAt: number }
}

interface Monster extends Motion {
  id: string
  kind: MonsterKind
  spec: ReturnType<typeof monsterStats>
  home: Point
  hp: number
  attackAt: number
  roamAt: number
  respawnAt: number
  target?: string
  returning: boolean
}

interface Drop {
  view: DropView
  expiresAt: number
}

type State = Extract<ServerMessage, { type: 'state' }>
type GameplayMessage = Exclude<ClientMessage, { type: 'join' | 'chat' }>
type Reply = Extract<ServerMessage, { type: 'notice' | 'chooseEnhancement' }>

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

interface Area {
  players: Map<string, Player>
  monsters: Map<string, Monster>
  drops: Map<string, Drop>
  events: GameEvent[]
  view: Pick<State, 'players' | 'monsters' | 'drops'>
}

export class World {
  private players = new Map<string, Player>()
  private areas = new Map<MapId, Area>()
  private announcements: { map: MapId; text: string }[] = []
  private number = 0
  private tickNumber = 0
  private now = 0

  constructor(private random: () => number = Math.random) {
    for (const map of MAP_IDS) {
      const area: Area = {
        players: new Map(), monsters: new Map(), drops: new Map(), events: [],
        view: { players: [], monsters: [], drops: [] },
      }
      for (const { kind, at } of MAP_COMBAT[map].spawns) {
        const id = this.id('m')
        const spec = monsterStats(kind, map)
        area.monsters.set(id, {
          id, kind, spec, home: at, tile: at, direction: 2, hp: spec.hp, returning: false,
          attackAt: 0, respawnAt: 0, roamAt: this.roamDelay(),
        })
      }
      this.areas.set(map, area)
    }
  }

  private area(map: MapId): Area {
    return this.areas.get(map)!
  }

  private emit(player: Player, event: GameEvent) {
    this.area(player.map).events.push(event)
  }

  private changeMap(player: Player, map: MapId, tile: Point) {
    this.area(player.map).players.delete(player.id)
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

  addPlayer(name: string, { buffs, ...progress }: Progress): string {
    const id = this.id('p')
    const buffUntil: BuffTimes = {}
    for (const buff of Object.keys(buffs) as BuffId[]) buffUntil[buff] = this.now + buffs[buff]!
    const player: Player = {
      ...progress, ...restoreBag(progress), quickbar: [...progress.quickbar], autoSettings: { ...progress.autoSettings },
      id, name, direction: 0, attackAt: 0, cooldowns: {}, buffUntil, shop: false,
    }
    this.players.set(id, player)
    this.area(player.map).players.set(id, player)
    return id
  }

  progress(id: string): Progress | undefined {
    const player = this.players.get(id)
    if (!player) return
    const { level, xp, gold, inventory, gear, equipped, nextGearId, quickbar, buffUntil, map, autoSettings, tile, hp } = player
    return { level, xp, gold, inventory: { ...inventory }, gear: gear.map(entry => ({ ...entry })),
      equipped: { ...equipped }, nextGearId, quickbar: [...quickbar], buffs: activeTimes(buffUntil, this.now),
      map, autoSettings: { ...autoSettings }, tile, hp }
  }

  removePlayer(id: string) {
    const player = this.players.get(id)
    if (!player) return
    const area = this.area(player.map)
    area.players.delete(id)
    area.view.players = area.view.players.filter(view => view.id !== id)
    this.players.delete(id)
  }

  input(id: string, message: GameplayMessage): Reply | undefined {
    const player = this.players.get(id)
    if (!player || player.hp <= 0) return
    const area = this.area(player.map)
    switch (message.type) {
      case 'autoSettings': {
        player.autoSettings = { ...message.settings }
        const auto = player.auto
        if (auto && auto.action !== 'return') {
          if (distance(player.step?.to ?? player.tile, auto.center) > message.settings.radius
            || distance(player.tile, auto.center) > message.settings.radius) {
            this.stopAuto(player)
            return notice('현재 위치가 새 사냥 반경을 벗어나 자동사냥을 멈췄습니다.')
          }
          player.intent = undefined
          auto.action = 'search'
        }
        break
      }
      case 'autoToggle':
        if (player.auto) this.stopAuto(player)
        else if (player.returnAt === undefined) {
          player.shop = false
          player.intent = undefined
          if (player.step && exitAt(player.step.to, player.map)) player.step = undefined
          player.auto = { center: player.tile, action: 'search', roamAt: this.now }
        }
        break
      case 'move': {
        this.stopAuto(player)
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
          const slot = ITEMS[gear.item].slot
          player.equipped[slot] = player.equipped[slot] === gear.id ? null : gear.id
        }
        break
      }
      case 'use':
        if (!isGear(message.item)) return this.useManually(player, message.item)
        break
      case 'quickBind':
        if (message.slot >= 0 && message.slot < player.quickbar.length
          && (message.item === null || player.inventory[message.item])) player.quickbar[message.slot] = message.item
        break
      case 'quickUse': {
        const item = player.quickbar[message.slot]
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

  private stopAuto(player: Player) {
    if (!player.auto) return
    if (player.auto.action === 'return') this.cancelReturn(player)
    player.auto = undefined
    player.intent = undefined
  }

  private useManually(player: Player, item: ConsumableId) {
    const wasCasting = player.returnAt !== undefined
    const reply = this.use(player, item)
    if (!wasCasting && player.returnAt !== undefined) this.stopAuto(player)
    return reply
  }

  private approach(player: Player, intent: Intent) {
    this.cancelReturn(player)
    player.shop = false
    player.intent = intent
  }

  private cancelReturn(player: Player) {
    if (player.returnAt === undefined) return
    player.returnAt = undefined
    this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: '귀환이 취소됐습니다.' })
  }

  private use(player: Player, item: ConsumableId): Reply | undefined {
    if (!player.inventory[item] || this.now < (player.cooldowns[item] ?? 0)) return
    if (isScroll(item)) return { type: 'chooseEnhancement', scroll: item }
    const spec = ITEMS[item]
    if (spec.kind === 'return') {
      if (isSafe(player.tile, player.map)) return notice('이미 솔등 마을에 있습니다.')
      if (player.returnAt !== undefined) return
      player.intent = undefined
      player.returnAt = this.now + RETURN_CAST_MS
      return
    }
    if (spec.kind === 'heal') {
      const amount = Math.min(spec.heal, maxHp(player.level) - player.hp)
      if (!amount) return
      player.hp += amount
      this.emit(player, { kind: 'heal', target: player.id, at: player.tile, amount })
    } else {
      player.buffUntil[spec.buff] = this.now + SPEED_BUFFS[spec.buff].duration
    }
    consume(player, item)
    player.cooldowns[item] = this.now + POTION_COOLDOWN_MS
  }

  private enhance(player: Player, { scroll, gearId, level, confirmRisk }: Extract<ClientMessage, { type: 'enhance' }>) {
    const gear = player.gear.find(entry => entry.id === gearId)
    if (!player.inventory[scroll] || !gear || ITEMS[gear.item].slot !== ITEMS[scroll].slot || gear.level !== level) {
      return notice('주문서나 대상 장비가 달라졌습니다.')
    }
    const nextLevel = level + 1
    const chance = enhancementChance(ITEMS[gear.item].slot, nextLevel)
    if (chance < 1 && !confirmRisk) return notice('안전선을 넘는 강화에는 확인이 필요합니다.')
    consume(player, scroll)
    const success = chance === 1 || this.random() < chance
    const beforeName = gearName(gear)
    if (success) gear.level = nextLevel
    else removeGear(player, gear)
    const text = success ? `${player.name} 님이 ${gearName(gear)} 강화에 성공했습니다.`
      : `${player.name} 님의 ${beforeName} 장비가 강화에 실패해 사라졌습니다.`
    this.emit(player, { kind: 'enhance', target: player.id, at: player.tile, success, text,
      announce: !success || nextLevel >= 7 })
    if (!success || nextLevel >= 7) this.announcements.push({ map: player.map, text })
    console.log(JSON.stringify({ event: 'enhance', player: player.name, item: ITEMS[gear.item].name,
      before: level, after: success ? nextLevel : null, success }))
  }

  private canTrade(player: Player) {
    return player.map === FIELD_MAP && player.shop && !player.step && isSafe(player.tile)
      && nextTo(player.tile, MERCHANT, point => isWalkable(point))
  }

  private buy(player: Player, item: ItemId) {
    if (!this.canTrade(player)) return notice('상인에게 다가가 상점을 여세요.')
    const spec = ITEMS[item]
    if (spec.buy === null) return notice('상점에서 판매하지 않는 물건입니다.')
    if (player.gold < spec.buy) return notice('금화가 부족합니다.')
    if (!addToBag(player, item)) return notice('가방에 빈자리가 없거나 묶음이 가득 찼습니다.')
    player.gold -= spec.buy
    return notice(`${spec.name} 구매 · ${spec.buy} 금화`)
  }

  private sell(player: Player, message: Extract<ClientMessage, { type: 'sell' }>) {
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
    this.now = now
    this.tickNumber++
    for (const area of this.areas.values()) {
      for (const [id, drop] of area.drops) if (drop.expiresAt <= now) area.drops.delete(id)
      for (const monster of area.monsters.values()) if (monster.hp) arrive(monster, now)
    }
    for (const player of this.players.values()) arrive(player, now)
    for (const player of this.players.values()) this.updatePlayer(player)
    for (const [map, area] of this.areas) {
      for (const monster of area.monsters.values()) this.updateMonster(monster, map, area)
    }
    for (const area of this.areas.values()) {
      area.view = {
        players: [...area.players.values()].map((player): PlayerView => {
          const weapon = equippedGear(player, 'weapon')
          const spec = weapon && ITEMS[weapon.item]
          const glow = weapon?.level ?? 0
          return {
            ...position(player, now), id: player.id, name: player.name, level: player.level, direction: player.direction,
            hp: player.hp, maxHp: maxHp(player.level),
            hasted: Object.keys(activeTimes(player.buffUntil, now)).length > 0, casting: player.returnAt !== undefined,
            weapon: spec?.slot === 'weapon' ? spec.icon : null, armored: player.equipped.armor !== null,
            glow: glow >= 9 ? 2 : glow >= 7 ? 1 : 0,
          }
        }),
        monsters: [...area.monsters.values()].filter(monster => monster.hp > 0).map((monster): MonsterView => ({
          ...position(monster, now), id: monster.id, kind: monster.kind, direction: monster.direction,
          hp: monster.hp, maxHp: monster.spec.hp,
        })),
        drops: [...area.drops.values()].map(drop => drop.view),
      }
    }
  }

  state(id: string): State | undefined {
    const player = this.players.get(id)
    if (!player) return
    const armor = equippedGear(player, 'armor')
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
        xp: player.xp, nextXp: xpNeeded(player.level), gold: player.gold, inventory, bagSlots: bagSlots(player),
        gear: player.gear.map(gear => ({ ...gear })), equipped: { ...player.equipped }, quickbar: [...player.quickbar],
        buffs: activeTimes(player.buffUntil, this.now), cooldowns: activeTimes(player.cooldowns, this.now),
        shop: this.canTrade(player), attack: attackPower(player.level, equippedGear(player, 'weapon')),
        defense: armor ? gearPower(armor) : 0, safe: isSafe(player.tile, player.map),
        auto: { settings: { ...player.autoSettings }, action, target },
      },
    }
  }

  clearEvents() {
    for (const area of this.areas.values()) area.events = []
    this.announcements = []
  }

  private updatePlayer(player: Player) {
    if (player.returnAt !== undefined) {
      if (isSafe(player.tile, player.map)) {
        this.stopAuto(player)
        this.cancelReturn(player)
      } else if (this.now >= player.returnAt) {
        player.returnAt = undefined
        if (consume(player, 'homeSeal')) {
          this.changeMap(player, FIELD_MAP, SPAWN)
          player.cooldowns.homeSeal = this.now + POTION_COOLDOWN_MS
          this.emit(player, { kind: 'return', target: player.id, at: SPAWN })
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
    if (!intent || player.step) return
    const { stepMs } = actionTimes(player.buffUntil, since)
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
      && nextTo(player.tile, target, interaction)) {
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
    const supplies = autoSupplies(settings, player.hp, maxHp(player.level), !!player.inventory.emberTonic, bagSlots(player))
    if (supplies.stop) {
      this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: supplies.stop })
      if (!isSafe(player.tile, player.map)) this.use(player, 'homeSeal')
      if (player.returnAt !== undefined) auto.action = 'return'
      else {
        this.stopAuto(player)
        this.emit(player, { kind: 'notice', target: player.id, at: player.tile, text: '자동사냥을 멈췄습니다.' })
      }
      return
    }

    if (supplies.heal) this.use(player, 'emberTonic')
    if (settings.haste) {
      for (const item of BUFF_ITEMS) {
        if ((player.buffUntil[ITEMS[item].buff] ?? 0) <= this.now) this.use(player, item)
      }
    }
    if (player.step) return

    const combatTile = (point: Point) => walking(point) && isMonsterWalkable(point, player.map)
    const intent = player.intent
    if (intent?.type === 'attack') {
      const target = area.monsters.get(intent.id)
      if (target?.hp && combatTile(target.tile)) return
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
      const alreadyNear = combatTile(player.tile) && nextTo(player.tile, target.tile, combatTile)
      const path = alreadyNear ? [] : this.interactionPath(player.tile, target.tile, walking, combatTile, false)
      if (path === null) continue
      player.intent = { type: 'attack', id: target.id, target: target.tile, path }
      auto.action = 'attack'
      return
    }
    auto.action = 'search'
    if (this.now < auto.roamAt) return
    const choices = neighbors(player.tile, walking)
    const next = choices[Math.floor(this.random() * choices.length)]
    if (next) stepTo(player, next, this.now, 480)
    auto.roamAt = this.now + 1200
  }

  private hitMonster(player: Player, monster: Monster, area: Area) {
    if (this.now < player.attackAt) return
    player.direction = facing(player.tile, monster.tile)
    player.attackAt = this.now + actionTimes(player.buffUntil, this.now).attackMs
    const hit = rollDamage(attackPower(player.level, equippedGear(player, 'weapon')), this.random)
    const damage = hit ? Math.max(1, hit - monster.spec.defense) : 0
    this.emit(player, { kind: 'hit', attacker: player.id, target: monster.id, at: monster.tile, damage })
    if (!damage) return
    monster.hp = Math.max(0, monster.hp - damage)
    if (monster.hp > 0) return
    monster.respawnAt = this.now + monster.spec.respawnMs
    this.emit(player, { kind: 'death', target: monster.id, at: monster.tile })
    const progress = gainXp(player.level, player.xp, monster.spec.xp)
    if (player.level !== progress.level) {
      player.hp = maxHp(progress.level)
      this.emit(player, { kind: 'level', target: player.id, at: player.tile })
    }
    Object.assign(player, progress)
    for (const [pileIndex, loot] of rollLoot(monster.kind, this.random, player.map).entries()) {
      const id = this.id('d')
      area.drops.set(id, { view: { ...monster.tile, ...loot, id, pileIndex }, expiresAt: this.now + DROP_LIFETIME_MS })
    }
    player.intent = undefined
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

  private roamDelay() {
    return 2200 + this.random() * 3600
  }

  private updateMonster(monster: Monster, map: MapId, area: Area) {
    const { spec } = monster
    if (!monster.hp) {
      if (this.now >= monster.respawnAt) Object.assign(monster, {
        hp: spec.hp, tile: monster.home, step: undefined, target: undefined, returning: false,
        attackAt: this.now, roamAt: this.now + this.roamDelay(),
      })
      return
    }
    const since = monster.arrivedAt ?? this.now
    if (monster.step) return
    const withinLeash = (point: Point) => isMonsterWalkable(point, map) && distance(point, monster.home) <= spec.leash
    const target = monster.target ? area.players.get(monster.target) : undefined
    if (monster.target && (!target || !withinLeash(target.tile) || distance(monster.tile, target.tile) > spec.sight + 2)) {
      monster.target = undefined
      monster.returning = true
    }
    if (monster.returning) {
      if (samePoint(monster.tile, monster.home)) {
        monster.returning = false
        monster.hp = spec.hp
        monster.roamAt = this.now + this.roamDelay()
      } else {
        const to = findPath(monster.tile, monster.home, withinLeash)?.[0]
        if (to) stepTo(monster, to, since, spec.stepMs)
      }
      return
    }

    const nearby = [...area.players.values()]
      .filter(player => withinLeash(player.tile) && distance(monster.tile, player.tile) <= spec.sight)
      .sort((a, b) => distance(monster.tile, a.tile) - distance(monster.tile, b.tile))
    const candidates = monster.target && target ? [target] : nearby
    for (const player of candidates) {
      if (nextTo(monster.tile, player.tile, withinLeash)) {
        monster.target = player.id
        this.hitPlayer(monster, player)
        return
      }
      const goals = neighbors(player.tile, withinLeash)
      const to = findPathToAny(monster.tile, goals, withinLeash)?.[0]
      if (to) {
        monster.target = player.id
        stepTo(monster, to, since, spec.stepMs)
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
      if (to) stepTo(monster, to, this.now, spec.stepMs)
      monster.roamAt = this.now + this.roamDelay()
    }
  }

  private hitPlayer(monster: Monster, player: Player) {
    if (this.now < monster.attackAt || isSafe(player.tile, player.map)) return
    monster.direction = facing(monster.tile, player.tile)
    const { spec } = monster
    monster.attackAt = this.now + spec.attackMs
    const hit = rollDamage(spec.attack, this.random)
    const armor = equippedGear(player, 'armor')
    const damage = hit ? Math.max(1, hit - (armor ? gearPower(armor) : 0)) : 0
    this.emit(player, { kind: 'hit', attacker: monster.id, target: player.id, at: player.tile, damage })
    player.hp -= damage
    if (player.hp <= 0) {
      this.cancelReturn(player)
      this.emit(player, { kind: 'death', target: player.id, at: player.tile })
      player.hp = maxHp(player.level)
      player.xp -= deathXpLoss(player.xp)
      this.changeMap(player, FIELD_MAP, SPAWN)
      this.emit(player, { kind: 'respawn', target: player.id, at: SPAWN })
    }
  }
}
