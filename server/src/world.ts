import {
  attackPower, deathXpLoss, DROP_LIFETIME_MS, gainXp, ITEMS, maxHp, MONSTERS, MONSTER_SPAWNS,
  PLAYER_ATTACK_MS, PLAYER_STEP_MS, POTION_COOLDOWN_MS, rollDamage, rollLoot, xpNeeded,
} from '../../shared/src/content.js'
import type { MonsterKind } from '../../shared/src/content.js'
import {
  distance, facing, isMonsterWalkable, isSafe, isWalkable, samePoint, SPAWN,
} from '../../shared/src/map.js'
import type { Point } from '../../shared/src/map.js'
import { canStep, findPath, findPathToAny, neighbors } from '../../shared/src/path.js'
import type { Walkable } from '../../shared/src/path.js'
import type { ClientMessage, DropView, GameEvent, MonsterView, PlayerView, ServerMessage } from '../../shared/src/protocol.js'
import { arrive, position, stepTo } from './motion.js'
import type { Motion } from './motion.js'
import type { Progress } from './progress.js'

type Intent = { type: 'move'; path: Point[] }
  | { type: 'attack' | 'pickup'; id: string; target?: Point; path: Point[] }

interface Player extends Progress, Motion {
  id: string
  name: string
  attackAt: number
  potionAt: number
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

  addPlayer(name: string, progress: Progress): string {
    const id = this.id('p')
    this.players.set(id, {
      ...progress, inventory: { ...progress.inventory }, id, name, direction: 0, attackAt: 0, potionAt: 0,
    })
    return id
  }

  progress(id: string): Progress | undefined {
    const player = this.players.get(id)
    if (!player) return
    const { level, xp, gold, inventory, weapon, tile, hp } = player
    return { level, xp, gold, inventory: { ...inventory }, weapon, tile, hp }
  }

  removePlayer(id: string) {
    this.players.delete(id)
  }

  input(id: string, message: GameplayMessage) {
    const player = this.players.get(id)
    if (!player) return
    switch (message.type) {
      case 'move': {
        const target = { x: message.x, y: message.y }
        if (!isWalkable(target)) return
        const path = findPath(player.step?.to ?? player.tile, target, isWalkable)
        if (path) player.intent = { type: 'move', path }
        break
      }
      case 'attack': {
        const monster = this.monsters.get(message.id)
        if (monster?.hp && !isSafe(monster.tile)) player.intent = { type: 'attack', id: monster.id, path: [] }
        break
      }
      case 'pickup':
        if (this.drops.has(message.id)) player.intent = { type: 'pickup', id: message.id, path: [] }
        break
      case 'equip':
        if (message.item !== 'emberTonic' && player.inventory[message.item]) {
          player.weapon = player.weapon === message.item ? null : message.item
        }
        break
      case 'use':
        if (message.item === 'emberTonic') this.drink(player)
        break
    }
  }

  private drink(player: Player) {
    if (!player.inventory.emberTonic || this.now < player.potionAt || player.hp === maxHp(player.level)) return
    const amount = Math.min(ITEMS.emberTonic.heal, maxHp(player.level) - player.hp)
    player.hp += amount
    if (--player.inventory.emberTonic === 0) delete player.inventory.emberTonic
    player.potionAt = this.now + POTION_COOLDOWN_MS
    this.events.push({ kind: 'heal', target: player.id, at: player.tile, amount })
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
      players: [...this.players.values()].map((player): PlayerView => ({
        ...position(player, now), id: player.id, name: player.name, level: player.level, direction: player.direction,
        hp: player.hp, maxHp: maxHp(player.level),
      })),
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
    return { type: 'state', tick: this.tickNumber, ...this.publicView, events: this.events,
      self: {
        xp: player.xp, nextXp: xpNeeded(player.level), gold: player.gold, inventory: { ...player.inventory },
        weapon: player.weapon, attack: attackPower(player.level, player.weapon), safe: isSafe(player.tile),
      },
    }
  }

  clearEvents() {
    this.events = []
  }

  private updatePlayer(player: Player) {
    const since = player.arrivedAt ?? this.now
    const intent = player.intent
    if (!intent || player.step) return
    if (intent.type === 'move') {
      const to = intent.path.shift()
      if (to) stepTo(player, to, since, PLAYER_STEP_MS)
      else player.intent = undefined
      return
    }

    const monster = intent.type === 'attack' ? this.monsters.get(intent.id) : undefined
    const drop = intent.type === 'pickup' ? this.drops.get(intent.id) : undefined
    const target = monster?.hp ? monster.tile : drop?.view
    if (!target || (monster && isSafe(target))) {
      player.intent = undefined
      return
    }

    const walkable = monster ? isMonsterWalkable : isWalkable
    if ((!monster || !isSafe(player.tile)) && nextTo(player.tile, target, walkable)) {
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
    if (to) stepTo(player, to, since, PLAYER_STEP_MS)
    else player.intent = undefined
  }

  private hitMonster(player: Player, monster: Monster) {
    if (this.now < player.attackAt) return
    player.direction = facing(player.tile, monster.tile)
    player.attackAt = this.now + PLAYER_ATTACK_MS
    const damage = rollDamage(attackPower(player.level, player.weapon), this.random)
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
    for (const loot of rollLoot(monster.kind, this.random)) {
      const id = this.id('d')
      this.drops.set(id, { view: { ...monster.tile, ...loot, id }, expiresAt: this.now + DROP_LIFETIME_MS })
    }
    player.intent = undefined
  }

  private pickup(player: Player, { view }: Drop) {
    if (!this.drops.delete(view.id)) return
    if (view.kind === 'gold') player.gold += view.amount
    else player.inventory[view.item] = (player.inventory[view.item] ?? 0) + view.amount
    player.intent = undefined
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
    const damage = rollDamage(spec.attack, this.random)
    this.events.push({ kind: 'hit', attacker: monster.id, target: player.id, at: player.tile, damage })
    player.hp -= damage
    if (player.hp <= 0) {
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
