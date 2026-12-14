import { COMBAT } from './combat.js'
import type { Race } from './combat.js'
import type { MonsterSize } from './melee.js'
import { dungeonFloor, FLOORS, floorTable } from './floors.js'
import type { DungeonBoss, Floor } from './floors.js'
import { TROPHIES } from './boss-gear.js'
import { floorPoint } from './map.js'
import { GEAR_ITEMS } from './gear.js'
import type { GearId } from './gear.js'
export * from './gear.js'
import { BOOKS } from './skills.js'
import type { SkillId } from './skills.js'
import type { MapId, Point } from './map.js'

export const TICK_MS = 100
export const PLAYER_STEP_MS = 250
export const PLAYER_ATTACK_MS = 760
export const DROP_LIFETIME_MS = 45_000
export const POTION_COOLDOWN_MS = 950
export const RETURN_CAST_MS = 800
export const QUICKBAR_SIZE = 10
export const BAG_SLOTS = 40
export const STACK_LIMIT = 99
export const BUFF_WARNING_MS = 30_000

export const SPEED_BUFFS = {
  wind: { step: 1.33, attack: 1.33, duration: 300_000 },
  spark: { step: 1, attack: 1.33, duration: 300_000 },
  gleam: { step: 1.15, attack: 1.15, duration: 180_000 },
} as const
export const BUFFS = { ...SPEED_BUFFS, poison: { duration: COMBAT.poisonDuration }, experience: { duration: 600_000 } } as const
export type BuffId = keyof typeof BUFFS
export type BuffTimes = Partial<Record<BuffId, number>>

const WAYSTONES = floorTable(FLOORS.map(f => [f.stone, {
  kind: 'waystone', name: `${f.depth}층 이동석`, icon: f.stone, destination: f.map,
  buy: f.depth === 1 ? 8 : null, sell: 2,
} as const] as const))

export const ITEMS = {
  ...WAYSTONES,
  dewInk: { kind: 'mana', name: '마나 물약', icon: 'mana', restore: 30, buy: 5, sell: 1 },
  emberTonic: { kind: 'heal', name: '물약', icon: 'potion', heal: 24, buy: 3, sell: 1 },
  fineTonic: { kind: 'heal', name: '고급 물약', icon: 'finePotion', heal: 60, buy: 10, sell: 3 },
  royalTonic: { kind: 'heal', name: '최고급 물약', icon: 'royalPotion', heal: 120, buy: 32, sell: 8 },
  pinewind: { kind: 'speed', name: '신속 물약', icon: 'wind', buff: 'wind', buy: 6, sell: 2 },
  flintPulse: { job: 'keeper', kind: 'speed', name: '투지 물약', icon: 'spark', buff: 'spark', buy: 12, sell: 4 },
  moonGleam: { kind: 'speed', name: '질풍 비약', icon: 'gleam', buff: 'gleam', buy: null, sell: 18 },
  experiencePotion: { kind: 'experience', name: '경험치 물약', icon: 'experience', buff: 'experience', buy: null, sell: 25 },
  manaStone: { kind: 'material', name: '마력석', icon: 'stone', buy: 10, sell: 3 },
  morphScroll: { kind: 'morph', name: '변신 주문서', icon: 'morphScroll', buy: 120, sell: 30 },
  homeSeal: { kind: 'return', name: '귀환석', icon: 'return', buy: 10, sell: 3 },
  bladeScript: { kind: 'enhance', name: '무기 주문서', icon: 'bladeScript', slot: 'weapon', buy: 110, sell: 35 },
  coatScript: { kind: 'enhance', name: '방어구 주문서', icon: 'coatScript', slot: 'armor', buy: 95, sell: 30 },
  ...GEAR_ITEMS,
  ...BOOKS,
} as const
export type ItemId = keyof typeof ITEMS
type ItemsOf<Filter> = { [Id in ItemId]: (typeof ITEMS)[Id] extends Filter ? Id : never }[ItemId]
export type WeaponId = ItemsOf<{ kind: 'gear'; slot: 'weapon' }>
export type ConsumableId = Exclude<ItemId, GearId>
export type Binding = ConsumableId | SkillId
export type ScrollId = ItemsOf<{ kind: 'enhance' }>
export type Inventory = Partial<Record<ItemId, number>>
export type Loot = { kind: 'gold'; amount: number } | { kind: 'item'; item: ItemId; amount: number }
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[]
export const HEAL_ITEMS = ['emberTonic', 'fineTonic', 'royalTonic'] as const
export const BUFF_ITEMS = ['pinewind', 'flintPulse', 'moonGleam'] as const
export const QUICKBAR_KEYS = '1234567890'

