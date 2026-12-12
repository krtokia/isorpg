import type { Point } from './map.js'

export const TICK_MS = 100
export const PLAYER_STEP_MS = 250
export const PLAYER_ATTACK_MS = 760
export const DROP_LIFETIME_MS = 45_000
export const POTION_COOLDOWN_MS = 950

export const ITEMS = {
  emberTonic: { name: '솔진 약수', icon: 'potion', description: 'HP 24 회복', heal: 24 },
  bronzeSplinter: { name: '불씨 단검', icon: 'blade', description: '공격력 +4', attack: 4 },
  duskBrand: { name: '잔재검', icon: 'greatblade', description: '공격력 +9', attack: 9 },
} as const
export type ItemId = keyof typeof ITEMS
export type WeaponId = Exclude<ItemId, 'emberTonic'>
export type Inventory = Partial<Record<ItemId, number>>
export type Loot = { kind: 'gold'; amount: number } | { kind: 'item'; item: ItemId; amount: number }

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
}

export const MONSTERS = {
  mossling: { name: '이끼톨', hp: 25, attack: 4, attackMs: 1100, sight: 4, leash: 7,
    stepMs: 510, respawnMs: 10_000, xp: 18, gold: 5, weaponChance: 0.25, weapon: 'bronzeSplinter' },
  thornback: { name: '가시멧발', hp: 49, attack: 8, attackMs: 950, sight: 5, leash: 9,
    stepMs: 380, respawnMs: 16_000, xp: 34, gold: 12, weaponChance: 0.55, weapon: 'bronzeSplinter' },
  cinderKnight: { name: '흑재 기사', hp: 148, attack: 17, attackMs: 840, sight: 6, leash: 10,
    stepMs: 320, respawnMs: 40_000, xp: 110, gold: 45, weaponChance: 1, weapon: 'duskBrand' },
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

export function attackPower(level: number, weapon: WeaponId | null): number {
  return 10 + (level - 1) * 2 + (weapon ? ITEMS[weapon].attack : 0)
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
  return [{ kind: 'gold', amount: spec.gold }, { kind: 'item', item, amount: 1 }]
}
