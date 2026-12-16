import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { FLOORS } from '../shared/src/floors.js'
import { BOSS_GEAR, isTrophy, TROPHIES } from '../shared/src/boss-gear.js'
import { gainXp, isDungeonBoss, ITEMS, LEVEL_CAP, MAP_COMBAT, monsterStats, rollLoot, xpNeeded } from '../shared/src/content.js'
import { enhancementType, gearPower, equipDestination } from '../shared/src/gear.js'
import { deriveStats, pointsLeft } from '../shared/src/stats.js'
import { floorEntrance, floorPoint, isWalkable, MAPS, SPAWN } from '../shared/src/map.js'
import { findPath } from '../shared/src/path.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { addToBag } from '../server/src/bag.js'
import { World } from '../server/src/world.js'
import { autoWalkable } from '../server/src/auto.js'

describe('층별 사냥과 이동', () => {
  it('층 배율·보상과 양방향 계단, 입구에서 보스 방까지의 경로를 확인한다', () => {
    expect(FLOORS.map(f => f.stats)).toEqual([2.5,5,6,7,8,9,10,11,12,13])
    expect(FLOORS.map(f => f.rewards)).toEqual([2,4,5,6,7,8,10,12,14,16])
    for (const [index, f] of FLOORS.entries()) {
      const { exits } = MAPS[f.map]
      const combat = MAP_COMBAT[f.map]
      const bosses = combat.spawns.filter(s => isDungeonBoss(s.kind))
      expect(bosses.map(s => s.kind)).toEqual([f.boss])
      const walk = (p: typeof SPAWN) => isWalkable(p, f.map)
      const entry = floorEntrance(f)
      expect(findPath(entry, bosses[0].at, walk)).not.toBeNull()
      expect(exits.map(e => e.to)).toEqual([index ? FLOORS[index-1].map : 'field', ...FLOORS.slice(index+1,index+2).map(n => n.map)])
      for (const exit of exits) {
        expect(findPath(entry, exit.at, walk)).not.toBeNull()
        expect(autoWalkable(f.map, exit.at, 8)(exit.at)).toBe(false)
        const back = MAPS[exit.to].exits.find(e => e.to === f.map)!
        expect(Math.abs(back.at.x - exit.arrival.x) + Math.abs(back.at.y - exit.arrival.y)).toBe(1)
      }
      const normal = combat.spawns[0].kind
      const base = monsterStats(normal, 'field')
      const spec = monsterStats(normal, f.map)
      for (const stat of ['hp','attack','defense'] as const) expect(spec[stat]).toBe(Math.round(base[stat] * f.stats))
      for (const stat of ['xp','gold'] as const) expect(spec[stat]).toBe(base[stat] * f.rewards)
      expect(monsterStats(f.boss, f.map).hp).toBe(f.hp)
      if (index) expect(monsterStats(f.boss, f.map).respawnMs).toBeGreaterThan(monsterStats(FLOORS[index-1].boss, FLOORS[index-1].map).respawnMs)
    }
  })

  it('상점은 첫 이동석만 판매하고, 각 층 퀵바 시전은 성공해야 한 개를 차감한다', () => {
    expect(FLOORS.filter(f => ITEMS[f.stone].buy !== null).map(f => f.depth)).toEqual([1])
    for (const f of FLOORS) {
      const world = new World(() => .5)
      const id = world.addPlayer('이동객', { ...freshProgress(), inventory: { [f.stone]: 2 } })
      world.input(id, { type: 'quickBind', slot: 1, item: f.stone })
      world.input(id, { type: 'quickUse', slot: 1 })
      world.tick(799)
      expect(world.progress(id)!.map).toBe('field')
      expect(world.state(id)!.players[0].casting).toBe(true)
      world.input(id, { type: 'move', ...SPAWN })
      world.tick(800)
      expect(world.progress(id)!.inventory[f.stone]).toBe(2)
      world.input(id, { type: 'quickUse', slot: 1 })
      world.tick(1600)
      expect(world.progress(id)).toMatchObject({ map: f.map, tile: floorEntrance(f), inventory: { [f.stone]: 1 } })
      world.tick(2600)
      expect(world.input(id, { type: 'use', item: f.stone })).toMatchObject({ text: '이미 그 층에 있습니다.' })
      world.tick(3500)
      expect(world.progress(id)!.inventory[f.stone]).toBe(1)
    }
    const world = new World(() => .5)
    const id = world.addPlayer('사망객', { ...freshProgress(), hp: 0, inventory: { waystone1: 1 } })
    world.input(id, { type: 'use', item: 'waystone1' })
    world.tick(800)
    expect(world.progress(id)).toMatchObject({ map: 'field', inventory: { waystone1: 1 } })
    const dying = world.addPlayer('피격객', { ...freshProgress(), map: 'vault', tile: { x: 34, y: 33 }, hp: 1, inventory: { waystone1: 1 } })
    world.input(dying, { type: 'use', item: 'waystone1' })
    world.tick(900)
    world.tick(1900)
    expect(world.progress(dying)).toMatchObject({ map: 'field', tile: SPAWN, inventory: { waystone1: 1 } })
  })

  it('일반 몹과 보스의 이동석 범위·빈도, 전용품 3종의 단일 추첨과 강화 부위를 검증한다', () => {
    const trials = 20000
    let seed = 19345
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2**32)
    expect(new Set(Object.values(TROPHIES).flat()).size).toBe(30)
    for (const [index, f] of FLOORS.entries()) {
      const next = FLOORS[index+1]
      for (const kind of [f.boss, MAP_COMBAT[f.map].spawns[0].kind]) {
        const counts: Record<string, number> = {}
        let multiple = false
        for (let trial = 0; trial < trials; trial++) {
          const loot = rollLoot(kind, random, f.map).flatMap(l => l.kind === 'item' ? [l.item] : [])
          if (loot.filter(isTrophy).length > 1) multiple = true
          for (const item of loot) counts[item] = (counts[item] ?? 0) + 1
        }
        const boss = kind === f.boss
        expect(multiple).toBe(false)
        expect(Object.keys(counts).filter(k => k.startsWith('waystone')).sort()).toEqual([f.stone, ...(next ? [next.stone] : [])].sort())
        expect(counts[f.stone]/trials).toBeCloseTo(boss ? next ? .15 : .85 : .018, boss ? 1 : 2)
        if (next) expect(counts[next.stone]/trials).toBeCloseTo(boss ? .85 : .009, boss ? 1 : 2)
        expect(Object.keys(counts).filter(isTrophy).sort()).toEqual(boss ? [...TROPHIES[f.boss]].sort() : [])
        if (boss) for (const item of TROPHIES[f.boss]) {
          expect(counts[item]/trials).toBeCloseTo(.08, 1)
          expect(BOSS_GEAR[item].buy).toBeNull()
          const type = enhancementType(item)
          expect(gearPower({ item, id: 1, level: 1 }) - BOSS_GEAR[item].power).toBe(type === 'weapon' ? 2 : type === 'armor' ? 1 : 0)
        }
      }
    }
  })
})

