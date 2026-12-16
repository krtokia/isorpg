import { isBoss, MAP_COMBAT, monsterStats } from './content.js'
import { dungeonFloor, FLOORS } from './floors.js'
import { DESTINATIONS } from './generated/tables.js'
import { distance, exitAt, FIELD_MAP, fieldZone, inChiefRoom, inWitchRoom, isMonsterWalkable, isSafe, isSideMap,
  isWalkable, MAPS, SIDE_SECTIONS, sideSection, SPAWN } from './map.js'
import type { MapId, Point } from './map.js'
import { neighbors } from './path.js'
import { ZONE_BY_ID } from './zones.js'

export { DESTINATIONS }
export type DestinationId = keyof typeof DESTINATIONS
export type Destination = (typeof DESTINATIONS)[DestinationId]
export const DESTINATION_IDS = Object.keys(DESTINATIONS) as DestinationId[]
export const DESTINATION_GROUPS = { hunt: '사냥터', dungeon: '던전 앞', boss: '보스 앞' } as const

export function isDestination(value: unknown): value is DestinationId {
  return typeof value === 'string' && Object.hasOwn(DESTINATIONS, value)
}

// Levels follow the zone, section and floor tables so they never drift from the map labels.
export function destinationLevel({ category, map, at }: Destination): string {
  if (category === 'dungeon') {
    const gate = [...MAPS[map].exits].sort((a, b) => distance(a.at, at) - distance(b.at, at))[0]
    if (!isSideMap(gate.to)) return `${FLOORS[0].level}~${FLOORS[FLOORS.length - 1].level}`
    const sections = SIDE_SECTIONS[gate.to]
    return `${Math.min(...sections.map(s => s.minLevel))}~${Math.max(...sections.map(s => s.maxLevel))}`
  }
  const floor = dungeonFloor(map)
  if (floor) return String(floor.level)
  const range = isSideMap(map) ? sideSection(map, at) : ZONE_BY_ID[fieldZone(at)!]
  return category === 'boss' ? String(range.maxLevel) : `${range.minLevel}~${range.maxLevel}`
}

const landings = new Map<MapId, Point[]>()

// Random jumps land on ground reachable from the entrance, away from exits, the town and boss rooms.
export function landingTiles(map: MapId): readonly Point[] {
  const known = landings.get(map)
  if (known) return known
  const start = map === FIELD_MAP ? SPAWN : Object.values(MAPS).flatMap(m => m.exits).find(exit => exit.to === map)!.arrival
  // Side-map bosses stay in their own rooms, so a wall is enough there.
  const bosses = isSideMap(map) ? [] : MAP_COMBAT[map].spawns.filter(s => isBoss(s.kind))
    .map(s => ({ at: s.at, range: monsterStats(s.kind, map).sight + 1 }))
  const seen = new Set([start.x + ',' + start.y])
  const reachable: Point[] = [start]
  for (const from of reachable) {
    for (const to of neighbors(from, point => isWalkable(point, map) && !exitAt(point, map))) {
      const key = to.x + ',' + to.y
      if (!seen.has(key)) { seen.add(key); reachable.push(to) }
    }
  }
  const tiles = reachable.filter(p => isMonsterWalkable(p, map) && !isSafe(p, map)
    && !(map === 'hideout' && inChiefRoom(p)) && !(map === 'manor' && inWitchRoom(p))
    && bosses.every(boss => distance(p, boss.at) > boss.range))
  landings.set(map, tiles)
  return tiles
}