export function isGear(item: ItemId): item is GearId {
  return ITEMS[item].kind === 'gear'
}

export function isScroll(item: ItemId): item is ScrollId {
  return ITEMS[item].kind === 'enhance'
}

export function actionTimes(buffs: BuffTimes, now: number) {
  let stepMs = PLAYER_STEP_MS
  let attackMs = PLAYER_ATTACK_MS
  for (const buff of Object.keys(SPEED_BUFFS) as (keyof typeof SPEED_BUFFS)[]) {
    if ((buffs[buff] ?? 0) <= now) continue
    stepMs /= SPEED_BUFFS[buff].step
    attackMs /= SPEED_BUFFS[buff].attack
  }
  return { stepMs, attackMs }
}

export type MonsterShape = 'mossling' | 'thornback' | 'cinderKnight' | 'caveBat' | 'silkSpider' | 'stoneBear'
  | 'skeletonSoldier' | 'skeletonKnight' | 'poisonToad' | 'darkCaster'

interface MonsterSpec {
  race: Race
  size: MonsterSize
  slowMs?: number
  name: string
  shape: MonsterShape
  tone: 'field' | 'cave' | 'crypt'
  hp: number
  attack: number
  defense: number
  attackMs: number
  sight: number
  leash: number
  stepMs: number
  respawnMs: number
  xp: number
  gold: number
  goldChance: number
  loot: readonly (readonly [ItemId, number, (readonly GearId[])?])[]
}

// When a shared gear roll succeeds, keep the original on its lower half and split
// its upper half equally. Each roll still occupies at most one bag slot.
const leatherDrops = ['leatherHelm', 'leatherGloves', 'leatherGreaves', 'leatherBoots'] as const
const chainDrops = ['chainHelm', 'chainGloves', 'chainGreaves', 'chainBoots'] as const
const fieldAccessories = ['vitalBelt', 'manaNecklace', 'guardEarring', 'agilityRing'] as const
const plateDrops = ['plateHelm', 'plateGloves', 'plateGreaves', 'plateBoots'] as const
const deepAccessories = ['recoveryBelt', 'springNecklace', 'sageEarring', 'magicRing', 'mightRing'] as const

const shallowGear = [...fieldAccessories, 'steelKnife', 'broadSword', 'quarryBlade', 'ironShield'] as const
const deepGear = [...deepAccessories, 'obsidianKnife', 'huntSword', 'towerShield'] as const

const mossling = {
  name: '슬라임', race: 'slime', size: 'small', shape: 'mossling', tone: 'field', hp: 25, attack: 4, defense: 0, attackMs: 1100, sight: 4,
  leash: 7, stepMs: 510, respawnMs: 10_000, xp: 18, gold: 10, goldChance: 1,
  loot: [['emberTonic', .25], ['bronzeSplinter', .0833], ['pineVest', .0267, leatherDrops], ['homeSeal', .0233], ['manaStone', .012]],
} as const satisfies MonsterSpec

const thornback = {
  name: '멧돼지', race: 'beast', size: 'large', shape: 'thornback', tone: 'field', hp: 49, attack: 10, defense: 0, attackMs: 950, sight: 5,
  leash: 9, stepMs: 380, respawnMs: 16_000, xp: 34, gold: 24, goldChance: 1,
  loot: [['emberTonic', .15], ['briarEdge', .1833, ['trailKnife', 'brushSword', 'woodShield']], ['briarCoat', .06, chainDrops], ['homeSeal', .0433], ['moonGleam', .0133], ['morphScroll', .004]],
} as const satisfies MonsterSpec

