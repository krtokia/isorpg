import {
  actionTimes, attackPower, deathXpLoss, DROP_LIFETIME_MS, enhancementChance, gainXp, gearName, gearPower,
  isGear, isScroll, ITEMS, maxHp, MONSTERS, MONSTER_SPAWNS, POTION_COOLDOWN_MS, RETURN_CAST_MS, rollDamage, rollLoot,
  SPEED_BUFFS, xpNeeded,
} from '../../shared/src/content.js'
import type { BuffId, BuffTimes, ConsumableId, ItemId, MonsterKind } from '../../shared/src/content.js'
import {
  distance, facing, isMonsterWalkable, isSafe, isWalkable, MERCHANT, samePoint, SPAWN,
} from '../../shared/src/map.js'
import type { Point } from '../../shared/src/map.js'
import { canStep, findPath, findPathToAny, neighbors } from '../../shared/src/path.js'
import type { Walkable } from '../../shared/src/path.js'
import type { ClientMessage, DropView, GameEvent, MonsterView, PlayerView, ServerMessage } from '../../shared/src/protocol.js'
import { arrive, position, stepTo } from './motion.js'
import type { Motion } from './motion.js'
import { addToBag, bagSlots, consume, equippedGear, removeGear } from './bag.js'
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
}

interface Monster extends Motion {
  id: string
  kind: MonsterKind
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

export class World {
  private players = new Map<string, Player>()
  private monsters = new Map<string, Monster>()
  private drops = new Map<string, Drop>()
  private events: GameEvent[] = []
  private number = 0
  private tickNumber = 0
  private now = 0
  private publicView: Pick<State, 'players' | 'monsters' | 'drops'> = { players: [], monsters: [], drops: [] }

  constructor(private random: () => number = Math.random) {
    for (const { kind, at } of MONSTER_SPAWNS) {
      const id = this.id('m')
      this.monsters.set(id, {
        id, kind, home: at, tile: at, direction: 2, hp: MONSTERS[kind].hp, returning: false,
        attackAt: 0, respawnAt: 0, roamAt: this.roamDelay(),
      })
    }
  }

  private id(prefix: string): string {
    return prefix + ++this.number
  }

  addPlayer(name: string, { buffs, ...progress }: Progress): string {
    const id = this.id('p')
    const buffUntil: BuffTimes = {}
    for (const buff of Object.keys(buffs) as BuffId[]) buffUntil[buff] = this.now + buffs[buff]!
    this.players.set(id, {
      ...progress, ...restoreBag(progress), quickbar: [...progress.quickbar],
      id, name, direction: 0, attackAt: 0, cooldowns: {}, buffUntil, shop: false,
    })
    return id
  }

  progress(id: string): Progress | undefined {
    const player = this.players.get(id)
    if (!player) return
    const { level, xp, gold, inventory, gear, equipped, nextGearId, quickbar, buffUntil, tile, hp } = player
    return { level, xp, gold, inventory: { ...inventory }, gear: gear.map(entry => ({ ...entry })),
      equipped: { ...equipped }, nextGearId, quickbar: [...quickbar], buffs: activeTimes(buffUntil, this.now), tile, hp }
  }

  removePlayer(id: string) {
    this.players.delete(id)
  }

