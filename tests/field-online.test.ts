import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { MAP_COMBAT } from '../shared/src/content.js'
import type { Binding, MonsterKind } from '../shared/src/content.js'
import { RULES } from '../shared/src/generated/tables.js'
import { TICK_MS } from '../shared/src/content.js'
import { emptyEquipment, equipDestination } from '../shared/src/gear.js'
import type { GearId } from '../shared/src/gear.js'
import { areaName, distance, isMonsterWalkable, isWalkable, samePoint } from '../shared/src/map.js'
import type { Point } from '../shared/src/map.js'
import { neighbors } from '../shared/src/path.js'
import type { ClientMessage, ServerMessage, State } from '../shared/src/protocol.js'
import { SKILLS, SKILL_IDS } from '../shared/src/skills.js'
import { deriveStats, pointBudget } from '../shared/src/stats.js'
import { ZONES } from '../shared/src/zones.js'
import type { FieldZoneId as ZoneId } from '../shared/src/zones.js'
import { ProgressStore, freshProgress } from '../server/src/progress.js'
import type { Progress } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import type { RunningServer } from '../server/src/server.js'
import { World } from '../server/src/world.js'

async function eventually<T>(check: () => T | undefined | false, label: string, timeoutMs = 15000): Promise<T> {
  const until = performance.now() + timeoutMs
  do {
    const value = check()
    if (value) return value
    await new Promise(ready => setTimeout(ready, 30))
  } while (performance.now() < until)
  throw new Error(`시간 초과: ${label}`)
}

class Bot {
  readonly socket: WebSocket
  readonly messages: ServerMessage[] = []
  readonly snapshots: State[] = []
  id = ''
  state?: State
  private cursor = 0

  constructor(port: number) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
    this.socket.on('message', raw => {
      const msg = JSON.parse(String(raw)) as ServerMessage
      if (msg.type === 'welcome') this.id = msg.id
      if (msg.type === 'state') {
        this.state = msg
        this.snapshots.push(msg)
      } else {
        this.messages.push(msg)
      }
    })
  }

  send(message: ClientMessage) {
    this.socket.send(JSON.stringify(message))
  }

  private async request(message: ClientMessage) {
    const offset = this.messages.length
    this.send(message)
    return eventually(() => this.messages.slice(offset).find(m => ['roster', 'error', 'signedOut', 'welcome'].includes(m.type)), message.type)
  }

  async join(name: string, job: 'keeper' | 'weaver' = 'keeper') {
    await once(this.socket, 'open')
    const id = name.toLowerCase()
    const password = 'field-test-pass-14'
    let roster = await this.request({ type: 'register', id, password })
    if (roster.type === 'error') roster = await this.request({ type: 'login', id, password })
    if (roster.type !== 'roster') throw new Error(`봇 로그인 실패: ${JSON.stringify(roster)}`)
    if (!roster.characters.some(c => c.name === name)) {
      const allocation = job === 'keeper'
        ? { strength: 6, agility: 2, vitality: 4, magic: 0, mana: 0 }
        : { strength: 0, agility: 2, vitality: 2, magic: 6, mana: 2 }
      const created = await this.request({ type: 'createCharacter', name, job, allocation, slot: 0 })
      if (created.type !== 'roster') throw new Error(`봇 캐릭터 생성 실패: ${JSON.stringify(created)}`)
    }
    this.send({ type: 'enter', name })
    await eventually(() => this.id && this.state && this.state.players.some(p => p.id === this.id), name + ' 입장')
    return this
  }

  async until(predicate: (state: State) => unknown, label: string, timeoutMs = 15000): Promise<State> {
    return eventually(() => {
      while (this.cursor < this.snapshots.length) {
        const snap = this.snapshots[this.cursor++]
        if (predicate(snap)) return snap
      }
      return undefined
    }, label, timeoutMs)
  }

  async close() {
    if (this.socket.readyState === WebSocket.CLOSED) return
    const closed = once(this.socket, 'close')
    this.socket.close()
    await closed
  }
}