const cinderKnight = {
  name: '흑기사', race: 'undead', size: 'large', shape: 'cinderKnight', tone: 'field', hp: 148, attack: 22, defense: 0, attackMs: 840,
  sight: 6, leash: 10, stepMs: 320, respawnMs: 40_000, xp: 110, gold: 90, goldChance: 1,
  loot: [['duskBrand', .3333], ['ashMail', .1833, fieldAccessories], ['homeSeal', .1167], ['moonGleam', .12],
    ['bladeScript', .04], ['coatScript', .04], ['mageStaff', .12]],
} as const satisfies MonsterSpec

// The field keeps its original damage rules. Cave armor starts from these base values.
const commonMonsters = {
  mossling, thornback, cinderKnight,
  sootMoss: { ...mossling, name: '동굴 슬라임', tone: 'cave', defense: 1,
    loot: [['emberTonic', .23], ['homeSeal', .035], ['sootSaber', .06, shallowGear], ['shaleCoat', .04, chainDrops], ['coatScript', .008], ['royalTonic', .025], ['manaStone', .018]] },
  shaleTusk: { ...thornback, name: '동굴 멧돼지', tone: 'cave', attack: 9.6, defense: 2,
    loot: [['emberTonic', .13], ['homeSeal', .055], ['sootSaber', .12, shallowGear], ['shaleCoat', .09, chainDrops],
      ['moonGleam', .022], ['bladeScript', .016], ['coatScript', .016], ['book_fault', .003], ['book_scatter', .003], ['royalTonic', .04]] },
  flintMoss: { ...mossling, name: '검은 슬라임', tone: 'crypt', hp: 130, defense: 1,
    loot: [['emberTonic', .22], ['homeSeal', .045], ['basaltBrand', .05, deepGear], ['basaltMantle', .035, plateDrops], ['coatScript', .014], ['royalTonic', .045]] },
  basaltTusk: { ...thornback, name: '뿔멧돼지', tone: 'crypt', hp: 180, attack: 11.6, defense: 2,
    loot: [['emberTonic', .12], ['homeSeal', .065], ['basaltBrand', .11, deepGear], ['basaltMantle', .08, plateDrops],
      ['moonGleam', .032], ['bladeScript', .024], ['coatScript', .024], ['book_fault', .006], ['book_scatter', .006], ['royalTonic', .07], ['crystalStaff', .035], ['morphScroll', .008]] },
} as const satisfies Record<string, MonsterSpec>

const bossLoot = [['basaltBrand', .39, deepGear], ['basaltMantle', .245, plateDrops], ['homeSeal', .14], ['moonGleam', .17],
      ['bladeScript', .065], ['coatScript', .065], ['book_fault', .01], ['book_scatter', .01], ['royalTonic', .65], ['crystalStaff', .22]] as const satisfies MonsterSpec['loot']

const bossRaces = {
  poolCrown: 'slime', vaultKnight: 'undead', shaleGiant: 'construct', ribWarden: 'undead', veilSpinner: 'poison',
  kilnHeart: 'construct', rimeWing: 'beast', ironStag: 'beast', prismMoth: 'beast', riftMaw: 'beast',
} as const satisfies Record<DungeonBoss, Race>

function bossSpec(f: Floor): MonsterSpec {
  return { ...cinderKnight, name: f.name, race: bossRaces[f.boss], tone: f.depth === 1 ? 'cave' : 'crypt',
    hp: f.hp / f.stats, attack: f.attack / f.stats, defense: f.defense / f.stats,
    stepMs: f.stepMs, respawnMs: (105 + (f.depth - 1) * 45) * 1000, gold: 100,
    loot: f.depth === 1 ? commonMonsters.shaleTusk.loot : bossLoot }
}
// Wildlife inherits the local slime or boar tier according to its size.
const wildlife = {
  skeletonSoldier: { ...mossling, name: '해골 병사', shape: 'skeletonSoldier', race: 'undead' },
  skeletonKnight: { ...thornback, name: '해골 기사', shape: 'skeletonKnight', race: 'undead' },
  poisonToad: { ...mossling, name: '독두꺼비', shape: 'poisonToad', race: 'poison' },
  darkCaster: { ...mossling, name: '어둠 술사', shape: 'darkCaster', race: 'caster' },
  caveBat: { ...mossling, name: '갈색 박쥐', race: 'beast', shape: 'caveBat', stepMs: 260 },
  silkSpider: { ...mossling, name: '실거미', race: 'poison', shape: 'silkSpider', slowMs: 1200 },
  stoneBear: { ...thornback, name: '바위 곰', shape: 'stoneBear', stepMs: 540, defense: 3 },
} as const satisfies Record<string, MonsterSpec>

