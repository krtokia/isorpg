import type { Point } from './map.js'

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
} as const
export type ItemId = keyof typeof ITEMS
export type GearSlot = keyof typeof ENHANCEMENT
type ItemsOf<Filter> = { [Id in ItemId]: (typeof ITEMS)[Id] extends Filter ? Id : never }[ItemId]
export type WeaponId = ItemsOf<{ kind: 'gear'; slot: 'weapon' }>
export type GearId = ItemsOf<{ kind: 'gear' }>
export type ConsumableId = Exclude<ItemId, GearId>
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

interface MonsterSpec {
  name: string
  hp: number
  attack: number
  attackMs: number
  sight: number
  leash: number
  stepMs: number
  respawnMs: number
  xp: number
  gold: number
  weaponChance: number
  weapon: WeaponId
  bonusLoot: readonly [ItemId, number][]
}

export const MONSTERS = {
  mossling: { name: '이끼톨', hp: 25, attack: 4, attackMs: 1100, sight: 4, leash: 7,
    stepMs: 510, respawnMs: 10_000, xp: 18, gold: 5, weaponChance: 0.25, weapon: 'bronzeSplinter',
    bonusLoot: [['pineVest', .08], ['homeSeal', .07]] },
  thornback: { name: '가시멧발', hp: 49, attack: 8, attackMs: 950, sight: 5, leash: 9,
    stepMs: 380, respawnMs: 16_000, xp: 34, gold: 12, weaponChance: 0.55, weapon: 'briarEdge',
    bonusLoot: [['briarCoat', .18], ['homeSeal', .13], ['moonGleam', .04]] },
  cinderKnight: { name: '흑재 기사', hp: 148, attack: 17, attackMs: 840, sight: 6, leash: 10,
    stepMs: 320, respawnMs: 40_000, xp: 110, gold: 45, weaponChance: 1, weapon: 'duskBrand',
    bonusLoot: [['ashMail', .55], ['homeSeal', .35], ['moonGleam', 1]] },
} as const satisfies Record<string, MonsterSpec>

export type MonsterKind = keyof typeof MONSTERS

export const MONSTER_SPAWNS: readonly { kind: MonsterKind; at: Point }[] = [
  { kind: 'mossling', at: { x: 41, y: 32 } },
  { kind: 'mossling', at: { x: 42, y: 38 } },
  { kind: 'mossling', at: { x: 44, y: 30 } },
  { kind: 'mossling', at: { x: 48, y: 42 } },
  { kind: 'thornback', at: { x: 47, y: 34 } },
  { kind: 'thornback', at: { x: 49, y: 39 } },
  { kind: 'thornback', at: { x: 53, y: 36 } },
  { kind: 'cinderKnight', at: { x: 53, y: 27 } },
]

export function maxHp(level: number): number {
  return 52 + (level - 1) * 9
}

export function attackPower(level: number, weapon: WeaponId | Gear | null): number {
  const power = typeof weapon === 'string' ? ITEMS[weapon].power : weapon ? gearPower(weapon) : 0
  return 10 + (level - 1) * 2 + power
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

export function rollLoot(kind: MonsterKind, random: () => number): Loot[] {
  const spec = MONSTERS[kind]
  const item = random() < spec.weaponChance ? spec.weapon : 'emberTonic'
  const loot: Loot[] = [{ kind: 'gold', amount: spec.gold }, { kind: 'item', item, amount: 1 }]
  for (const [bonus, chance] of spec.bonusLoot) {
    if (random() < chance) loot.push({ kind: 'item', item: bonus, amount: 1 })
  }
  return loot
}