it('보스 장비의 방어·회복·마력 보너스는 서버 착용 때 적용되고 해제하면 돌아온다', () => {
  const data = freshProgress('weaver')
  const world = new World()
  for (const item of ['riftMail','riftBelt','prismRod'] as const) {
    addToBag(data, item)
    const gear = data.gear.at(-1)!
    data.equipped[equipDestination(data.equipped, item)] = gear.id
  }
  const id = world.addPlayer('전리품객', data)
  world.tick(100)
  const base = deriveStats(freshProgress('weaver'))
  const worn = world.state(id)!
  expect(worn.self.defense).toBe(base.defense + 26)
  expect(worn.self.stats.magic).toBe(base.stats.magic + 15)
  expect(worn.self.hpRegen).toBeGreaterThan(base.hpRegen)
  expect(worn.players[0].trophySlots).toEqual({ armor: true, weapon: true, helm: false })
  for (const { id: gearId } of data.gear) world.input(id, { type: 'equip', gearId })
  world.tick(200)
  expect(world.state(id)!.self).toMatchObject(base)
})

it('예고 원에서 걸어나온 플레이어는 내려치기 피해를 피한다', () => {
  const f = FLOORS[0]
  const world = new World(() => .5)
  const data = freshProgress()
  const id = world.addPlayer('회피객', { ...data, map: f.map, level: 59, hp: 500, tile: { x: 34, y: 33 },
    gear: [{ item: 'basaltMantle', level: 150, id: 1 }], equipped: { ...data.equipped, armor: 1 } })
  let moved = false, landed = false
  for (let now = 100; now <= 8000 && !landed; now += 100) {
    world.clearEvents()
    world.tick(now)
    const state = world.state(id)!
    const boss = state.monsters.find(m => m.kind === f.boss)!
    if (boss.warning && !moved) {
      world.input(id, { type: 'move', x: 30, y: 33 })
      moved = true
    }
    if (state.events.some(e => e.kind === 'bossCast')) {
      expect(state.events.some(e => e.kind === 'hit' && e.attacker === boss.id && e.target === id)).toBe(false)
      landed = true
    }
  }
  expect(moved && landed).toBe(true)
})

