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
export const BAG_SLOTS = 24
export const STACK_LIMIT = 99
export const BUFF_WARNING_MS = 30_000

export const SPEED_BUFFS = {
  wind: { step: 1.33, attack: 1.33, duration: 300_000 },
  spark: { step: 1, attack: 1.33, duration: 300_000 },
  gleam: { step: 1.15, attack: 1.15, duration: 180_000 },
} as const
export type BuffId = keyof typeof SPEED_BUFFS
export type BuffTimes = Partial<Record<BuffId, number>>

export const ENHANCEMENT = {
  weapon: { safe: 6, chances: [.50, .40, .33, .25, .20, .15, .10], bonus: 2 },
  armor: { safe: 4, chances: [.50, .40, .33, .25, .20, .15, .10], bonus: 1 },
} as const

export const ITEMS = {
  dewInk: { kind: 'mana', name: '마나 물약', icon: 'mana', restore: 30, buy: 5, sell: 1 },
  emberTonic: { kind: 'heal', name: '물약', icon: 'potion', heal: 24, buy: 3, sell: 1 },
  fineTonic: { kind: 'heal', name: '고급 물약', icon: 'finePotion', heal: 60, buy: 10, sell: 3 },
  royalTonic: { kind: 'heal', name: '최고급 물약', icon: 'royalPotion', heal: 120, buy: 32, sell: 8 },
  pinewind: { kind: 'speed', name: '신속 물약', icon: 'wind', buff: 'wind', buy: 6, sell: 2 },
  flintPulse: { job: 'keeper', kind: 'speed', name: '투지 물약', icon: 'spark', buff: 'spark', buy: 12, sell: 4 },
  moonGleam: { kind: 'speed', name: '질풍 비약', icon: 'gleam', buff: 'gleam', buy: null, sell: 18 },
  manaStone: { kind: 'material', name: '마력석', icon: 'stone', buy: 10, sell: 3 },
  morphScroll: { kind: 'morph', name: '변신 주문서', icon: 'morphScroll', buy: 120, sell: 30 },
  homeSeal: { kind: 'return', name: '귀환석', icon: 'return', buy: 10, sell: 3 },
  bladeScript: { kind: 'enhance', name: '무기 주문서', icon: 'bladeScript', slot: 'weapon', buy: 110, sell: 35 },
  coatScript: { kind: 'enhance', name: '방어구 주문서', icon: 'coatScript', slot: 'armor', buy: 95, sell: 30 },
  woodStaff: { kind: 'gear', slot: 'weapon', name: '나무 지팡이', icon: 'staff', power: 1, magic: 2, buy: 24, sell: 8 },
  mageStaff: { kind: 'gear', slot: 'weapon', name: '마법 지팡이', icon: 'staff', power: 4, magic: 5, buy: null, sell: 34 },
  crystalStaff: { kind: 'gear', slot: 'weapon', name: '수정 지팡이', icon: 'staff', power: 8, magic: 9, buy: null, sell: 84 },
  robe: { kind: 'gear', slot: 'armor', name: '로브', icon: 'robe', power: 1, mana: 4, buy: 26, sell: 8 },
  bronzeSplinter: { kind: 'gear', slot: 'weapon', name: '단검', icon: 'blade', power: 4, buy: 22, sell: 7 },
  briarEdge: { kind: 'gear', slot: 'weapon', name: '장검', icon: 'blade', power: 6, buy: null, sell: 14 },
  duskBrand: { kind: 'gear', slot: 'weapon', name: '대검', icon: 'greatblade', power: 9, buy: null, sell: 32 },
  pineVest: { kind: 'gear', slot: 'armor', name: '가죽갑옷', icon: 'vest', power: 2, buy: 25, sell: 8 },
  briarCoat: { kind: 'gear', slot: 'armor', name: '징박은 가죽갑옷', icon: 'vest', power: 4, buy: null, sell: 15 },
  ashMail: { kind: 'gear', slot: 'armor', name: '사슬갑옷', icon: 'mail', power: 6, buy: null, sell: 28 },
  sootSaber: { kind: 'gear', slot: 'weapon', name: '강철 장검', icon: 'blade', power: 13, buy: null, sell: 52 },
  basaltBrand: { kind: 'gear', slot: 'weapon', name: '흑철 대검', icon: 'greatblade', power: 19, buy: null, sell: 84 },
  shaleCoat: { kind: 'gear', slot: 'armor', name: '비늘갑옷', icon: 'mail', power: 10, buy: null, sell: 48 },
  basaltMantle: { kind: 'gear', slot: 'armor', name: '판금갑옷', icon: 'mail', power: 15, buy: null, sell: 76 },
  ...BOOKS,
} as const
export type ItemId = keyof typeof ITEMS
export type GearSlot = keyof typeof ENHANCEMENT
type ItemsOf<Filter> = { [Id in ItemId]: (typeof ITEMS)[Id] extends Filter ? Id : never }[ItemId]
export type WeaponId = ItemsOf<{ kind: 'gear'; slot: 'weapon' }>
export type GearId = ItemsOf<{ kind: 'gear' }>
export type ConsumableId = Exclude<ItemId, GearId>
export type Binding = ConsumableId | SkillId
export type ScrollId = ItemsOf<{ kind: 'enhance' }>
export type Inventory = Partial<Record<ItemId, number>>
export type Gear = { id: number; item: GearId; level: number }
export type Equipment = Record<GearSlot, Gear['id'] | null>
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

