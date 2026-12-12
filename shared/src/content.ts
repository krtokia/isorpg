import { BOOKS, JOBS } from './skills.js'
import type { Job, SkillId } from './skills.js'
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
  ...BOOKS,
  dewInk: { kind: 'mana', name: '이슬먹물', icon: 'mana', restore: 30, buy: 5, sell: 1 },
  emberTonic: { kind: 'heal', name: '솔진 약수', icon: 'potion', heal: 24, buy: 3, sell: 1 },
  pinewind: { kind: 'speed', name: '솔바람 물약', icon: 'wind', buff: 'wind', buy: 6, sell: 2 },
  flintPulse: { kind: 'speed', name: '부싯결 물약', icon: 'spark', buff: 'spark', buy: 12, sell: 4 },
  moonGleam: { kind: 'speed', name: '달서리 비약', icon: 'gleam', buff: 'gleam', buy: null, sell: 18 },
  homeSeal: { kind: 'return', name: '솔등 길매듭', icon: 'return', buy: 10, sell: 3 },
  bladeScript: { kind: 'enhance', name: '칼잎 새김지', icon: 'bladeScript', slot: 'weapon', buy: 110, sell: 35 },
  coatScript: { kind: 'enhance', name: '겹솔 새김지', icon: 'coatScript', slot: 'armor', buy: 95, sell: 30 },
  bronzeSplinter: { kind: 'gear', slot: 'weapon', name: '불씨 단검', icon: 'blade', power: 4, buy: 22, sell: 7 },
  briarEdge: { kind: 'gear', slot: 'weapon', name: '가시결 도검', icon: 'blade', power: 6, buy: null, sell: 14 },
  duskBrand: { kind: 'gear', slot: 'weapon', name: '잔재검', icon: 'greatblade', power: 9, buy: null, sell: 32 },
  pineVest: { kind: 'gear', slot: 'armor', name: '솔껍질 덧옷', icon: 'vest', power: 2, buy: 25, sell: 8 },
  briarCoat: { kind: 'gear', slot: 'armor', name: '가시실 겹옷', icon: 'vest', power: 4, buy: null, sell: 15 },
  ashMail: { kind: 'gear', slot: 'armor', name: '먹재 비늘옷', icon: 'mail', power: 6, buy: null, sell: 28 },
  sootSaber: { kind: 'gear', slot: 'weapon', name: '그을결 칼', icon: 'blade', power: 13, buy: null, sell: 52 },
  basaltBrand: { kind: 'gear', slot: 'weapon', name: '먹돌 벼림검', icon: 'greatblade', power: 19, buy: null, sell: 84 },
  shaleCoat: { kind: 'gear', slot: 'armor', name: '잿층 겹갑', icon: 'mail', power: 10, buy: null, sell: 48 },
  basaltMantle: { kind: 'gear', slot: 'armor', name: '먹돌 판갑', icon: 'mail', power: 15, buy: null, sell: 76 },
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
  name: '이끼톨', shape: 'mossling', tone: 'field', hp: 25, attack: 4, defense: 0, attackMs: 1100, sight: 4,
  leash: 7, stepMs: 510, respawnMs: 10_000, xp: 18, gold: 10, goldChance: 1,
  loot: [['emberTonic', .25], ['bronzeSplinter', .0833], ['pineVest', .0267], ['homeSeal', .0233]],
} as const satisfies MonsterSpec

const thornback = {
  name: '가시멧발', shape: 'thornback', tone: 'field', hp: 49, attack: 8, defense: 0, attackMs: 950, sight: 5,
  leash: 9, stepMs: 380, respawnMs: 16_000, xp: 34, gold: 24, goldChance: 1,
  loot: [['emberTonic', .15], ['briarEdge', .1833], ['briarCoat', .06], ['homeSeal', .0433], ['moonGleam', .0133]],
} as const satisfies MonsterSpec

const cinderKnight = {
  name: '흑재 기사', shape: 'cinderKnight', tone: 'field', hp: 148, attack: 17, defense: 0, attackMs: 840,
  sight: 6, leash: 10, stepMs: 320, respawnMs: 40_000, xp: 110, gold: 90, goldChance: 1,
  loot: [['duskBrand', .3333], ['ashMail', .1833], ['homeSeal', .1167], ['moonGleam', .12],
    ['bladeScript', .04], ['coatScript', .04]],
} as const satisfies MonsterSpec

// The field keeps its original damage rules. Cave armor starts from these base values.
export const MONSTERS = {
  mossling, thornback, cinderKnight,
  sootMoss: { ...mossling, name: '그을이끼톨', tone: 'cave', defense: 1,
    loot: [['emberTonic', .23], ['homeSeal', .035], ['sootSaber', .06], ['shaleCoat', .04], ['coatScript', .008]] },
  shaleTusk: { ...thornback, name: '잿돌멧발', tone: 'cave', defense: 2,
    loot: [['emberTonic', .13], ['homeSeal', .055], ['sootSaber', .12], ['shaleCoat', .09],
      ['moonGleam', .022], ['bladeScript', .016], ['coatScript', .016], ['book_fault', .003], ['book_scatter', .003]] },
  flintMoss: { ...mossling, name: '먹돌이끼톨', tone: 'crypt', defense: 1,
    loot: [['emberTonic', .22], ['homeSeal', .045], ['basaltBrand', .05], ['basaltMantle', .035], ['coatScript', .014]] },
  basaltTusk: { ...thornback, name: '먹뿔멧발', tone: 'crypt', defense: 2,
    loot: [['emberTonic', .12], ['homeSeal', .065], ['basaltBrand', .11], ['basaltMantle', .08],
      ['moonGleam', .032], ['bladeScript', .024], ['coatScript', .024], ['book_fault', .006], ['book_scatter', .006]] },
  vaultKnight: { ...cinderKnight, name: '흑층 문지기', tone: 'crypt', defense: 3, respawnMs: 150_000, gold: 100,
    loot: [['basaltBrand', .39], ['basaltMantle', .245], ['homeSeal', .14], ['moonGleam', .17],
      ['bladeScript', .065], ['coatScript', .065], ['book_fault', .01], ['book_scatter', .01]] },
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

export function maxHp(level: number, job: Job = 'keeper'): number {
  return JOBS[job].hp + (level - 1) * JOBS[job].hpGrowth
}

export function maxMp(level: number, job: Job) {
  return JOBS[job].mp + (level - 1) * JOBS[job].mpGrowth
}

export function attackPower(level: number, weapon: WeaponId | Gear | null, job: Job = 'keeper'): number {
  const power = typeof weapon === 'string' ? ITEMS[weapon].power : weapon ? gearPower(weapon) : 0
  return JOBS[job].attack + Math.floor((level - 1) * JOBS[job].attackGrowth) + power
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

export function rollDamage(power: number, random: () => number): number {
  if (random() < 0.12) return 0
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