function lcg(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function gearedProgress(job: 'keeper' | 'weaver', level: number, tile: Point, pieces: { item: GearId; level: number }[]): Progress {
  const p = freshProgress(job)
  p.level = level
  p.tile = tile
  p.skills = SKILL_IDS.filter(id => SKILLS[id].job === job && SKILLS[id].level <= level)
  p.gear = []
  p.equipped = emptyEquipment()
  p.nextGearId = 1
  for (const piece of pieces) {
    const id = p.nextGearId++
    p.gear.push({ id, item: piece.item, level: piece.level })
    p.equipped[equipDestination(p.equipped, piece.item)] = id
  }
  const order = job === 'keeper'
    ? (['strength', 'vitality', 'strength', 'agility'] as const)
    : (['magic', 'mana', 'magic', 'agility'] as const)
  for (let i = 0; i < pointBudget(level); i++) p.allocated[order[i % order.length]]++
  const stats = deriveStats(p)
  p.hp = stats.maxHp
  p.mp = stats.maxMp
  return p
}

describe('14판 통합(봇) — 4구역 사냥 · 보스 4종 대응 vs 무시 · 부활의 돌 · 재접속', () => {
  let dataDir = ''
  let server: RunningServer | undefined
  const openBots: Bot[] = []

  beforeEach(async () => {
    await mkdir('.scratch', { recursive: true })
    dataDir = await mkdtemp(resolve('.scratch/field-online-'))
    server = await startServer({ port: 0, dataDir, random: lcg(202614), lootRandom: () => .1 })
  })

  afterEach(async () => {
    while (openBots.length) await openBots.pop()!.close()
    await server?.close()
    if (dataDir) await rm(dataDir, { force: true, recursive: true })
  })

  async function seed(name: string, progress: Progress) {
    const bot = await new Bot(server!.port).join(name, progress.job)
    await bot.close()
    new ProgressStore(dataDir).write({ name, owner: name.toLowerCase(), slot: 0 }, progress)
  }

  it('봇 4명이 지상 4구역에서 각 구역 몹을 실제로 사냥하고 경험치와 드랍을 얻는다', async () => {
    const targets: { name: string; zone: ZoneId; kind: MonsterKind; level: number }[] = [
      { name: '경작봇', zone: 'farmland', kind: 'scarecrow', level: 8 },
      { name: '숲봇', zone: 'forest', kind: 'forest_wolf', level: 15 },
      { name: '사령봇', zone: 'deadlands', kind: 'zombie', level: 22 },
      { name: '주둔봇', zone: 'outpost', kind: 'spear_trooper', level: 28 },
    ]
    for (const t of targets) {
      const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === t.kind)!.at
      const start = neighbors(spawn, p => isMonsterWalkable(p, 'field'))[0]
      const p = gearedProgress('keeper', t.level, start, [
        { item: 'sootSaber', level: 6 },
        { item: 'shaleCoat', level: 4 },
        { item: 'ironShield', level: 3 },
      ])
      p.inventory = { fineTonic: 30, royalTonic: 10 }
      await seed(t.name, p)
    }

    // Hunt all 4 zones concurrently over real WebSocket connections
    await Promise.all(targets.map(async t => {
      const bot = await new Bot(server!.port).join(t.name)
      openBots.push(bot)
      const me = bot.state!.players.find(p => p.id === bot.id)!
      expect(areaName('field', me)).toBe(ZONES.find(z => z.id === t.zone)!.name)
      const mob = bot.state!.monsters.find(m => m.kind === t.kind && distance(m, me) <= 3)!
      const startXp = bot.state!.self.xp
      bot.send({ type: 'attack', id: mob.id })
      const killed = await bot.until(
        s => s.events.some(e => e.kind === 'death' && e.target === mob.id),
        `${t.zone} ${t.kind} 처치`,
        20000,
      )
      expect(killed.self.xp).toBeGreaterThan(startXp)
      expect(killed.drops.some(d => d.kind === 'gold')).toBe(true)
    }))
  }, 30000)

  it('실시간 WebSocket에서 부활의 돌로 자동사냥 중 생존하고 주먹밥·수액·희귀 장비가 재접속 후 유지된다', async () => {
    const knightSpawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'cinderKnight')!.at
    const fightSpot = { x: knightSpawn.x + 1, y: knightSpawn.y + 1 }
    const p = gearedProgress('keeper', 14, fightSpot, [
      { item: 'bronzeSplinter', level: 0 },
      { item: 'pineVest', level: 0 },
    ])
    p.gear.push(
      { id: 10, item: 'farmland_belt', level: 0 },
      { id: 11, item: 'forest_greaves', level: 0 },
      { id: 12, item: 'deadlands_ring', level: 0 },
      { id: 13, item: 'reflect_shield', level: 0 },
    )
    p.nextGearId = 14
    p.xp = 300
    p.inventory = { rice_ball: 2, tree_sap: 2, revive_stone: 2 }
    p.autoSettings = { ...p.autoSettings, boss: true, radius: 6, healHp: 1, returnHp: 1 }
    await seed('재방문기사', p)

    const bot = await new Bot(server!.port).join('재방문기사')
    openBots.push(bot)
    const baseMaxHp = bot.state!.self.maxHp

    // Equip all 4 field boss rare gears, eat rice_ball, and turn on auto-hunt right away
    for (const gearId of [10, 11, 12, 13]) bot.send({ type: 'equip', gearId })
    bot.send({ type: 'use', item: 'rice_ball' })
    bot.send({ type: 'autoToggle' })
    const geared = await bot.until(
      s => s.self.equipped.belt === 10 && s.self.equipped.shield === 13 && !!s.self.buffs.food_hp && !!s.self.auto.action,
      '희귀 장비 착용 및 주먹밥 버프',
    )
    expect(geared.self.maxHp).toBeGreaterThanOrEqual(baseMaxHp + 12 + RULES.food_hp_bonus)
    expect(geared.self.reflect).toBeCloseTo(0.35)
    expect(geared.self.mr).toBeCloseTo(0.22)
    expect(geared.self.bagCapacity).toBe(46)

    // cinderKnight deals lethal damage during auto-hunt -> revive_stone revives in place at 50% HP
    const revived = await bot.until(
      s => s.events.some(e => e.kind === 'revive' && e.target === bot.id),
      '자동사냥 중 부활의 돌 발동',
      15000,
    )
    expect(revived.self.inventory.revive_stone).toBe(1)
    expect(revived.self.xp).toBe(300)
    expect(revived.self.buffs.revive_cd).toBeGreaterThan(0)
    expect(distance(revived.players.find(pl => pl.id === bot.id)!, knightSpawn)).toBeLessThanOrEqual(4)

    // Drink tree_sap (+220 HP) and move away from boss to save safely
    bot.send({ type: 'move', x: 89, y: 84 })
    bot.send({ type: 'use', item: 'tree_sap' })
    const healed = await bot.until(s => s.self.inventory.tree_sap === 1, '정령의 수액 회복')
    const savedPos = { x: Math.round(healed.players.find(pl => pl.id === bot.id)!.x), y: Math.round(healed.players.find(pl => pl.id === bot.id)!.y) }
    await bot.close()

    // Reconnect and verify everything persisted
    const back = await new Bot(server!.port).join('재방문기사')
    openBots.push(back)
    const s = back.state!
    expect(s.self.equipped.belt).toBe(10)
    expect(s.self.equipped.greaves).toBe(11)
    expect(s.self.equipped.ringLeft).toBe(12)
    expect(s.self.equipped.shield).toBe(13)
    expect(s.self.buffs.food_hp).toBeGreaterThan(0)
    expect(s.self.maxHp).toBe(geared.self.maxHp)
    expect(s.self.inventory.rice_ball).toBe(1)
    expect(s.self.inventory.tree_sap).toBe(1)
    expect(s.self.inventory.revive_stone).toBe(1)
    expect(distance(s.players.find(pl => pl.id === back.id)!, savedPos)).toBeLessThanOrEqual(2)
  }, 25000)

  it('실시간 WebSocket에서 경작 기계 예고를 옆 한 걸음으로 회피 vs 피격을 확인하고 4종 보스 대응·무시 격차를 검증한다', async () => {
    // 1) Live WebSocket telegraph dodge vs hit on tiller_machine
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'tiller_machine')!.at
    await seed('회피봇', gearedProgress('keeper', 16, { x: spawn.x - 1, y: spawn.y }, [
      { item: 'sootSaber', level: 4 }, { item: 'ashMail', level: 3 },
    ]))
    const dodgeBot = await new Bot(server!.port).join('회피봇')
    openBots.push(dodgeBot)
    const warn = await dodgeBot.until(
      s => s.monsters.some(m => m.kind === 'tiller_machine' && m.warning?.pattern === 'plow_slam'),
      '경작 기계 예고',
      10000,
    )
    const warnTiles = warn.monsters.find(m => m.kind === 'tiller_machine')!.warning!.tiles!
    expect(warnTiles).toHaveLength(2)
    // Sidestep 1 tile north out of the 2-tile front warning
    dodgeBot.send({ type: 'move', x: spawn.x - 1, y: spawn.y - 1 })
    const cast = await dodgeBot.until(
      s => s.events.some(e => e.kind === 'bossCast' && e.pattern === 'plow_slam'),
      '경작 기계 내려찍기 시전',
      8000,
    )
    const dodgeHit = cast.events.find(e => e.kind === 'hit' && e.target === dodgeBot.id)
    expect(dodgeHit).toBeUndefined()
    await dodgeBot.close()

    // 2) Deterministic multi-seed 4-boss Dodge Bot vs Ignore Bot check on World
    const seeds = [17, 37, 71, 97, 131]
    function findSafe(from: Point, danger: (p: Point) => boolean, preferNear: Point, radius = 3): Point | null {
      let best: Point | null = null
      let bestScore = Infinity
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx === 0 && dy === 0) continue
          const c = { x: from.x + dx, y: from.y + dy }
          if (!isWalkable(c, 'field') || danger(c)) continue
          const score = distance(from, c) * 10 + Math.abs(distance(c, preferNear) - 1) * 2
          if (score < bestScore) { bestScore = score; best = c }
        }
      }
      return best
    }

    function runBoss(zoneId: ZoneId, dodge: boolean, seedVal: number) {
      const zone = ZONES.find(z => z.id === zoneId)!
      const bossKind = zone.boss as MonsterKind
      const bossSpawn = MAP_COMBAT.field.spawns.find(s => s.kind === bossKind)!.at
      const start = ([[-3, 0], [0, -3], [3, 0], [0, 3]] as const)
        .map(([dx, dy]) => ({ x: bossSpawn.x + dx, y: bossSpawn.y + dy }))
        .find(p => isWalkable(p, 'field')) ?? bossSpawn
      const world = new World(lcg(seedVal))
      const pieces: { item: GearId; level: number }[] = zone.maxLevel <= 10
        ? [
          { item: 'duskBrand', level: 4 }, { item: 'ashMail', level: 3 },
          { item: 'leatherHelm', level: 1 }, { item: 'leatherGloves', level: 1 },
          { item: 'leatherGreaves', level: 1 }, { item: 'leatherBoots', level: 1 },
          { item: 'hideBelt', level: 0 }, { item: 'lifeNecklace', level: 0 },
          { item: 'redEarring', level: 0 }, { item: 'strengthRing', level: 0 }, { item: 'guardRing', level: 0 },
        ]
        : zone.maxLevel <= 15
          ? [
            { item: 'sootSaber', level: 5 }, { item: 'ashMail', level: 3 }, { item: 'squareShield', level: 1 },
            { item: 'leatherHelm', level: 1 }, { item: 'leatherGloves', level: 1 },
            { item: 'leatherGreaves', level: 1 }, { item: 'leatherBoots', level: 1 },
            { item: 'hideBelt', level: 0 }, { item: 'lifeNecklace', level: 0 },
            { item: 'redEarring', level: 0 }, { item: 'strengthRing', level: 0 }, { item: 'guardRing', level: 0 },
          ]
          : zone.maxLevel <= 20
            ? [
              { item: 'sootSaber', level: 6 }, { item: 'shaleCoat', level: 4 }, { item: 'ironShield', level: 3 },
              { item: 'chainHelm', level: 2 }, { item: 'chainGloves', level: 2 },
              { item: 'chainGreaves', level: 2 }, { item: 'chainBoots', level: 2 },
              { item: 'vitalBelt', level: 0 }, { item: 'lifeNecklace', level: 0 },
              { item: 'redEarring', level: 0 }, { item: 'agilityRing', level: 0 }, { item: 'guardRing', level: 0 },
            ]
            : [
              { item: 'sootSaber', level: 6 }, { item: 'shaleCoat', level: 4 }, { item: 'ironShield', level: 4 },
              { item: 'chainHelm', level: 4 }, { item: 'chainGloves', level: 4 },
              { item: 'chainGreaves', level: 4 }, { item: 'chainBoots', level: 4 },
              { item: 'vitalBelt', level: 0 }, { item: 'lifeNecklace', level: 0 },
              { item: 'redEarring', level: 0 }, { item: 'agilityRing', level: 0 }, { item: 'guardRing', level: 0 },
            ]
      const data = gearedProgress('keeper', zone.maxLevel, start, pieces)
      data.inventory = zone.maxLevel <= 15
        ? { fineTonic: 20, dewInk: 60, pinewind: 2, flintPulse: 2 }
        : { fineTonic: 20, royalTonic: 30, dewInk: 80, pinewind: 2, flintPulse: 2 }
      const slotOf = new Map<Binding, number>()
      data.quickbar = [null, null, null, null, null, null]
      const skills = ['splitCoal', 'kilnRing', 'rattle', 'kilnHide', 'bankCoals', 'fault'] as const
      let idx = 0
      for (const sk of skills) {
        if (data.skills.includes(sk) && idx < 6) { data.quickbar[idx] = sk; slotOf.set(sk, idx++) }
      }
      const id = world.addPlayer('보스봇', data)
      let currentTarget: string | null = null
      let dodgeGoal: Point | null = null
      for (let t = TICK_MS; t <= 160_000; t += TICK_MS) {
        world.tick(t)
        const s = world.state(id)!
        const me = s.players[0]
        const boss = s.monsters.find(m => m.kind === bossKind)
        const root = s.monsters.find(m => m.kind === 'treant_root')
        const died = s.events.some(e => e.kind === 'respawn' && e.target === id)
        world.clearEvents()
        if (died) return false
        if (!boss) return true
        if ((s.self.stunnedMs ?? 0) > 0) continue
        if (!s.self.buffs.wind && (s.self.inventory.pinewind ?? 0) > 0) world.input(id, { type: 'use', item: 'pinewind' })
        if (!s.self.buffs.spark && (s.self.inventory.flintPulse ?? 0) > 0) world.input(id, { type: 'use', item: 'flintPulse' })
        const miss = me.maxHp - me.hp
        if ((s.self.inventory.royalTonic ?? 0) > 0 && !s.self.cooldowns.royalTonic && (miss >= 95 || me.hp / me.maxHp < 0.65)) {
          world.input(id, { type: 'use', item: 'royalTonic' })
        } else if ((s.self.inventory.fineTonic ?? 0) > 0 && !s.self.cooldowns.fineTonic && (miss >= 50 || me.hp / me.maxHp < 0.65)) {
          world.input(id, { type: 'use', item: 'fineTonic' })
        }
        if (s.self.mp / s.self.maxMp < 0.35 && (s.self.inventory.dewInk ?? 0) > 0 && !s.self.cooldowns.dewInk) {
          world.input(id, { type: 'use', item: 'dewInk' })
        }
        const myTile = { x: Math.round(me.x), y: Math.round(me.y) }
        const bossTile = { x: Math.round(boss.x), y: Math.round(boss.y) }
        let inDanger = false
        if (dodge && boss.warning) {
          if (boss.warning.tiles?.length) {
            const danger = new Set(boss.warning.tiles.map(p => `${p.x},${p.y}`))
            if (danger.has(`${myTile.x},${myTile.y}`)) {
              inDanger = true
              if (!dodgeGoal || danger.has(`${dodgeGoal.x},${dodgeGoal.y}`)) {
                const safe = findSafe(myTile, p => danger.has(`${p.x},${p.y}`), bossTile, 2)
                if (safe) { dodgeGoal = safe; currentTarget = null; world.input(id, { type: 'move', ...safe }) }
              }
            }
          } else if (boss.warning.pattern === 'necro_aoe' && distance(me, boss.warning.at) <= boss.warning.radius + 0.35) {
            inDanger = true
            if (!dodgeGoal || distance(dodgeGoal, boss.warning.at) <= boss.warning.radius + 0.3) {
              const safe = findSafe(myTile, p => distance(p, boss.warning.at) <= boss.warning.radius + 0.3, bossTile, 4)
              if (safe) { dodgeGoal = safe; currentTarget = null; world.input(id, { type: 'move', ...safe }) }
            }
          }
        }
        if (inDanger) continue
        if (dodgeGoal && samePoint(myTile, dodgeGoal)) dodgeGoal = null
        if (dodgeGoal) continue
        const target = dodge && root ? root : boss
        if (slotOf.has('kilnHide') && !s.self.wards.kilnHide && !s.self.cooldowns.kilnHide && s.self.mp >= SKILLS.kilnHide.mp) {
          world.input(id, { type: 'quickUse', slot: slotOf.get('kilnHide')! })
        }
        if (slotOf.has('bankCoals') && me.hp / me.maxHp < 0.65 && !s.self.cooldowns.bankCoals && s.self.mp >= SKILLS.bankCoals.mp) {
          world.input(id, { type: 'quickUse', slot: slotOf.get('bankCoals')! })
        }
        if (currentTarget !== target.id) {
          currentTarget = target.id
          world.input(id, { type: 'attack', id: target.id })
        }
        if (distance(me, target) <= 1.5) {
          for (const sk of ['fault', 'splitCoal', 'kilnRing'] as const) {
            if (slotOf.has(sk) && !s.self.cooldowns[sk] && s.self.mp >= SKILLS[sk].mp) {
              world.input(id, { type: 'quickUse', slot: slotOf.get(sk)!, id: target.id })
              break
            }
          }
        }
      }
      return false
    }

    for (const zone of ZONES) {
      const dodgeWins = seeds.filter(s => runBoss(zone.id, true, s)).length
      const ignoreWins = seeds.filter(s => runBoss(zone.id, false, s)).length
      expect(dodgeWins).toBeGreaterThanOrEqual(4) // >= 80% win rate when dodging/breaking root
      expect(ignoreWins).toBeLessThan(dodgeWins)  // markedly lower when ignoring patterns
    }
  }, 25000)
})
