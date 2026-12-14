import { FLOORS } from './generated/tables.js'
export { FLOORS }

// Floor order is also the stair and waystone progression.
type Pattern = 'slam' | 'volley' | 'summon' | 'rage' | 'blink'
export const PATTERN_NAMES: Record<Pattern, string> = {
  slam: '내려치기', volley: '탄착', summon: '소환', rage: '광폭화', blink: '순간이동',
}

export type Floor = typeof FLOORS[number]
export type DungeonMap = Floor['map']
export type DungeonBoss = Floor['boss']
export type Waystone = Floor['stone']

export function floorTable<K extends string, V>(rows: readonly (readonly [K, V])[]): Record<K, V> {
  return Object.fromEntries(rows) as Record<K, V>
}
export const FLOOR_BY_MAP = floorTable(FLOORS.map(f => [f.map, f] as const))
export function dungeonFloor(map: 'field' | DungeonMap) {
  return map === 'field' ? undefined : FLOOR_BY_MAP[map]
}