  input(id: string, message: GameplayMessage): Reply | undefined {
    const player = this.players.get(id)
    if (!player || player.hp <= 0) return
    switch (message.type) {
      case 'move': {
        this.cancelReturn(player)
        player.shop = false
        if (player.intent?.type === 'shopOpen') player.intent = undefined
        const target = { x: message.x, y: message.y }
        if (!isWalkable(target)) return
        const path = findPath(player.step?.to ?? player.tile, target, isWalkable)
        if (path) player.intent = { type: 'move', path }
        break
      }
      case 'attack': {
        const monster = this.monsters.get(message.id)
        if (monster?.hp && !isSafe(monster.tile)) this.approach(player, { type: 'attack', id: monster.id, path: [] })
        break
      }
      case 'pickup':
        if (this.drops.has(message.id)) this.approach(player, { type: 'pickup', id: message.id, path: [] })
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
        if (!isGear(message.item)) return this.use(player, message.item)
        break
      case 'quickBind':
        if (message.slot >= 0 && message.slot < player.quickbar.length
          && (message.item === null || player.inventory[message.item])) player.quickbar[message.slot] = message.item
        break
      case 'quickUse': {
        const item = player.quickbar[message.slot]
        if (item) return this.use(player, item)
        break
      }
      case 'shopOpen':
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

  private approach(player: Player, intent: Intent) {
    this.cancelReturn(player)
    player.shop = false
    player.intent = intent
  }

  private cancelReturn(player: Player) {
    if (player.returnAt === undefined) return
    player.returnAt = undefined
    this.events.push({ kind: 'notice', target: player.id, at: player.tile, text: '귀환이 취소됐습니다.' })
  }

  private use(player: Player, item: ConsumableId): Reply | undefined {
    if (!player.inventory[item] || this.now < (player.cooldowns[item] ?? 0)) return
    if (isScroll(item)) return { type: 'chooseEnhancement', scroll: item }
    const spec = ITEMS[item]
    if (spec.kind === 'return') {
      if (isSafe(player.tile)) return notice('이미 솔등 마을에 있습니다.')
      if (player.returnAt !== undefined) return
      player.intent = undefined
      player.returnAt = this.now + RETURN_CAST_MS
      return
    }
    if (spec.kind === 'heal') {
      const amount = Math.min(spec.heal, maxHp(player.level) - player.hp)
      if (!amount) return
      player.hp += amount
      this.events.push({ kind: 'heal', target: player.id, at: player.tile, amount })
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
    this.events.push({ kind: 'enhance', target: player.id, at: player.tile, success, text,
      announce: !success || nextLevel >= 7 })
    console.log(JSON.stringify({ event: 'enhance', player: player.name, item: ITEMS[gear.item].name,
      before: level, after: success ? nextLevel : null, success }))
  }

  private canTrade(player: Player) {
    return player.shop && !player.step && isSafe(player.tile) && nextTo(player.tile, MERCHANT, isWalkable)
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
    for (const [id, drop] of this.drops) if (drop.expiresAt <= now) this.drops.delete(id)
    for (const player of this.players.values()) arrive(player, now)
    for (const monster of this.monsters.values()) if (monster.hp) arrive(monster, now)
    for (const player of this.players.values()) this.updatePlayer(player)
    for (const monster of this.monsters.values()) this.updateMonster(monster)
    this.publicView = {
      players: [...this.players.values()].map((player): PlayerView => {
        const weapon = equippedGear(player, 'weapon')
        const spec = weapon && ITEMS[weapon.item]
        const glow = weapon?.level ?? 0
        return {
          ...position(player, now), id: player.id, name: player.name, level: player.level, direction: player.direction,
          hp: player.hp, maxHp: maxHp(player.level), hasted: Object.keys(activeTimes(player.buffUntil, now)).length > 0,
          casting: player.returnAt !== undefined, weapon: spec?.slot === 'weapon' ? spec.icon : null,
          armored: player.equipped.armor !== null, glow: glow >= 9 ? 2 : glow >= 7 ? 1 : 0,
        }
      }),
      monsters: [...this.monsters.values()].filter(monster => monster.hp > 0).map((monster): MonsterView => ({
        ...position(monster, now), id: monster.id, kind: monster.kind, direction: monster.direction,
        hp: monster.hp, maxHp: MONSTERS[monster.kind].hp,
      })),
      drops: [...this.drops.values()].map(drop => drop.view),
    }
  }

  state(id: string): State | undefined {
    const player = this.players.get(id)
    if (!player) return
    const armor = equippedGear(player, 'armor')
    const inventory = { ...player.inventory }
    for (const gear of player.gear) inventory[gear.item] = (inventory[gear.item] ?? 0) + 1
    const events = this.events.filter(event => event.kind !== 'notice' || event.target === id)
    return { type: 'state', tick: this.tickNumber, ...this.publicView, events,
      self: {
        xp: player.xp, nextXp: xpNeeded(player.level), gold: player.gold, inventory, bagSlots: bagSlots(player),
        gear: player.gear.map(gear => ({ ...gear })), equipped: { ...player.equipped }, quickbar: [...player.quickbar],
        buffs: activeTimes(player.buffUntil, this.now), cooldowns: activeTimes(player.cooldowns, this.now),
        shop: this.canTrade(player), attack: attackPower(player.level, equippedGear(player, 'weapon')),
        defense: armor ? gearPower(armor) : 0, safe: isSafe(player.tile),
      },
    }
  }

  clearEvents() {
    this.events = []
  }

  private updatePlayer(player: Player) {
    if (player.returnAt !== undefined) {
      if (isSafe(player.tile)) this.cancelReturn(player)
      else if (this.now >= player.returnAt) {
        player.returnAt = undefined
        if (consume(player, 'homeSeal')) {
          player.tile = SPAWN
          player.direction = 0
          player.step = undefined
          player.cooldowns.homeSeal = this.now + POTION_COOLDOWN_MS
          this.events.push({ kind: 'return', target: player.id, at: SPAWN })
        }
      }
      return
    }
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

    const monster = intent.type === 'attack' ? this.monsters.get(intent.id) : undefined
    const drop = intent.type === 'pickup' ? this.drops.get(intent.id) : undefined
    const merchant = intent.type === 'shopOpen'
    const target = merchant ? MERCHANT : monster?.hp ? monster.tile : drop?.view
    if (!target || (monster && isSafe(target))) {
      player.intent = undefined
      return
    }

    const walkable = monster ? isMonsterWalkable : isWalkable
    if ((!monster || !isSafe(player.tile)) && (!merchant || isSafe(player.tile)) && nextTo(player.tile, target, walkable)) {
      if (merchant) {
        player.shop = true
        player.intent = undefined
      }
      if (monster) this.hitMonster(player, monster)
      if (drop) this.pickup(player, drop)
      return
    }

    if (!intent.target || !samePoint(intent.target, target)) {
      const goals = neighbors(target, walkable)
      if (!monster) goals.push(target)
      const route = findPathToAny(player.tile, goals, isWalkable)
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

  private hitMonster(player: Player, monster: Monster) {
    if (this.now < player.attackAt) return
    player.direction = facing(player.tile, monster.tile)
    player.attackAt = this.now + actionTimes(player.buffUntil, this.now).attackMs
    const damage = rollDamage(attackPower(player.level, equippedGear(player, 'weapon')), this.random)
    this.events.push({ kind: 'hit', attacker: player.id, target: monster.id, at: monster.tile, damage })
    if (!damage) return
    monster.hp = Math.max(0, monster.hp - damage)
    if (monster.hp > 0) return
    monster.respawnAt = this.now + MONSTERS[monster.kind].respawnMs
    this.events.push({ kind: 'death', target: monster.id, at: monster.tile })
    const progress = gainXp(player.level, player.xp, MONSTERS[monster.kind].xp)
    if (player.level !== progress.level) {
      player.hp = maxHp(progress.level)
      this.events.push({ kind: 'level', target: player.id, at: player.tile })
    }
    Object.assign(player, progress)
    for (const [pileIndex, loot] of rollLoot(monster.kind, this.random).entries()) {
      const id = this.id('d')
      this.drops.set(id, { view: { ...monster.tile, ...loot, id, pileIndex }, expiresAt: this.now + DROP_LIFETIME_MS })
    }
    player.intent = undefined
  }

  private pickup(player: Player, { view }: Drop) {
    player.intent = undefined
    if (!this.drops.has(view.id)) return
    if (view.kind === 'item' && !addToBag(player, view.item, view.amount)) {
      this.events.push({ kind: 'notice', target: player.id, at: player.tile, text: '가방이 가득 찼습니다.' })
      return
    }
    this.drops.delete(view.id)
    if (view.kind === 'gold') player.gold += view.amount
    this.events.push({ kind: 'notice', target: player.id, at: player.tile, text: view.kind === 'gold'
      ? `금화 ${view.amount}개를 주웠습니다.` : `${ITEMS[view.item].name} ${view.amount}개를 주웠습니다.` })
  }

  private roamDelay() {
    return 2200 + this.random() * 3600
  }

  private updateMonster(monster: Monster) {
    const spec = MONSTERS[monster.kind]
    if (!monster.hp) {
      if (this.now >= monster.respawnAt) Object.assign(monster, {
        hp: spec.hp, tile: monster.home, step: undefined, target: undefined, returning: false,
        attackAt: this.now, roamAt: this.now + this.roamDelay(),
      })
      return
    }
    const since = monster.arrivedAt ?? this.now
    if (monster.step) return
    const withinLeash = (point: Point) => isMonsterWalkable(point) && distance(point, monster.home) <= spec.leash
    const target = monster.target ? this.players.get(monster.target) : undefined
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

    const nearby = [...this.players.values()]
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
      const choices = neighbors(monster.tile, point => isMonsterWalkable(point) && distance(point, monster.home) <= 2)
      const to = choices[Math.floor(choices.length * this.random())]
      if (to) stepTo(monster, to, this.now, spec.stepMs)
      monster.roamAt = this.now + this.roamDelay()
    }
  }

  private hitPlayer(monster: Monster, player: Player) {
    if (this.now < monster.attackAt || isSafe(player.tile)) return
    monster.direction = facing(monster.tile, player.tile)
    const spec = MONSTERS[monster.kind]
    monster.attackAt = this.now + spec.attackMs
    const hit = rollDamage(spec.attack, this.random)
    const armor = equippedGear(player, 'armor')
    const damage = hit ? Math.max(1, hit - (armor ? gearPower(armor) : 0)) : 0
    this.events.push({ kind: 'hit', attacker: monster.id, target: player.id, at: player.tile, damage })
    player.hp -= damage
    if (player.hp <= 0) {
      this.cancelReturn(player)
      this.events.push({ kind: 'death', target: player.id, at: player.tile })
      player.hp = maxHp(player.level)
      player.xp -= deathXpLoss(player.xp)
      player.tile = SPAWN
      player.direction = 0
      player.step = undefined
      player.intent = undefined
      this.events.push({ kind: 'respawn', target: player.id, at: SPAWN })
    }
  }
}