it('최고 레벨까지 성장하고 총 33점에서 멈추며 9판 저장과 모르는 맵을 읽는다', async () => {
  const original = freshProgress('weaver')
  for (let level = 1; level < LEVEL_CAP; level++) {
    expect(gainXp(level, xpNeeded(level)-1, 1)).toEqual({ level: level+1, xp: 0 })
    expect(deriveStats({ ...original, level: level+1 }).maxHp).toBeGreaterThan(deriveStats({ ...original, level }).maxHp)
  }
  expect(gainXp(59, 100, xpNeeded(59))).toEqual({ level: 60, xp: 0 })
  expect(gainXp(60, 0, 12345)).toEqual({ level: 60, xp: 0 })
  expect(pointsLeft(60, original.allocated)).toBe(33)
  const world = new World()
  const id = world.addPlayer('최고렙', { ...original, level: LEVEL_CAP })
  for (let i = 1; i < LEVEL_CAP; i++) world.input(id, { type: 'allocate', stat: 'magic' })
  expect(world.state(id)!.self.points).toBe(0)
  expect(world.input(id, { type: 'allocate', stat: 'magic' })).toMatchObject({ type: 'notice' })
  await mkdir('.scratch', { recursive: true })
  const dir = await mkdtemp(resolve('.scratch/ed10-save-'))
  try {
    const store = new ProgressStore(dir)
    const owner = { name: '저장객', owner: '저장객', slot: 0 }
    const old = { ...original, level: 37, xp: 218, map: 'vault' as const, tile: { x: 7, y: 6 } }
    store.write(owner, old)
    expect(store.read(owner.name)).toEqual(old)
    store.write(owner, { ...old, map: 'hollow', tile: { x: 31, y: 31 } })
    expect(store.read(owner.name)).toMatchObject({ map: 'hollow', tile: { x: 31, y: 31 } })
    store.write(owner, { ...old, map: 'unmapped' as typeof old.map, tile: { x: 40, y: 32 } })
    expect(store.read(owner.name)).toMatchObject({ map: 'field', tile: SPAWN })
    store.write(owner, { ...old, level: 65, allocated: { ...old.allocated, strength: 64 } })
    expect(store.read(owner.name)).toMatchObject({ level: 60, xp: 0, allocated: original.allocated })
  } finally { await rm(dir, { recursive: true, force: true }) }
})

describe('서버 보스 패턴', () => {
  for (const f of FLOORS.filter(f => [1,2,4,5,6].includes(f.depth))) {
    it(`${f.name}의 예고, 발동 및 맵 격리`, () => {
      const world = new World(() => .5)
      const kit = freshProgress()
      const target = world.addPlayer('표적', { ...kit, map: f.map, level: 59, hp: 500, tile: floorPoint(f, 34,33),
        gear: [{ item: 'basaltMantle', level: 500, id: 1 }, { item: 'basaltBrand', level: 50, id: 2 }],
        equipped: { ...kit.equipped, armor: 1, weapon: 2 } })
      const witness = world.addPlayer('목격자', { ...kit, map: f.map, tile: MAPS[f.map].exits[0].at })
      const outside = world.addPlayer('지상객', kit)
      world.tick(100)
      const boss = world.state(target)!.monsters.find(m => m.kind === f.boss)!
      if (f.pattern === 'rage') world.input(target, { type: 'attack', id: boss.id })
      let began = 0, casts = 0
      const hits: number[] = [], enragedHits: number[] = []
      for (let now = 200; now <= 85000; now += 100) {
        world.clearEvents()
        world.tick(now)
        const state = world.state(target)!
        const mob = state.monsters.find(m => m.id === boss.id)
        if (!mob) break
        if (mob.warning && !began) {
          began = now
          expect(world.state(witness)!.monsters.find(m => m.id === boss.id)?.warning).toEqual(mob.warning)
          expect(world.state(outside)!.monsters.some(m => m.warning)).toBe(false)
          if (f.pattern === 'rage') {
            expect(mob.hp / mob.maxHp).toBeLessThanOrEqual(.3)
            world.input(target, { type: 'move', ...world.progress(target)!.tile })
          }
        }
        if (f.pattern === 'rage' && state.events.some(e => e.kind === 'hit' && e.attacker === boss.id)) (mob.enraged ? enragedHits : hits).push(now)
        const cast = state.events.find(e => e.kind === 'bossCast' && e.target === boss.id)
        if (cast?.kind !== 'bossCast') continue
        casts++
        expect(began).toBeGreaterThan(0)
        expect(now - began).toBeGreaterThanOrEqual(1200)
        expect(cast.pattern).toBe(f.pattern)
        expect(world.state(witness)!.events).toContainEqual(cast)
        expect(world.state(outside)!.events).not.toContainEqual(cast)
        if (f.pattern === 'blink') { expect(mob).toMatchObject(cast.at); expect(cast.at).not.toEqual(cast.from) }
        if (f.pattern === 'slam' || f.pattern === 'volley') {
          expect(state.events).toContainEqual(expect.objectContaining({ kind: 'hit', attacker: boss.id, target, damage: 1 }))
        }
        if (f.pattern === 'summon') expect(state.monsters.length).toBe(MAP_COMBAT[f.map].spawns.length + 2)
        if (f.pattern !== 'summon' && f.pattern !== 'rage') break
      }
      expect(casts).toBeGreaterThanOrEqual(f.pattern === 'summon' ? 2 : 1)
      if (f.pattern === 'rage') {
        expect(casts).toBe(1)
        expect(enragedHits[2]-enragedHits[1]).toBeLessThan(hits[2]-hits[1])
      }
    })
  }
})
