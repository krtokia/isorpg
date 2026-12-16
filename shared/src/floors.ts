import { FLOORS } from './generated/tables.js'
import { FIELD_PATTERN_NAMES } from './zones.js'
import type { FieldBossPattern } from './zones.js'
export { FLOORS }

// Floor order is also the stair and waystone progression.
export type DungeonPattern = 'slam' | 'volley' | 'summon' | 'rage' | 'blink'
export type BossPattern = DungeonPattern | FieldBossPattern | 'knife_fan' | 'witch_split'
export const PATTERN_NAMES: Record<BossPattern, string> = {
  slam: '내려치기', volley: '탄착', summon: '소환', rage: '광폭화', blink: '순간이동',
  knife_fan: '칼 뿌리기', witch_split: '분신 폭발',
  ...FIELD_PATTERN_NAMES,
}

export type Floor = typeof FLOORS[number]
export type DungeonMap = Floor['map']
export type DungeonBoss = Floor['boss']
export type Waystone = Floor['stone']

export function floorTable<K extends string, V>(rows: readonly (readonly [K, V])[]): Record<K, V> {
  return Object.fromEntries(rows) as Record<K, V>
}
export const FLOOR_BY_MAP = floorTable(FLOORS.map(f => [f.map, f] as const))
export function dungeonFloor(map: import('./map.js').MapId) {
  return Object.hasOwn(FLOOR_BY_MAP, map) ? FLOOR_BY_MAP[map as DungeonMap] : undefined
}
