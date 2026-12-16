import { describe, expect, it } from 'vitest'
import { World } from '../server/src/world.js'
import { freshProgress } from '../server/src/progress.js'
import { parseMessage } from '../server/src/messages.js'
import { isBoss, ITEMS, MAP_COMBAT, MONSTERS, monsterStats, rollLoot, SHOP_IDS } from '../shared/src/content.js'
import { RULES } from '../shared/src/generated/tables.js'
import { distance, exitAt, inChiefRoom, inWitchRoom, isMonsterWalkable, isSafe, isSideMap, MAP_IDS, MAPS, samePoint, sideSection, SPAWN } from '../shared/src/map.js'
import type { MapId, Point } from '../shared/src/map.js'
import { lineClear } from '../shared/src/path.js'
import { DESTINATION_IDS, DESTINATIONS, destinationLevel, landingTiles } from '../shared/src/travel.js'
import { seeded } from '../scripts/hideout-balance.js'

function visitor(inventory: object, map: MapId = 'field', tile: Point = SPAWN, random = seeded(18)) {
  const world = new World(random)
  const id = world.addPlayer('나그네', { ...freshProgress(), level: 40, map, tile, inventory } as never)
  const player = world['players'].get(id)!
  return { world, id, player }
}

describe('순간이동 주문서', () => {
  it.each(MAP_IDS)('%s 의 안전한 빈 칸으로만 즉시 이동한다', map => {
    for (let seed = 1; seed <= 25; seed++) {
      const start = landingTiles(map)[seed * 7]
      const { world, id, player } = visitor({ teleport_scroll: 2 }, map, start, seeded(seed))
      world.input(id, { type: 'use', item: 'teleport_scroll' })
      expect(player.map).toBe(map)
      expect(distance(player.tile, start)).toBeGreaterThanOrEqual(RULES.teleport_min_distance)
      expect(isMonsterWalkable(player.tile, map)).toBe(true)
      expect(isSafe(player.tile, map) || !!exitAt(player.tile, map)).toBe(false)
      expect([...world['area'](map).monsters.values()].some(m => samePoint(m.tile, player.tile))).toBe(false)
      for (const s of MAP_COMBAT[map].spawns) if (isBoss(s.kind) && !isSideMap(map)) {
        expect(distance(s.at, player.tile)).toBeGreaterThan(monsterStats(s.kind, map).sight)
      }
      if (map === 'hideout') expect(inChiefRoom(player.tile)).toBe(false)
      if (map === 'manor') expect(inWitchRoom(player.tile)).toBe(false)
      expect(player.inventory.teleport_scroll).toBe(1)
      expect(world['area'](map).events.filter(e => e.kind === 'return')).toEqual([{ kind: 'return', target: id, at: player.tile }])
    }
  })

  it('재사용 대기 중에는 쓰지 않고, 자동사냥과 걷던 길을 멈춘다', () => {
    const { world, id, player } = visitor({ teleport_scroll: 3 }, 'manor', { x: 15, y: 36 })
    world.input(id, { type: 'autoToggle' })
    world.input(id, { type: 'use', item: 'teleport_scroll' })
    expect(player.auto).toBeUndefined()
    expect(player.intent).toBeUndefined()
    const first = player.tile
    world.input(id, { type: 'use', item: 'teleport_scroll' })
    expect(player.tile).toEqual(first)
    expect(player.inventory.teleport_scroll).toBe(2)
    player.hp = 1e6
    world['now'] += RULES.teleport_cooldown_ms
    world.input(id, { type: 'use', item: 'teleport_scroll' })
    expect(player.inventory.teleport_scroll).toBe(1)
  })
})