export function gearName(gear: Gear): string {
  return (gear.level ? `+${gear.level} ` : '') + ITEMS[gear.item].name
}

export function gearPower(gear: Gear): number {
  const { slot, power } = ITEMS[gear.item]
  return power + gear.level * ENHANCEMENT[slot].bonus
}

export function enhancementChance(slot: GearSlot, targetLevel: number): number {
  const { safe, chances } = ENHANCEMENT[slot]
  return targetLevel <= safe ? 1 : chances[Math.min(targetLevel - safe - 1, chances.length - 1)]
}

export function actionTimes(buffs: BuffTimes, now: number) {
  let stepMs = PLAYER_STEP_MS
  let attackMs = PLAYER_ATTACK_MS
  for (const buff of Object.keys(SPEED_BUFFS) as BuffId[]) {
    if ((buffs[buff] ?? 0) <= now) continue
    stepMs /= SPEED_BUFFS[buff].step
    attackMs /= SPEED_BUFFS[buff].attack
  }
  return { stepMs, attackMs }
}

export type MonsterShape = 'mossling' | 'thornback' | 'cinderKnight'

interface MonsterSpec {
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
  loot: readonly (readonly [ItemId, number])[]
}

const mossling = {
  name: '슬라임', shape: 'mossling', tone: 'field', hp: 25, attack: 4, defense: 0, attackMs: 1100, sight: 4,
  leash: 7, stepMs: 510, respawnMs: 10_000, xp: 18, gold: 10, goldChance: 1,
  loot: [['emberTonic', .25], ['bronzeSplinter', .0833], ['pineVest', .0267], ['homeSeal', .0233], ['manaStone', .012]],
} as const satisfies MonsterSpec

const thornback = {
  name: '멧돼지', shape: 'thornback', tone: 'field', hp: 49, attack: 8, defense: 0, attackMs: 950, sight: 5,
  leash: 9, stepMs: 380, respawnMs: 16_000, xp: 34, gold: 24, goldChance: 1,
  loot: [['emberTonic', .15], ['briarEdge', .1833], ['briarCoat', .06], ['homeSeal', .0433], ['moonGleam', .0133], ['morphScroll', .004]],
} as const satisfies MonsterSpec

const cinderKnight = {
  name: '흑기사', shape: 'cinderKnight', tone: 'field', hp: 148, attack: 17, defense: 0, attackMs: 840,
  sight: 6, leash: 10, stepMs: 320, respawnMs: 40_000, xp: 110, gold: 90, goldChance: 1,
  loot: [['duskBrand', .3333], ['ashMail', .1833], ['homeSeal', .1167], ['moonGleam', .12],
    ['bladeScript', .04], ['coatScript', .04], ['mageStaff', .12]],
} as const satisfies MonsterSpec

