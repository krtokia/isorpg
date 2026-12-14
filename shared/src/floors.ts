// Floor order is also the stair and waystone progression.
type Pattern = 'slam' | 'volley' | 'summon' | 'rage' | 'blink'
export const PATTERN_NAMES: Record<Pattern, string> = {
  slam: '내려치기', volley: '탄착', summon: '소환', rage: '광폭화', blink: '순간이동',
}

function floor<const M extends string, const B extends string, const N extends number>(
  depth: N, map: M, level: number, stats: number, rewards: number, prefix: string, color: string,
  boss: B, name: string, pattern: Pattern, hp: number, attack: number, defense: number, stepMs = 810,
) {
  return { depth, map, level, stats, rewards, prefix, color, boss, name, pattern, hp, attack, defense, stepMs,
    stone: `waystone${depth}` as const }
}

export const FLOORS = [
  floor(1, 'hollow', 10, 2.5, 2, '동굴', '#c4db84', 'poolCrown', '물웅덩이 여왕', 'slam', 4900, 74, 6, 710),
  floor(2, 'vault', 25, 5, 4, '검은', '#96e3df', 'vaultKnight', '심연의 흑기사', 'rage', 8650, 137, 15, 710),
  floor(3, 'grotto3', 30, 6, 5, '점판암', '#caa8fa', 'shaleGiant', '겹바위 거인', 'slam', 10800, 157, 16),
  floor(4, 'grotto4', 35, 7, 6, '백골', '#e8d3a4', 'ribWarden', '갈비뼈 파수꾼', 'summon', 11800, 173, 17),
  floor(5, 'grotto5', 39, 8, 7, '그늘', '#bf92dd', 'veilSpinner', '그늘 실잣는 이', 'blink', 12400, 183, 18),
  floor(6, 'grotto6', 43, 9, 8, '잿빛', '#ffac6b', 'kilnHeart', '가마불 심장', 'volley', 13300, 195, 19),
  floor(7, 'grotto7', 47, 10, 10, '서릿발', '#93deff', 'rimeWing', '서릿날개 비룡', 'volley', 13800, 201, 20),
  floor(8, 'grotto8', 51, 11, 12, '적철', '#f48479', 'ironStag', '쇠뿔 사슴왕', 'rage', 14300, 199, 21),
  floor(9, 'grotto9', 55, 12, 14, '흑수정', '#edb7fb', 'prismMoth', '수정가루 큰나방', 'summon', 14700, 194, 22, 680),
  floor(10, 'grotto10', 59, 13, 16, '심층', '#edcf7b', 'riftMaw', '단층의 큰아귀', 'blink', 15100, 225, 23),
] as const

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
