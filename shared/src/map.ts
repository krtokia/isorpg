import { HIDEOUT_SECTIONS, MANOR_LAYOUT, MANOR_SECTIONS, MAP_NAMES, SPAWNS } from './generated/tables.js'
import { FLOORS, floorTable } from './floors.js'
import type { DungeonMap, Floor } from './floors.js'
import { ZONE_BY_ID } from './zones.js'
import type { FieldZoneId } from './zones.js'

export interface Point { x: number; y: number }
export type Ground = 'grass' | 'path' | 'stone' | 'water' | 'mire' | 'cave' | 'crypt'
  | 'farmland' | 'forest' | 'deadland' | 'outpost'
export type Feature = 'cedar' | 'wall' | 'house' | 'hall' | 'rock' | 'lantern' | 'marker' | 'shrine'
  | 'torch' | 'gate' | 'stairsUp' | 'stairsDown'
  | 'fence' | 'gravestone' | 'dead_tree' | 'palisade' | 'fort_gate' | 'barracks' | 'hideout'
  | 'manor' | 'shelf' | 'effigy' | 'bramble' | 'candle' | 'armor_stand' | 'banner'
  | 'grain' | 'crate' | 'tent' | 'campfire' | 'hoard' | 'standard'

export interface Tile {
  ground: Ground
  safe: boolean
  feature?: Feature
}

export const WORLD_NAME = '잔불의 변방'
export const TOWN_NAME = '변방 마을'
export const WILD_NAME = '마을 앞 경작지'
export const BOSS_NAME = '반란군 주둔지'
export const MAP_SIZE = 96
export const SPAWN: Point = { x: 31, y: 32 }
export const MERCHANT = { x: 33, y: 31, name: '상인' }
export const HIDEOUT = { at: { x: 56, y: 29 }, name: '강도 소굴 입구' } as const
const porch = MANOR_LAYOUT.find(r => r.feature === 'entrance')!
const stairs = MANOR_LAYOUT.find(r => r.feature === 'stairsUp')!
const chamber = MANOR_LAYOUT.find(r => r.feature === 'chamber')!
export const MANOR = { at: { x: porch.x, y: porch.y }, name: '마녀의 저택 입구' }
const manorReturn = { x: porch.x + Math.sign(porch.endX - porch.x), y: porch.y + Math.sign(porch.endY - porch.y) }
export function inWitchRoom(p: Point) {
  return p.x >= chamber.x && p.x <= chamber.endX && p.y >= chamber.y && p.y <= chamber.endY
}
export const CAVE_ENTRANCE: Point = { x: 58, y: 66 }
export const CAVE_ARRIVAL: Point = { x: 57, y: 66 }
export const MAP_SEED = 2759

export function tileNoise(x: number, y: number, salt = 0): number {
  let hash = Math.imul(x + MAP_SEED + salt * 89, 374761393) ^ Math.imul(y - MAP_SEED, 668265263)
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177)
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
}

function isTownTile(x: number, y: number) {
  return x >= 25 && x <= 36 && y >= 26 && y <= 38
}

export function fieldZone(point: Point): FieldZoneId | undefined {
  const x = Math.round(point.x), y = Math.round(point.y)
  if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE || isTownTile(x, y)) return undefined
  if (x >= 37 && x <= 64 && y >= 26 && y <= 55) return 'farmland'
  if (y <= 25 || (x >= 65 && y <= 46)) return 'deadlands'
  if (x >= 65 && y >= 47) return 'outpost'
  return 'forest'
}