// The field keeps its original damage rules. Cave armor starts from these base values.
export const MONSTERS = {
  mossling, thornback, cinderKnight,
  sootMoss: { ...mossling, name: '동굴 슬라임', tone: 'cave', defense: 1,
    loot: [['emberTonic', .23], ['homeSeal', .035], ['sootSaber', .06], ['shaleCoat', .04], ['coatScript', .008], ['royalTonic', .025], ['manaStone', .018]] },
  shaleTusk: { ...thornback, name: '동굴 멧돼지', tone: 'cave', defense: 2,
    loot: [['emberTonic', .13], ['homeSeal', .055], ['sootSaber', .12], ['shaleCoat', .09],
      ['moonGleam', .022], ['bladeScript', .016], ['coatScript', .016], ['book_fault', .003], ['book_scatter', .003], ['royalTonic', .04]] },
  flintMoss: { ...mossling, name: '검은 슬라임', tone: 'crypt', hp: 110, defense: 1,
    loot: [['emberTonic', .22], ['homeSeal', .045], ['basaltBrand', .05], ['basaltMantle', .035], ['coatScript', .014], ['royalTonic', .045]] },
  basaltTusk: { ...thornback, name: '뿔멧돼지', tone: 'crypt', hp: 170, defense: 2,
    loot: [['emberTonic', .12], ['homeSeal', .065], ['basaltBrand', .11], ['basaltMantle', .08],
      ['moonGleam', .032], ['bladeScript', .024], ['coatScript', .024], ['book_fault', .006], ['book_scatter', .006], ['royalTonic', .07], ['crystalStaff', .035], ['morphScroll', .008]] },
  vaultKnight: { ...cinderKnight, name: '심연의 흑기사', tone: 'crypt', hp: 1650, attack: 23.6, stepMs: 590, defense: 3, respawnMs: 150_000, gold: 100,
    loot: [['basaltBrand', .39], ['basaltMantle', .245], ['homeSeal', .14], ['moonGleam', .17],
      ['bladeScript', .065], ['coatScript', .065], ['book_fault', .01], ['book_scatter', .01], ['royalTonic', .65], ['crystalStaff', .22]] },
} as const satisfies Record<string, MonsterSpec>

export type MonsterKind = keyof typeof MONSTERS

export function isBoss(kind: MonsterKind): boolean {
  return MONSTERS[kind].shape === 'cinderKnight'
}

const MONSTER_SPAWNS: readonly { kind: MonsterKind; at: Point }[] = [
  { kind: 'mossling', at: { x: 41, y: 32 } },
  { kind: 'mossling', at: { x: 42, y: 38 } },
  { kind: 'mossling', at: { x: 44, y: 30 } },
  { kind: 'mossling', at: { x: 48, y: 42 } },
  { kind: 'thornback', at: { x: 47, y: 34 } },
  { kind: 'thornback', at: { x: 49, y: 39 } },
  { kind: 'thornback', at: { x: 53, y: 36 } },
  { kind: 'cinderKnight', at: { x: 53, y: 27 } },
]

type Spawn = { kind: MonsterKind; at: Point }

function spawns(kind: MonsterKind, points: readonly [number, number][]): Spawn[] {
  return points.map(([x, y]) => ({ kind, at: { x, y } }))
}

export const MAP_COMBAT: Record<MapId, { stats: number; rewards: number; spawns: readonly Spawn[] }> = {
  field: { stats: 1, rewards: 1, spawns: MONSTER_SPAWNS },
  hollow: { stats: 2.5, rewards: 2, spawns: [
    ...spawns('sootMoss', [[9, 8], [9, 16], [19, 10], [17, 23], [31, 15], [32, 30]]),
    ...spawns('shaleTusk', [[8, 26], [20, 18], [21, 33], [31, 19], [37, 29]]),
  ] },
  vault: { stats: 5, rewards: 4, spawns: [
    ...spawns('flintMoss', [[8, 9], [15, 6], [19, 12], [10, 21], [26, 19], [34, 17]]),
    ...spawns('basaltTusk', [[13, 12], [6, 22], [19, 24], [28, 28], [32, 12]]),
    ...spawns('vaultKnight', [[35, 33]]),
  ] },
}

export function monsterStats(kind: MonsterKind, map: MapId) {
  const spec = MONSTERS[kind]
  const { stats, rewards } = MAP_COMBAT[map]
  return { ...spec, hp: Math.round(spec.hp * stats), attack: Math.round(spec.attack * stats),
    defense: Math.round(spec.defense * stats), xp: spec.xp * rewards, gold: spec.gold * rewards }
}

export function xpNeeded(level: number): number {
  return 30 + (level - 1) * 22
}

export function gainXp(level: number, xp: number, amount: number): { level: number; xp: number } {
  xp += amount
  while (xp >= xpNeeded(level)) {
    xp -= xpNeeded(level)
    level++
  }
  return { level, xp }
}

export function deathXpLoss(xp: number): number {
  return xp > 0 ? Math.max(1, Math.floor(xp * 0.12)) : 0
}

export function rollDamage(power: number, random: () => number, missChance = .12): number {
  if (random() < missChance) return 0
  return Math.max(1, power + Math.floor(random() * 5) - 2)
}

export function rollLoot(kind: MonsterKind, random: () => number, map: MapId = 'field'): Loot[] {
  const { gold, goldChance, loot: items } = monsterStats(kind, map)
  const loot: Loot[] = []
  // A guaranteed reward skips the probability roll.
  if (goldChance === 1 || random() < goldChance) loot.push({ kind: 'gold', amount: gold })
  for (const [item, chance] of items) {
    if (random() < chance) loot.push({ kind: 'item', item, amount: 1 })
  }
  return loot
}
