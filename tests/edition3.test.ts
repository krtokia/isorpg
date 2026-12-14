import { isRareGear } from '../shared/src/boss-gear.js'
import { describe, expect, it } from 'vitest'
import { AUTO_LIMITS, DEFAULT_AUTO } from '../shared/src/auto.js'
import { BAG_SLOTS, MAP_COMBAT, MONSTERS, monsterStats, rollLoot } from '../shared/src/content.js'
import { maxHp } from '../shared/src/stats.js'
import type { ItemId } from '../shared/src/content.js'
import { distance, isMonsterWalkable, isWalkable, MAP_IDS, MAPS, SPAWN } from '../shared/src/map.js'
import type { MapId, Point } from '../shared/src/map.js'
import { findPath } from '../shared/src/path.js'
import { autoDrops, autoSupplies, autoTargets, autoWalkable } from '../server/src/auto.js'
import { addToBag, bagSlots } from '../server/src/bag.js'
import { parseMessage } from '../server/src/messages.js'
import { freshProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

describe('3판 드랍과 가방', () => {
  it('고정 시드로 몹 종류마다 1만 번 굴려 금화·아이템 기대량과 희귀도를 확인한다', () => {
    const cases = [
      ['mossling', 'field', 10, 1.15 / 3],
      ['thornback', 'field', 24, 1.35 / 3],
      ['cinderKnight', 'field', 360, 2.90 / 3 + .12],
      ['sootMoss', 'hollow', 20, .398],
      ['shaleTusk', 'hollow', 48, .495],
      ['flintMoss', 'vault', 40, .409],
      ['basaltTusk', 'vault', 96, .572],
      ['vaultKnight', 'vault', 400, 1.965],
    ] as const
    const rareCounts = []
    for (const [kind, map, coins, expected] of cases) {
      const random = seededRandom(54713)
      let itemCount = 0
      let goldCount = 0
      let rare = 0
      for (let roll = 0; roll < 10_000; roll++) {
        for (const entry of rollLoot(kind, random, map)) {
          if (entry.kind === 'gold') {
            expect(entry.amount).toBe(coins)
            goldCount++
          } else {
            // Track the original loot pool independently of floor stones and boss rare gear.
            if (!entry.item.startsWith('waystone') && !isRareGear(entry.item) && entry.item !== 'experiencePotion') itemCount++
            if (entry.item === 'moonGleam' || entry.item === 'bladeScript' || entry.item === 'coatScript') rare++
          }
        }
      }
      expect(goldCount).toBe(10_000)
      expect(Math.abs(itemCount / goldCount - expected)).toBeLessThan(kind === 'cinderKnight' ? .16 : .035)
      rareCounts.push(rare)
    }
    expect(rareCounts[1]).toBeLessThan(200)
    expect(rareCounts[1]).toBeLessThan(rareCounts[4])
    expect(rareCounts[4]).toBeLessThan(rareCounts[6])
    expect(rareCounts[2]).toBeLessThan(rareCounts[7])
  })

  it('소모품과 두 강화 주문서는 종류별 한 칸을 공유하고, 동종 장비는 개별 한 칸씩 쓴다', () => {
    const bag = { ...freshProgress(), inventory: {} }
    const items: ItemId[] = ['emberTonic', 'pinewind', 'moonGleam', 'homeSeal', 'bladeScript', 'coatScript']
    for (const item of items) {
      expect(addToBag(bag, item, 98)).toBe(true)
      expect(addToBag(bag, item)).toBe(true)
      expect(addToBag(bag, item)).toBe(false)
    }
    expect(bagSlots(bag)).toBe(items.length)
    expect(addToBag(bag, 'basaltBrand', 2)).toBe(true)
    expect(bagSlots(bag)).toBe(items.length + 2)
    expect(bag.gear.map(gear => gear.id)).toEqual([1, 2])
  })
})

function advance(world: World, from: number, to: number) {
  for (let now = from; now <= to; now += 100) world.tick(now)
}

describe('서버 자동사냥', () => {
  it('가까운 생존 몬스터, 보스 설정, 줍기 종류와 두 반경을 적용한다', () => {
    const center = { x: 6, y: 7 }
    const settings = { ...DEFAULT_AUTO, radius: 3, pickupRadius: 1 }
    const walking = autoWalkable('hollow', center, settings.radius)
    const monsters = [
      { kind: 'vaultKnight', tile: { x: 6, y: 8 }, hp: 5 },
      { kind: 'sootMoss', tile: { x: 9, y: 7 }, hp: 5 },
      { kind: 'shaleTusk', tile: { x: 7, y: 7 }, hp: 1 },
      { kind: 'sootMoss', tile: { x: 6, y: 11 }, hp: 1 },
      { kind: 'sootMoss', tile: { x: 6, y: 6 }, hp: 0 },
    ] as const
    expect(walking(MAPS.hollow.exits[0].at)).toBe(false)
    expect(autoTargets(monsters, center, settings, walking)).toEqual([monsters[2], monsters[1]])
    expect(autoTargets(monsters, center, { ...settings, boss: true }, walking)[0]).toBe(monsters[0])
    const drops = [
      { ...center, kind: 'item', item: 'homeSeal', id: 'd1', amount: 1, pileIndex: 0 },
      { x: 7, y: 7, kind: 'gold', id: 'd2', amount: 20, pileIndex: 0 },
      { x: 8, y: 7, kind: 'gold', id: 'd3', amount: 20, pileIndex: 0 },
    ] as const
    expect(autoDrops(drops, center, settings, walking)).toEqual([drops[1], drops[0]])
    expect(autoDrops(drops, center, { ...settings, pickup: 'gold' }, walking)).toEqual([drops[1]])
  })

  it('기본 임계값을 초과하면 회복을 기다리고 가방·회복 물약 부족은 정지 사유가 된다', () => {
    expect(autoSupplies(DEFAULT_AUTO, 50, 100, true, 1)).toEqual({ heal: false })
    expect(autoSupplies({ ...DEFAULT_AUTO, healHp: 20, returnHp: 70 }, 60, 100, false, 1))
      .toMatchObject({ stop: '회복 물약이 없습니다.' })
    expect(autoSupplies(DEFAULT_AUTO, 25, 100, true, 1)).toEqual({ heal: true })
    expect(autoSupplies(DEFAULT_AUTO, 25, 100, false, 1)).toEqual({ heal: false })
    expect(autoSupplies(DEFAULT_AUTO, 24, 100, false, 1)).toMatchObject({ stop: '회복 물약이 없습니다.' })
    expect(autoSupplies(DEFAULT_AUTO, 100, 100, true, BAG_SLOTS)).toMatchObject({ stop: '가방이 가득 찼습니다.' })
    for (const settings of [
      { ...DEFAULT_AUTO, radius: AUTO_LIMITS.radius.max + 1 },
      { ...DEFAULT_AUTO, pickupRadius: 1.5 },
      { ...DEFAULT_AUTO, pickup: 'gear' },
      { ...DEFAULT_AUTO, returnHp: 101 },
    ]) expect(parseMessage(JSON.stringify({ type: 'autoSettings', settings }))).toBeUndefined()
  })

  it('킬 전후 사용, 쿨타임, 가속 유지, 가방 또는 물약 소진 시 귀환과 정지를 적용한다', () => {
    const world = new World(() => .5)
    const camp = { x: 38, y: 32 }
    const healing = world.addPlayer('물약객', { ...freshProgress(), tile: camp, hp: 1, level: 20,
      inventory: { emberTonic: 2, pinewind: 2 }, quickbar: [] })
    const full = world.addPlayer('짐가득객', { ...freshProgress(), tile: camp,
      inventory: { homeSeal: 1 }, gear: Array.from({ length: BAG_SLOTS - 1 }, (_, index) =>
        ({ id: index + 1, item: 'bronzeSplinter' as const, level: 0 })) })
    const empty = world.addPlayer('물약소진객', { ...freshProgress(), tile: { x: 37, y: 32 }, hp: 10,
      inventory: {} })
    for (const id of [healing, full, empty]) world.input(id, { type: 'autoToggle' })
    world.tick(100)
    expect(world.progress(healing)!.inventory).toMatchObject({ emberTonic: 1, pinewind: 1 })
    expect(world.state(healing)!.self.buffs.wind).toBeGreaterThan(0)
    expect(world.state(full)!.self.auto.action).toBe('return')
    expect(world.state(empty)!.self.auto.action).toBeNull()
    expect(world.state(empty)!.events).toContainEqual(expect.objectContaining({ text: '자동사냥을 멈췄습니다.' }))
    advance(world, 200, 900)
    expect(world.progress(full)).toMatchObject({ map: 'field', tile: SPAWN, inventory: {} })
    expect(world.progress(healing)!.inventory).toMatchObject({ emberTonic: 1, pinewind: 1 })
    advance(world, 1000, 1200)
    expect(world.progress(healing)!.inventory.emberTonic).toBeUndefined()
    expect(world.progress(healing)!.inventory.pinewind).toBe(1)
  })

  it('서버 경로가 시작 반경과 맵에 머물고 몬스터 직접 선택으로 자동이 꺼진다', () => {
    const world = new World(seededRandom(992))
    const tile = MAPS.field.exits[0].arrival
    const player = world.addPlayer('굴순찰객', { ...freshProgress(), map: 'hollow', tile,
      autoSettings: { ...DEFAULT_AUTO, radius: 2 }, level: 25, hp: maxHp(25) })
    world.input(player, { type: 'autoToggle' })
    world.tick(100)
    expect(world.state(player)!.self.auto.action).toBe('search')
    const visited = new Set<string>()
    for (let now = 200; now <= 40_000; now += 100) {
      world.tick(now)
      const state = world.state(player)!
      const at = state.players[0]
      visited.add(`${Math.round(at.x)},${Math.round(at.y)}`)
      expect(state.map).toBe('hollow')
      expect(distance(at, tile)).toBeLessThanOrEqual(2.001)
    }
    expect(visited.size).toBeGreaterThan(2)
    const target = world.state(player)!.monsters[0]
    world.input(player, { type: 'attack', id: target.id })
    world.tick(40_100)
    expect(world.state(player)!.self.auto.action).toBeNull()
  })
})

describe('맵과 몹 배율', () => {
  it('모든 출현점과 출입구가 올바르고 층 내부 경로가 이어진다', () => {
    for (const map of MAP_IDS) {
      const { exits } = MAPS[map]
      expect(exits.length).toBeGreaterThan(0)
      for (const exit of exits) {
        expect(isWalkable(exit.at, map)).toBe(true)
        expect(isWalkable(exit.arrival, exit.to)).toBe(true)
        expect(isMonsterWalkable(exit.at, map)).toBe(false)
      }
      for (const spawn of MAP_COMBAT[map].spawns) expect(isMonsterWalkable(spawn.at, map)).toBe(true)
    }
    expect(findPath(SPAWN, MAPS.field.exits[0].at, point => isWalkable(point, 'field'))).not.toBeNull()
    expect(findPath(MAPS.field.exits[0].arrival, MAPS.hollow.exits[1].at, point => isWalkable(point, 'hollow'))).not.toBeNull()
    expect(findPath(MAPS.hollow.exits[1].arrival, { x: 35, y: 33 }, point => isWalkable(point, 'vault'))).not.toBeNull()
    expect(monsterStats('sootMoss', 'hollow')).toMatchObject({ hp: 63, attack: 10, defense: 3, xp: 36, gold: 20 })
    expect(monsterStats('flintMoss', 'vault')).toMatchObject({ hp: 650, attack: 20, defense: 5, xp: 72, gold: 40 })
    expect(MONSTERS.vaultKnight.respawnMs).toBeGreaterThan(MONSTERS.cinderKnight.respawnMs)
  })

  it('다른 맵의 의도와 피해 효과를 막고, 실제 방어 수치·죽음·부활 위치를 적용한다', () => {
    const world = new World(() => .5)
    const dungeon = world.addPlayer('굴수호객', { ...freshProgress(), map: 'hollow', tile: { x: 8, y: 8 } })
    const field = world.addPlayer('지상객', freshProgress())
    world.tick(100)
    const target = world.state(dungeon)!.monsters.find(monster => monster.kind === 'sootMoss')!
    world.input(field, { type: 'attack', id: target.id })
    world.input(dungeon, { type: 'attack', id: target.id })
    world.clearEvents()
    world.tick(200)
    expect(world.state(dungeon)!.events).toContainEqual(expect.objectContaining({ attacker: dungeon, target: target.id, damage: 7 }))
    expect(world.state(field)!.events).toEqual([])
    expect(world.progress(field)!.tile).toEqual(SPAWN)
    expect(world.progress(dungeon)!.hp).toBe(42)

    const doomed = world.addPlayer('급한객', { ...freshProgress(), map: 'vault', tile: { x: 34, y: 33 }, hp: 1 })
    world.input(doomed, { type: 'autoToggle' })
    world.tick(300)
    expect(world.progress(doomed)).toMatchObject({ map: 'field', tile: SPAWN, hp: 52 })
    expect(world.state(doomed)!.self.auto.action).toBeNull()
    expect(world.state(field)!.events).toContainEqual({ kind: 'respawn', target: doomed, at: SPAWN })
    expect(world.state(field)!.events.some(event => event.kind === 'death')).toBe(false)
  })

  it('2층 보스 처치에 배율 경험치와 확정 금화를 주고 긴 리스폰을 적용한다', () => {
    const world = new World(() => .18) // 흑철 대검 몫(19.5%)
    const level = 50
    const player = world.addPlayer('보스토벌객', { ...freshProgress(), map: 'vault',
      tile: { x: 34, y: 33 }, level, hp: maxHp(level),
      gear: [{ id: 1, item: 'basaltBrand', level: 75 }, { id: 2, item: 'basaltMantle', level: 120 }],
      equipped: { ...freshProgress().equipped, weapon: 1, armor: 2 } })
    world.tick(100)
    const boss = world.state(player)!.monsters.find(monster => monster.kind === 'vaultKnight')!
    world.input(player, { type: 'attack', id: boss.id })
    let defeatedAt = 100
    while (world.state(player)!.monsters.some(m => m.id === boss.id) && defeatedAt < 90_000) {
      defeatedAt += 100
      world.tick(defeatedAt)
    }
    expect(world.progress(player)!.xp).toBe(440)
    expect(world.state(player)!.drops).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'gold', amount: 400 }),
      expect.objectContaining({ kind: 'item', item: 'basaltBrand' }),
    ]))
    expect(world.state(player)!.monsters.some(monster => monster.id === boss.id)).toBe(false)
    world.input(player, { type: 'move', x: 33, y: 33 })
    world.tick(defeatedAt + MONSTERS.vaultKnight.respawnMs - 100)
    expect(world.state(player)!.monsters.some(monster => monster.id === boss.id)).toBe(false)
    world.tick(defeatedAt + MONSTERS.vaultKnight.respawnMs)
    expect(world.state(player)!.monsters.find(monster => monster.id === boss.id)?.hp).toBe(monsterStats('vaultKnight', 'vault').hp)
  })

  it('출입구 양방향 전환이 도착 칸에서 반복되지 않는다', () => {
    const world = new World(() => .5)
    const player = world.addPlayer('계단객', { ...freshProgress(), map: 'hollow',
      tile: { x: 34, y: 34 }, level: 100, hp: maxHp(100) })
    const move = (at: Point) => world.input(player, { type: 'move', ...at })
    const expectMap = (map: MapId, tile: Point) => expect(world.progress(player)).toMatchObject({ map, tile })
    const down = MAPS.hollow.exits[1]
    move(down.at)
    advance(world, 100, 1000)
    expectMap('vault', down.arrival)
    const up = MAPS.vault.exits[0]
    move(up.at)
    advance(world, 1100, 2000)
    expectMap('hollow', up.arrival)
  })
})