const tiles: Tile[][] = Array.from({ length: MAP_SIZE }, (_, y) =>
  Array.from({ length: MAP_SIZE }, (_, x) => {
    const safe = isTownTile(x, y)
    if (safe) return { ground: 'stone', safe }
    const westLake = ((x - 14) / 6) ** 2 + ((y - 33) / 9) ** 2 < 1 + tileNoise(x, y) * 0.14
    const southPond = ((x - 14) / 6) ** 2 + ((y - 83) / 5) ** 2 < 1 + tileNoise(x, y) * 0.14
    if (westLake || southPond) return { ground: 'water', safe: false }
    const zone = fieldZone({ x, y })!
    if (zone === 'farmland') {
      const plot = (x >= 40 && x <= 46 && y >= 27 && y <= 30)
        || (x >= 40 && x <= 46 && y >= 35 && y <= 40)
        || (x >= 51 && x <= 57 && y >= 35 && y <= 41)
        || (x >= 39 && x <= 45 && y >= 44 && y <= 50)
        || (x >= 52 && x <= 56 && y >= 45 && y <= 51)
      const yard = ((x - 59) / 6) ** 2 + ((y - 48) / 5) ** 2 < 1
      return { ground: plot ? 'farmland' : yard ? 'path' : 'grass', safe: false }
    }
    if (zone === 'forest') {
      const grove = ((x - 32) / 6.5) ** 2 + ((y - 80) / 6) ** 2 < 1
      return { ground: grove ? 'grass' : 'forest', safe: false }
    }
    if (zone === 'deadlands') {
      const altar = ((x - 80) / 7) ** 2 + ((y - 22) / 6) ** 2 < 1
      return { ground: altar ? 'mire' : 'deadland', safe: false }
    }
    // outpost
    const keep = x >= 76 && x <= 90 && y >= 72 && y <= 86
    return { ground: keep ? 'stone' : 'outpost', safe: false }
  }),
)

function ground(x: number, y: number, kind: Ground) {
  if (tiles[y]?.[x] && !tiles[y][x].safe) tiles[y][x].ground = kind
}

function roadRect(x1: number, y1: number, x2: number, y2: number) {
  for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) ground(x, y, 'path')
  }
}

function place(feature: Feature, points: readonly (readonly [number, number])[]) {
  for (const [x, y] of points) {
    if (tiles[y]?.[x]) tiles[y][x].feature = feature
  }
}

// Roads connecting Town to all 4 zones, bosses, cave entrance, and hideout.
// 1. East road out of Town through Farmland (keeps x=37..46, y=32 clear)
roadRect(37, 32, 55, 33)
// Fork to Bandit Hideout (56, 29)
roadRect(54, 29, 56, 32)
// Farmland -> Boss yard (59, 48) and Outpost West Gate (65, 52..53)
roadRect(48, 34, 49, 67)
roadRect(49, 52, 77, 53)
roadRect(55, 48, 59, 52)
// Farmland -> Deadlands north road
roadRect(49, 14, 50, 31)
// Town South Gate (30..31, 38) -> Forest -> Treant grove (32, 80) & Cave entrance (58, 66)
roadRect(30, 39, 31, 74)
roadRect(30, 66, 58, 67)
roadRect(31, 74, 33, 80)
// Forest -> Outpost south flank breach (65, 72..73)
roadRect(52, 72, 77, 73)
// Town North Gate (28..29, 26) -> Deadlands -> Necropolis (80, 22) -> Outpost North Gate (76..77, 47)
roadRect(28, 14, 29, 25)
roadRect(28, 14, 77, 15)
roadRect(porch.x, porch.y, porch.endX, porch.endY)
roadRect(76, 15, 77, 79)
roadRect(77, 21, 81, 23)
// Outpost courtyard -> Black Knight Keep (83, 79)
roadRect(77, 78, 84, 79)

// Town walls & buildings (preserved at exact coordinates)
for (let y = 26; y <= 38; y++) {
  if (y !== 32 && y !== 33) place('wall', [[36, y]])
}
for (let x = 25; x < 36; x++) {
  if (x !== 28 && x !== 29) place('wall', [[x, 26]])
  if (x !== 30 && x !== 31) place('wall', [[x, 38]])
}
place('hall', [[27, 29]])
place('house', [[30, 28], [33, 29], [27, 36], [32, 37], [39, 27], [51, 35]])
place('shrine', [[28, 34], [80, 17]])
place('lantern', [
  [30, 31], [30, 34], [35, 31], [35, 34], [38, 31], [44, 34], [52, 31], [55, 30],
  [32, 40], [47, 54], [29, 24], [51, 25], [56, 65], [33, 74],
])
place('marker', [[38, 33], [47, 34], [32, 41], [47, 56], [51, 24], [63, 51], [75, 45]])
place('cedar', [[26, 31], [29, 36], [34, 36]])

