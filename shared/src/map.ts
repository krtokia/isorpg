export interface Point { x: number; y: number }
export type Ground = 'grass' | 'path' | 'stone' | 'water' | 'mire'
export type Feature = 'cedar' | 'wall' | 'house' | 'hall' | 'rock' | 'lantern' | 'marker' | 'shrine'

export interface Tile {
  ground: Ground
  safe: boolean
  feature?: Feature
}

export const WORLD_NAME = '잔불의 변방'
export const TOWN_NAME = '솔등 마을'
export const WILD_NAME = '그늘숲'
export const BOSS_NAME = '먹빛 폐사지'
export const MAP_SIZE = 64
export const SPAWN: Point = { x: 31, y: 32 }
export const MERCHANT = { x: 33, y: 31, name: '솔등 상인 토담' }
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

function tileAt(x: number, y: number): Tile | undefined {
  return tiles[y]?.[x]
}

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

export function getTile(point: Point): Tile | undefined {
  return tileAt(point.x, point.y)
}

export function isSafe(point: Point): boolean {
  return getTile(point)?.safe ?? false
}

export function isWalkable(point: Point): boolean {
  const tile = getTile(point)
  return !!tile && tile.ground !== 'water'
    && (!tile.feature || tile.feature === 'lantern' || tile.feature === 'marker')
}

export function isMonsterWalkable(point: Point): boolean {
  return isWalkable(point) && !isSafe(point)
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