export const MONSTERS = {
  ...wildlife,
  ...commonMonsters, ...floorTable(FLOORS.map(f => [f.boss, bossSpec(f)] as const)),
}

export type MonsterKind = keyof typeof MONSTERS

export function isBoss(kind: MonsterKind): boolean {
  return kind === 'cinderKnight' || isDungeonBoss(kind)
}

export function isDungeonBoss(kind: MonsterKind): kind is DungeonBoss {
  return Object.hasOwn(TROPHIES, kind)
}

export function monsterName(kind: MonsterKind, map: MapId) {
  const f = dungeonFloor(map)
  if (f && f.depth > 2) {
    if (kind === 'flintMoss') return f.prefix + ' 슬라임'
    if (kind === 'basaltTusk') return f.prefix + ' 멧돼지'
  }
  return MONSTERS[kind].name
}

const MONSTER_SPAWNS: readonly { kind: MonsterKind; at: Point }[] = [
  { kind: 'mossling', at: { x: 41, y: 32 } },
  { kind: 'caveBat', at: { x: 42, y: 38 } },
  { kind: 'silkSpider', at: { x: 44, y: 30 } },
  { kind: 'mossling', at: { x: 48, y: 42 } },
  { kind: 'thornback', at: { x: 47, y: 34 } },
  { kind: 'stoneBear', at: { x: 49, y: 39 } },
  { kind: 'thornback', at: { x: 53, y: 36 } },
  { kind: 'cinderKnight', at: { x: 53, y: 27 } },
]

type Spawn = { kind: MonsterKind; at: Point }

function spawns(kind: MonsterKind, points: readonly [number, number][]): Spawn[] {
  return points.map(([x, y]) => ({ kind, at: { x, y } }))
}

function floorSpawns(f: Floor) {
  const small: MonsterKind = f.depth === 2 ? 'poisonToad' : f.depth === 3 ? 'skeletonSoldier'
    : f.depth === 4 || f.depth === 8 ? 'darkCaster' : 'flintMoss'
  const large: MonsterKind = f.depth === 6 ? 'skeletonKnight' : 'basaltTusk'
  const mobs = f.depth === 1 ? [
    ...spawns('sootMoss', [[9, 8], [9, 16]]), ...spawns('silkSpider', [[19, 10]]), ...spawns('caveBat', [[17, 23]]),
    ...spawns('sootMoss', [[31, 15], [32, 30]]), ...spawns('shaleTusk', [[8, 26], [20, 18]]),
    ...spawns('stoneBear', [[21, 33]]), ...spawns('shaleTusk', [[31, 19], [37, 29]]),
  ] : [
    ...spawns('flintMoss', [[8, 9]]), ...spawns(small, [[15, 6]]), ...spawns('silkSpider', [[19, 12]]), ...spawns('caveBat', [[10, 21]]),
    ...spawns(small, [[26, 19]]), ...spawns('flintMoss', [[34, 17]]), ...spawns('basaltTusk', [[13, 12]]), ...spawns(large, [[6, 22]]),
    ...spawns('stoneBear', [[19, 24]]), ...spawns('basaltTusk', [f.depth === 2 ? [28, 28] : [19, 29], [32, 12]]),
  ]
  mobs.push({ kind: f.boss, at: { x: 35, y: 33 } })
  return mobs.map(({ kind, at }) => ({ kind, at: floorPoint(f, at.x, at.y) }))
}

export const MAP_COMBAT: Record<MapId, { stats: number; rewards: number; spawns: readonly Spawn[] }> = {
  field: { stats: 1, rewards: 1, spawns: MONSTER_SPAWNS },
  ...floorTable(FLOORS.map(f => [f.map, { stats: f.stats, rewards: f.rewards, spawns: floorSpawns(f) }] as const)),
}