// Zone 1 <-> Zone 2 border fence (y=55, x=37..64, gap at 47..50)
for (let x = 37; x <= 64; x++) {
  if (x < 47 || x > 50) place('fence', [[x, 55]])
}
// Zone 1 <-> Zone 2 west fence (x=36, y=39..55, gap at 46..48)
for (let y = 39; y <= 55; y++) {
  if (y < 46 || y > 48) place('fence', [[36, y]])
}
// Zone 1 <-> Zone 3 border (y=26, x=37..64, gap at 48..51)
for (let x = 37; x <= 64; x++) {
  if (x < 48 || x > 51) place(x % 3 === 0 ? 'dead_tree' : 'wall', [[x, 26]])
}
// Farmland interior decorative fence posts framing crop plots
place('fence', [
  [40, 31], [46, 31], [40, 35], [46, 35], [40, 40], [46, 40],
  [51, 36], [57, 36], [39, 44], [45, 44], [39, 50], [45, 50],
])

// Zone 4 Outpost fortified wooden palisade perimeter & gates
for (let y = 47; y <= 93; y++) {
  if ((y >= 52 && y <= 53) || (y >= 72 && y <= 73)) continue
  place('palisade', [[65, y]])
}
for (let x = 65; x <= 93; x++) {
  if (x >= 76 && x <= 77) continue
  place('palisade', [[x, 47]])
}
// Fortified gates & torches at Outpost entrances
place('fort_gate', [[65, 51], [65, 54], [75, 47], [78, 47], [65, 71], [65, 74]])
place('torch', [
  [66, 51], [66, 54], [75, 48], [78, 48], [66, 71], [66, 74],
  [76, 74], [89, 74], [76, 84], [89, 84],
  [77, 18], [83, 18], [77, 26], [83, 26],
])
// Outpost barracks & inner barricades
place('barracks', [[70, 59], [84, 54], [86, 63], [69, 85], [88, 88]])
place('palisade', [[71, 61], [72, 61], [82, 58], [83, 58], [79, 68], [80, 68]])

// Deadlands graveyard clusters (gravestones)
place('gravestone', [
  [36, 9], [38, 9], [40, 9], [42, 9], [37, 11], [39, 11], [41, 11],
  [58, 8], [60, 8], [62, 8], [59, 10], [61, 10], [63, 10],
  [70, 10], [72, 10], [71, 12], [69, 28], [71, 28], [70, 30],
  [84, 14], [86, 14], [85, 30], [87, 30], [22, 12], [24, 12], [23, 14],
])

// Rocks framing cave entrance and zone ridges
place('rock', [
  [57, 64], [59, 64], [60, 65], [60, 67], [59, 68],
  [55, 28], [57, 28], [57, 29], [54, 28],
  [41, 24], [53, 24], [62, 24], [70, 44], [84, 44],
  [21, 51], [38, 59], [44, 74], [25, 70],
])

// Reserved clear circles (boss arenas, town outskirts, landmarks, spawn tiles)
const clearCenters: readonly (readonly [number, number, number])[] = [
  [59, 48, 6], // tiller_machine arena
  [32, 80, 6], // treant grove
  [80, 22, 6], // necromancer altar
  [83, 79, 6], // cinderKnight courtyard
  [58, 66, 4], // rock cave entrance
  [56, 29, 3], // bandit hideout entrance
  [41, 32, 3], // east gate intro area
  [43, 32, 3], // kilnRing test spot
  [46, 33, 3], // melee test spot
  [53, 27, 2], // death test spot
]
const spawnSet = new Set(SPAWNS.field.map(s => `${s.at.x},${s.at.y}`))

function isReserved(x: number, y: number) {
  if (spawnSet.has(`${x},${y}`)) return true
  for (const [cx, cy, r] of clearCenters) {
    if (Math.hypot(x - cx, y - cy) <= r) return true
  }
  return false
}

