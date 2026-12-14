import { MAP_NAMES } from './generated/tables.js'
import { FLOORS, floorTable } from './floors.js'
import type { DungeonMap, Floor } from './floors.js'

export interface Point { x: number; y: number }
export type Ground = 'grass' | 'path' | 'stone' | 'water' | 'mire' | 'cave' | 'crypt'
export type Feature = 'cedar' | 'wall' | 'house' | 'hall' | 'rock' | 'lantern' | 'marker' | 'shrine' | 'torch' | 'gate' | 'stairsUp' | 'stairsDown'

export interface Tile {
  ground: Ground
  safe: boolean
  feature?: Feature
}

export const WORLD_NAME = '잔불의 변방'
export const TOWN_NAME = '변방 마을'
export const WILD_NAME = '마을 앞 숲'
export const BOSS_NAME = '숲속 폐허'
export const MAP_SIZE = 64
export const SPAWN: Point = { x: 31, y: 32 }
export const MERCHANT = { x: 33, y: 31, name: '상인' }
export const MAP_SEED = 2759

export function tileNoise(x: number, y: number, salt = 0): number {
  let hash = Math.imul(x + MAP_SEED + salt * 89, 374761393) ^ Math.imul(y - MAP_SEED, 668265263)
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177)
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
}

const tiles: Tile[][] = Array.from({ length: MAP_SIZE }, (_, y) =>
  Array.from({ length: MAP_SIZE }, (_, x) => {
    const safe = x >= 25 && x <= 36 && y >= 26 && y <= 38
    const lake = ((x - 20) / 6) ** 2 + ((y - 33) / 10) ** 2 < 1 + tileNoise(x, y) * 0.16
      || ((x - 36) / 8) ** 2 + ((y - 47) / 5) ** 2 < 1 + tileNoise(x, y) * 0.14
    const bossClearing = ((x - 53) / 6) ** 2 + ((y - 27) / 5) ** 2 < 1
    return { ground: safe ? 'stone' : lake ? 'water' : bossClearing ? 'mire' : 'grass', safe }
  }),
)

function ground(x: number, y: number, kind: Ground) {
  tiles[y][x].ground = kind
}

function place(feature: Feature, points: readonly (readonly [number, number])[]) {
  for (const [x, y] of points) tiles[y][x].feature = feature
}

// The road leaves the town through its east gate and forks toward the ruins.
for (let x = 33; x <= 52; x++) {
  const y = x <= 46 ? 32 : 32 - Math.floor((x - 46) / 2)
  for (let offset = 0; offset <= 1; offset++) {
    if (!tiles[y + offset][x].safe) ground(x, y + offset, 'path')
  }
}
for (let y = 33; y <= 43; y++) {
  const x = 44 + Math.floor((y - 33) / 3)
  ground(x, y, 'path')
  ground(x + 1, y, 'path')
}
for (let y = 26; y <= 38; y++) {
  if (y !== 32 && y !== 33) place('wall', [[36, y]])
}
for (let x = 25; x < 36; x++) {
  if (x !== 28) place('wall', [[x, 26]])
}
place('hall', [[27, 29]])
place('house', [[30, 28], [33, 29], [27, 36], [32, 37]])
place('shrine', [[28, 34], [53, 24]])
place('lantern', [[30, 31], [30, 34], [35, 31], [35, 34], [39, 31], [44, 34], [49, 29], [52, 28]])
place('marker', [[38, 33], [48, 33]])
place('rock', [[39, 29], [41, 35], [43, 29], [47, 36], [48, 27], [51, 25], [54, 25], [55, 29], [50, 38], [44, 39]])
place('cedar', [[26, 31], [29, 36], [34, 36], [37, 28], [37, 30], [38, 35], [40, 28], [41, 30], [42, 35], [42, 37], [45, 29], [46, 35], [47, 30], [49, 35], [50, 26], [55, 32]])

for (let y = 0; y < MAP_SIZE; y++) {
  for (let x = 0; x < MAP_SIZE; x++) {
    const tile = tiles[y][x]
    if (tile.ground !== 'grass' || tile.safe || tile.feature) continue
    const closeToRoad = Math.abs(y - 32) < 4 && x >= 37 && x <= 52
    const border = x === 0 || y === 0 || x === MAP_SIZE - 1 || y === MAP_SIZE - 1
    if (border || tileNoise(x, y, 1) < (closeToRoad ? 0.025 : 0.16)) tile.feature = 'cedar'
  }
}

export const FIELD_MAP = 'field'
export type MapId = 'field' | DungeonMap

interface Exit {
  at: Point
  to: MapId
  arrival: Point
  name: string
  feature: 'gate' | 'stairsUp' | 'stairsDown'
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
    arrival: previous ? descent(previous, true) : { x: 56, y: 25 },
    name: previous ? `${depth - 1}층 계단` : '마을 앞 숲으로', feature: 'stairsUp',
  }]
  if (next) exits.push({ at: descent(floor), to: next.map, arrival: floorEntrance(next),
    name: `${depth + 1}층 계단`, feature: 'stairsDown' })
  return { name: MAP_NAMES[floor.map], size: DUNGEON_SIZE, ground, exits }
}

export const MAPS: Record<MapId, MapSpec> = {
  field: {
    name: WORLD_NAME, size: MAP_SIZE, ground: tiles,
    exits: [{ at: { x: 57, y: 25 }, to: 'hollow', arrival: floorEntrance(FLOORS[0]), name: '바위 동굴 입구', feature: 'gate' }],
  },
  ...floorTable(FLOORS.map(f => [f.map, floorMap(f)] as const)),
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

export function getTile(point: Point, map: MapId = FIELD_MAP): Tile | undefined {
  return MAPS[map].ground[point.y]?.[point.x]
}

export function isSafe(point: Point, map: MapId = FIELD_MAP): boolean {
  return getTile(point, map)?.safe ?? false
}

export function isWalkable(point: Point, map: MapId = FIELD_MAP): boolean {
  const tile = getTile(point, map)
  return !!tile && tile.ground !== 'water'
    && (!tile.feature || ['lantern', 'marker', 'torch', 'gate', 'stairsUp', 'stairsDown'].includes(tile.feature))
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
  return point.x >= 50 && point.y < 31 ? BOSS_NAME : WILD_NAME
}