export function monsterStats(kind: MonsterKind, map: MapId) {
  const spec: MonsterSpec = MONSTERS[kind]
  let habitat = spec
  const floor = dungeonFloor(map)
  if (floor && Object.hasOwn(wildlife, kind)) {
    const large = spec.size === 'large'
    habitat = floor.depth === 1 ? (large ? commonMonsters.shaleTusk : commonMonsters.sootMoss)
      : (large ? commonMonsters.basaltTusk : commonMonsters.flintMoss)
  }
  const { stats, rewards } = MAP_COMBAT[map]
  return { ...spec, loot: habitat.loot, hp: Math.round(habitat.hp * stats), attack: Math.round(habitat.attack * stats),
    defense: Math.round((habitat.defense + (habitat !== spec ? spec.defense : 0)) * stats),
    xp: habitat.xp * rewards, gold: habitat.gold * rewards }
}

export const LEVEL_CAP = 60

export function legacyXpNeeded(level: number): number {
  return 30 + (level - 1) * 22 + Math.max(0, level - 37) ** 2 * 8
}

export function xpNeeded(level: number): number {
  const n = Math.min(level, 38) - 1
  return (30 + 24 * n + 5 * n ** 2) * 2 ** Math.max(0, Math.min(level, LEVEL_CAP - 1) - 38)
}

const compactXp = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 2 })
export function formatXp(xp: number) {
  return compactXp.format(xp)
}

export function gainXp(level: number, xp: number, amount: number): { level: number; xp: number } {
  if (level >= LEVEL_CAP) return { level: LEVEL_CAP, xp: 0 }
  xp += amount
  while (level < LEVEL_CAP && xp >= xpNeeded(level)) {
    xp -= xpNeeded(level)
    level++
  }
  return { level, xp: level >= LEVEL_CAP ? 0 : xp }
}

export function deathXpLoss(xp: number): number {
  return xp > 0 ? Math.max(1, Math.floor(xp * 0.12)) : 0
}

export function rollDamage(power: number, random: () => number, missChance = .12): number {
  if (random() < missChance) return 0
  return Math.max(1, power + Math.floor(random() * 5) - 2)
}

export function experiencePotionChance(kind: MonsterKind, map: MapId) {
  const depth = dungeonFloor(map)?.depth ?? 0
  return isBoss(kind) ? .01 + .008 * depth : .0003 + .0003 * depth
}

const upperShallow = ['mithrilKnife', 'gladius', 'rapier', 'manaRobe', 'crystalOrb'] as const
const upperDeep = ['damascus', 'zweihander', 'morningStar', 'silverAxe', 'abyssKnife'] as const

export function rollLoot(kind: MonsterKind, random: () => number, map: MapId = 'field'): Loot[] {
  const { gold, goldChance, loot: items } = monsterStats(kind, map)
  const floor = dungeonFloor(map)
  const loot: Loot[] = []
  // A guaranteed reward skips the probability roll.
  if (goldChance === 1 || random() < goldChance) loot.push({ kind: 'gold', amount: gold })
  for (const [item, chance, alternatives] of items as MonsterSpec['loot']) {
    const roll = random()
    if (roll < chance) {
      const fraction = roll / chance
      let pool: readonly GearId[] | undefined = alternatives
      if (floor && pool && (item === 'sootSaber' || item === 'basaltBrand')) {
        pool = [...pool, ...(floor.depth <= 4 ? upperShallow : upperDeep)]
      }
      const chosen = pool && fraction >= .5 ? pool[Math.floor((fraction * 2 - 1) * pool.length)] : item
      loot.push({ kind: 'item', item: chosen, amount: 1 })
    }
  }
  if (floor) {
    const boss = kind === floor.boss
    const next = FLOORS.at(floor.depth)
    if (random() < (boss ? (next ? .15 : .85) : .018)) loot.push({ kind: 'item', item: floor.stone, amount: 1 })
    if (next && random() < (boss ? .85 : .009)) loot.push({ kind: 'item', item: next.stone, amount: 1 })
    if (boss) {
      const roll = random()
      if (roll < .24) loot.push({ kind: 'item', item: TROPHIES[floor.boss][Math.floor(roll / .08)], amount: 1 })
    }
  }
  if (random() < experiencePotionChance(kind, map)) loot.push({ kind: 'item', item: 'experiencePotion', amount: 1 })
  return loot
}