// Fill map borders and zone-specific natural scatter
for (let y = 0; y < MAP_SIZE; y++) {
  for (let x = 0; x < MAP_SIZE; x++) {
    const tile = tiles[y][x]
    if (tile.safe || tile.feature || tile.ground === 'water') continue
    const border = x <= 1 || y <= 1 || x >= MAP_SIZE - 2 || y >= MAP_SIZE - 2
    const zone = fieldZone({ x, y })!
    if (border) {
      tile.feature = zone === 'outpost' ? 'palisade' : zone === 'deadlands' ? 'dead_tree' : 'cedar'
      continue
    }
    if (tile.ground === 'path' || tile.ground === 'farmland' || tile.ground === 'stone' || isReserved(x, y)) continue
    const n = tileNoise(x, y, 1)
    if (zone === 'farmland') {
      if (n < 0.04) tile.feature = 'cedar'
    } else if (zone === 'forest') {
      const ring = Math.hypot(x - 32, y - 80)
      if ((ring > 6.5 && ring < 8.2 && !(y < 76 && x >= 29 && x <= 35)) || n < 0.19) {
        tile.feature = n < 0.025 ? 'rock' : 'cedar'
      }
    } else if (zone === 'deadlands') {
      if (n < 0.07) tile.feature = n < 0.025 ? 'gravestone' : n < 0.05 ? 'dead_tree' : 'rock'
    } else if (zone === 'outpost') {
      if (n < 0.02) tile.feature = 'rock'
    }
  }
}

const hideoutReturn = { x: HIDEOUT.at.x - 1, y: HIDEOUT.at.y }
tiles[hideoutReturn.y][hideoutReturn.x] = { ground: 'path', safe: false }

// Guarantee every field spawn tile is clean and walkable
for (const { at } of SPAWNS.field) {
  const tile = tiles[at.y]?.[at.x]
  if (tile && tile.feature && !['lantern', 'marker', 'torch'].includes(tile.feature)) {
    delete tile.feature
  }
}

export const FIELD_MAP = 'field'
export type MapId = 'field' | SideMap | DungeonMap
export type SideMap = 'hideout' | 'manor'
export function isSideMap(map: MapId): map is SideMap { return map === 'hideout' || map === 'manor' }

interface Exit {
  at: Point
  to: MapId
  arrival: Point
  name: string
  feature: 'gate' | 'stairsUp' | 'stairsDown' | SideMap
}

interface MapSpec {
  name: string
  size: number
  ground: Tile[][]
  exits: readonly Exit[]
}

const DUNGEON_SIZE = 40

function dungeon(ground: 'cave' | 'crypt', walls: readonly [number, number, number, number][],
  torches: readonly [number, number][]): Tile[][] {
  const floor = Array.from({ length: DUNGEON_SIZE }, (_, y) =>
    Array.from({ length: DUNGEON_SIZE }, (_, x): Tile => ({
      ground, safe: false,
      feature: x === 0 || y === 0 || x === DUNGEON_SIZE - 1 || y === DUNGEON_SIZE - 1 ? 'wall' : undefined,
    })))
  for (const [x1, y1, x2, y2] of walls) {
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) floor[y][x].feature = 'wall'
    }
  }
  for (const [x, y] of torches) floor[y][x].feature = 'torch'
  return floor
}

// Mirrored layouts use the same transform for walls, stairs, arrivals and spawns.
export function floorPoint(floor: Floor, x: number, y: number): Point {
  const variant = floor.depth <= 2 ? 0 : (floor.depth - 2) % 4
  return { x: variant & 1 ? DUNGEON_SIZE - 1 - x : x, y: variant & 2 ? DUNGEON_SIZE - 1 - y : y }
}

export function floorEntrance(floor: Floor) {
  return floorPoint(floor, 5, floor.depth === 1 ? 7 : 6)
}