describe('축복 순간이동 주문서', () => {
  it.each(DESTINATION_IDS)('%s 에 도착하고 주변 몹이 바로 덤비지 않는다', key => {
    const place = DESTINATIONS[key]
    const { map, at } = place
    const { world, id, player } = visitor({ bless_teleport: 2 })
    expect(world.input(id, { type: 'use', item: 'bless_teleport' })).toEqual({ type: 'chooseDestination' })
    expect(player.inventory.bless_teleport).toBe(2)
    world.input(id, { type: 'travel', destination: key })
    world.tick(RULES.return_cast_ms - 100)
    expect(player.map === 'field' && samePoint(player.tile, SPAWN)).toBe(true)
    world.tick(RULES.return_cast_ms)
    expect(player.map).toBe(map)
    expect(player.tile).toEqual(at)
    expect(player.inventory.bless_teleport).toBe(1)
    expect(isMonsterWalkable(at, map) && !isSafe(at, map) && !exitAt(at, map)).toBe(true)
    expect(landingTiles(map).some(p => samePoint(p, at))).toBe(true)
    for (const s of MAP_COMBAT[map].spawns) {
      const side = isSideMap(map)
      const sight = side && !isBoss(s.kind) ? sideSection(map, s.at).sight : monsterStats(s.kind, map).sight
      const blocked = side && !lineClear(s.at, at, p => isMonsterWalkable(p, map))
      expect(blocked || distance(s.at, at) > sight, `${key} ${s.kind}`).toBe(true)
    }
    expect(destinationLevel(place)).toMatch(/^\d+(~\d+)?$/)
  })

  it('던전 앞은 그 던전 입구 가까이에 선다', () => {
    for (const [id, to, level] of [['gate_hideout','hideout','10~25'],['gate_manor','manor','30~40'],['gate_cave','hollow','10~44']] as const) {
      const { map, at } = DESTINATIONS[id]
      expect(distance(MAPS[map].exits.find(e => e.to === to)!.at, at)).toBeLessThanOrEqual(4)
      expect(destinationLevel(DESTINATIONS[id])).toBe(level)
    }
  })

  it('보스 도착지는 보스 이름과 같은 맵이고 모든 보스를 한 번씩 담는다', () => {
    const bosses = MAP_IDS.flatMap(map => MAP_COMBAT[map].spawns.filter(s => isBoss(s.kind)).map(s => `${map}:${MONSTERS[s.kind].name}`))
    const places = DESTINATION_IDS.map(id => DESTINATIONS[id]).filter(d => d.category === 'boss').map(d => `${d.map}:${d.name}`)
    expect(places.sort()).toEqual(bosses.sort())
  })

  it('시전 중 움직이면 취소되고 주문서가 남는다', () => {
    const { world, id, player } = visitor({ bless_teleport: 1 })
    world.input(id, { type: 'travel', destination: 'boss_witch' })
    world.input(id, { type: 'move', x: SPAWN.x + 1, y: SPAWN.y })
    for (let t = 100; t <= 2000; t += 100) world.tick(t)
    expect(player.map).toBe('field')
    expect(player.inventory.bless_teleport).toBe(1)
  })

  it('주문서가 없거나 기절했거나 모르는 목적지면 이동하지 않는다', () => {
    const empty = visitor({})
    expect(empty.world.input(empty.id, { type: 'travel', destination: 'boss_witch' })).toMatchObject({ type: 'notice' })
    expect(empty.player.travel).toBeUndefined()
    const stunned = visitor({ bless_teleport: 1 })
    stunned.player.stunnedUntil = 5000
    expect(stunned.world.input(stunned.id, { type: 'travel', destination: 'boss_witch' })).toMatchObject({ type: 'notice' })
    expect(stunned.player.travel).toBeUndefined()
    for (const destination of ['nowhere', '__proto__', 'toString', null, 3]) {
      expect(parseMessage(JSON.stringify({ type: 'travel', destination }))).toBeUndefined()
    }
    expect(parseMessage(JSON.stringify({ type: 'travel', destination: 'boss_witch' }))).toEqual({ type: 'travel', destination: 'boss_witch' })
  })
})

it('두 주문서는 저택에서만 나오고 상점에 없으며 금귀걸이 영향을 받지 않는다', () => {
  const scrolls = ['teleport_scroll', 'bless_teleport'] as const
  const sources = (item: string) => (Object.keys(MONSTERS) as (keyof typeof MONSTERS)[]).filter(kind => MONSTERS[kind].loot.some(row => row[0] === item)).sort()
  expect(sources('teleport_scroll')).toEqual(['floating_tome', 'imp'])
  expect(sources('bless_teleport')).toEqual(['floating_tome', 'manor_witch'])
  for (const item of scrolls) {
    expect(SHOP_IDS).not.toContain(item)
    expect(ITEMS[item].buy).toBeNull()
  }
  const count = (earring: boolean) => {
    const random = seeded(5)
    let n = 0
    for (let i = 0; i < 20000; i++) n += rollLoot('floating_tome', random, 'manor', earring).filter(l => l.kind === 'item' && l.item === 'teleport_scroll').length
    return n / 20000
  }
  expect(count(false)).toBeCloseTo(.04, 2)
  expect(count(true)).toBeCloseTo(.04, 2)
})