const hollowLayout = dungeon('cave', [
  [12, 1, 13, 6], [12, 11, 13, 23], [12, 29, 13, 38],
  [24, 1, 25, 13], [24, 19, 25, 32], [24, 37, 25, 38],
  [2, 18, 7, 19], [16, 29, 20, 30], [32, 9, 38, 10], [28, 24, 33, 25],
], [[5, 5], [10, 8], [15, 9], [20, 16], [27, 17], [33, 15], [31, 28], [35, 32], [23, 34], [8, 25]])
const vaultLayout = dungeon('crypt', [
  [10, 1, 10, 4], [10, 9, 10, 15], [1, 15, 6, 15], [15, 8, 26, 8], [31, 8, 38, 8],
  [14, 15, 14, 27], [19, 15, 23, 15], [23, 16, 23, 25], [18, 30, 27, 30],
  [29, 12, 29, 25], [29, 31, 29, 38], [33, 21, 38, 21], [4, 29, 8, 33],
], [[4, 4], [8, 7], [12, 6], [17, 12], [25, 12], [26, 24], [27, 28], [31, 27], [36, 26], [33, 36], [11, 24]])

function descent(floor: Floor, approach = false) {
  const x = floor.depth === 1 ? 35 : 37
  return floorPoint(floor, approach ? x - 1 : x, floor.depth === 1 ? 34 : 37)
}

function floorMap(floor: Floor): MapSpec {
  const { depth } = floor
  const template = depth === 1 ? hollowLayout : vaultLayout
  const ground = template.map((row, y) => row.map((_, x) => {
    const p = floorPoint(floor, x, y)
    return { ...template[p.y][p.x] }
  }))
  // Frame the boss chamber with a broken wall and paired braziers.
  const chamber = depth === 2 ? [] : depth === 1 ? [33, 36] : [30, 31, 33, 36, 37, 38]
  for (const x of chamber) {
    const p = floorPoint(floor, x, 31)
    ground[p.y][p.x].feature = x === 33 || x === 36 ? 'torch' : 'wall'
  }
  const previous = FLOORS[depth - 2], next = FLOORS.at(depth)
  const exits: Exit[] = [{
    at: floorPoint(floor, 4, depth === 1 ? 7 : 6), to: previous?.map ?? FIELD_MAP,
    arrival: previous ? descent(previous, true) : CAVE_ARRIVAL,
    name: previous ? `${depth - 1}층 계단` : '위험한 숲으로', feature: 'stairsUp',
  }]
  if (next) exits.push({ at: descent(floor), to: next.map, arrival: floorEntrance(next),
    name: `${depth + 1}층 계단`, feature: 'stairsDown' })
  return { name: MAP_NAMES[floor.map], size: DUNGEON_SIZE, ground, exits }
}

export function hideoutSection(point: Point) {
  return sideSection('hideout', point)
}

export const SIDE_SECTIONS = { hideout: HIDEOUT_SECTIONS, manor: MANOR_SECTIONS }
export function sideSection(map: SideMap, point: Point) {
  return SIDE_SECTIONS[map].find(section => point.y >= section.minY)!
}

export function inChiefRoom(point: Point) {
  return point.x > 27 && point.y < 14
}

function hideoutMap(): MapSpec {
  const ground = dungeon('cave', [
    [1, 26, 3, 26], [34, 26, 38, 26], [1, 15, 2, 15], [22, 15, 25, 15],
    [27, 1, 27, 5], [27, 10, 27, 14], [28, 14, 38, 14],
  ], [[3, 35], [10, 27], [24, 25], [26, 6], [26, 9], [32, 2], [37, 12]])
  const props: Partial<Record<Feature, [number, number][]>> = {
    grain: [[4,34],[5,35],[10,32],[12,37],[17,31],[23,36],[29,29],[35,35]],
    crate: [[4,33],[9,32],[13,37],[18,31],[24,36],[30,29],[36,35]],
    campfire: [[5,22],[18,23],[32,22]],
    tent: [[4,18],[7,18],[18,18],[21,20],[31,18],[34,19]],
    hoard: [[34,3],[36,4],[36,10]],
    standard: [[5,0],[15,0],[24,0],[27,5],[27,10]],
  }
  for (const [feature, spots] of Object.entries(props)) {
    for (const [x,y] of spots) ground[y][x].feature = feature as Feature
  }
  return { name: '강도 소굴', size: ground.length, ground,
    exits: [{ at: { x: 3, y: 37 }, to: FIELD_MAP, arrival: hideoutReturn, name: '경작지로', feature: 'stairsUp' }] }
}

function manorMap(): MapSpec {
  const ground = dungeon('crypt', [], [])
  for (const r of MANOR_LAYOUT) {
    if (r.feature === 'entrance' || r.feature === 'stairsUp' || r.feature === 'chamber') continue
    for (let y = r.y; y <= r.endY; y++) {
      for (let x = r.x; x <= r.endX; x++) ground[y][x].feature = r.feature
    }
  }
  return { name: '마녀의 저택', size: ground.length, ground,
    exits: [{ at: { x: stairs.x, y: stairs.y }, to: FIELD_MAP, arrival: manorReturn, name: '죽음의 땅으로', feature: 'stairsUp' }] }
}

export const MAPS: Record<MapId, MapSpec> = {
  field: {
    name: WORLD_NAME, size: MAP_SIZE, ground: tiles,
    exits: [{ at: CAVE_ENTRANCE, to: 'hollow', arrival: floorEntrance(FLOORS[0]), name: '바위 동굴 입구', feature: 'gate' },
      { at: HIDEOUT.at, to: 'hideout', arrival: { x: 4, y: 37 }, name: HIDEOUT.name, feature: 'hideout' },
      { at: MANOR.at, to: 'manor', arrival: { x: stairs.endX, y: stairs.endY }, name: MANOR.name, feature: 'manor' }],
  },
  ...floorTable(FLOORS.map(f => [f.map, floorMap(f)] as const)),
  hideout: hideoutMap(),
  manor: manorMap(),
}

export const MAP_IDS = Object.keys(MAPS) as MapId[]
export const MAX_MAP_SIZE = Math.max(...MAP_IDS.map(id => MAPS[id].size))

for (const { ground, exits } of Object.values(MAPS)) {
  for (const { at, feature } of exits) ground[at.y][at.x] = {
    ground: ground[at.y][at.x].ground, safe: false, feature,
  }
}

export function isMapId(value: unknown): value is MapId {
  return typeof value === 'string' && Object.hasOwn(MAPS, value)
}

export function exitAt(point: Point, map: MapId): Exit | undefined {
  return MAPS[map].exits.find(exit => samePoint(exit.at, point))
}

export function isHideoutAt(point: Point, map: MapId): boolean {
  return map === FIELD_MAP && samePoint(HIDEOUT.at, point)
}

export function getTile(point: Point, map: MapId = FIELD_MAP): Tile | undefined {
  return MAPS[map].ground[point.y]?.[point.x]
}

export function isSafe(point: Point, map: MapId = FIELD_MAP): boolean {
  return getTile(point, map)?.safe ?? false
}

export function isWalkable(point: Point, map: MapId = FIELD_MAP): boolean {
  const tile = getTile(point, map)
  return !!tile && tile.ground !== 'water'
    && (!tile.feature || ['lantern', 'marker', 'torch', 'gate', 'stairsUp', 'stairsDown', 'hideout', 'manor'].includes(tile.feature))
}

export function isMonsterWalkable(point: Point, map: MapId = FIELD_MAP): boolean {
  return isWalkable(point, map) && !isSafe(point, map) && !exitAt(point, map)
}

export const DIRECTIONS = [
  { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: -1, y: 1 },
  { x: -1, y: 0 }, { x: -1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: -1 },
] as const

export function facing(from: Point, to: Point): number {
  const x = Math.sign(to.x - from.x)
  const y = Math.sign(to.y - from.y)
  return Math.max(0, DIRECTIONS.findIndex(direction => direction.x === x && direction.y === y))
}

export function distance(a: Point, b: Point): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
}

export function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y
}

export function areaName(map: MapId, point: Point, safe = isSafe(point, map)) {
  if (map !== FIELD_MAP) return MAPS[map].name
  if (safe) return TOWN_NAME
  const zone = fieldZone(point)
  return zone ? ZONE_BY_ID[zone].name : WILD_NAME
}
