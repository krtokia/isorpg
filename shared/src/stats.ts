import { actionTimes, gearPower, ITEMS } from './content.js'
import type { BuffTimes, Equipment, Gear } from './content.js'
import { SKILLS } from './skills.js'
import type { Job, SkillId } from './skills.js'

export const STAT_NAMES = { strength: '힘', agility: '민첩', vitality: '체력', magic: '마력', mana: '마나' } as const
export type Stat = keyof typeof STAT_NAMES
export type Stats = Record<Stat, number>
export const STAT_KEYS = Object.keys(STAT_NAMES) as Stat[]
export const BASE_STATS: Record<Job, Stats> = {
  keeper: { strength: 6, agility: 4, vitality: 8, magic: 2, mana: 3 },
  weaver: { strength: 2, agility: 5, vitality: 4, magic: 6, mana: 8 },
}
export const REGEN_MS = 2000
export const noAllocation = (): Stats => ({ strength: 0, agility: 0, vitality: 0, magic: 0, mana: 0 })
export function pointsLeft(level: number, allocated: Stats) {
  return level - 1 - STAT_KEYS.reduce((sum, key) => sum + allocated[key], 0)
}
export function resetPrice(level: number, freeReset: boolean) {
  return level <= 10 || freeReset ? 0 : 50 * level
}
export function effective(raw: number) {
  return Math.min(raw, 15) + Math.min(Math.max(0, raw - 15), 15) / 2 + Math.max(0, raw - 30) / 4
}

const growth = { keeper: { hp: 9, mp: 3, defense: .9 }, weaver: { hp: 6, mp: 6, defense: .35 } }
export function maxHp(level: number, job: Job = 'keeper', vitality = BASE_STATS[job].vitality) {
  return Math.floor((job === 'keeper' ? 20 : 22) + 4 * effective(vitality) + (level - 1) * growth[job].hp)
}
export function maxMp(level: number, job: Job, mana = BASE_STATS[job].mana) {
  return Math.floor((job === 'keeper' ? 16 : 22) + 4 * effective(mana) + (level - 1) * growth[job].mp)
}

interface Character {
  job: Job
  level: number
  allocated: Stats
  gear: Gear[]
  equipped: Equipment
  buffUntil?: BuffTimes
  wards?: Partial<Record<SkillId, number>>
}

export function deriveStats(player: Character, now = 0) {
  const { job, level, allocated, gear, equipped } = player
  const stats = { ...BASE_STATS[job] }
  for (const key of STAT_KEYS) stats[key] += allocated[key]
  const weapon = gear.find(entry => entry.id === equipped.weapon)
  const armor = gear.find(entry => entry.id === equipped.armor)
  const weaponSpec = weapon && ITEMS[weapon.item]
  const armorSpec = armor && ITEMS[armor.item]
  if (weaponSpec && 'magic' in weaponSpec) stats.magic += weaponSpec.magic
  if (armorSpec && 'mana' in armorSpec) stats.mana += armorSpec.mana
  const agility = effective(stats.agility)
  const attackWard = (player.wards?.ashLens ?? 0) > now ? SKILLS.ashLens.effect.bonus : 0
  const defenseWard = (player.wards?.kilnHide ?? 0) > now ? SKILLS.kilnHide.effect.bonus : 0
  const primary = job === 'keeper' ? effective(stats.strength) * 1.7 : effective(stats.magic) * 1.3
  const attack = Math.floor(primary + (level - 1) * .9) + (weapon ? gearPower(weapon) : 0) + attackWard
  const defense = Math.floor((level - 1) * growth[job].defense) + (armor ? gearPower(armor) : 0) + defenseWard
  const haste = Math.min(1.18, 1 + agility * .006)
  const attackMs = Math.max(330, actionTimes(player.buffUntil ?? {}, now).attackMs / haste)
  return { stats, attack, defense, hit: Math.min(.97, .86 + agility * .005), evade: Math.min(.30, .10 + agility * .005),
    attackMs, maxHp: maxHp(level, job, stats.vitality), maxMp: maxMp(level, job, stats.mana),
    hpRegen: Math.ceil(effective(stats.vitality) / 5), mpRegen: Math.ceil(effective(stats.mana) / 4),
    healBonus: Math.floor(effective(stats.magic) * 1.5) }
}
export type DerivedStats = ReturnType<typeof deriveStats>

export function mpRecovery(base: number, safe: boolean, idle: boolean) {
  return base + (safe ? 5 : idle ? 2 : 0)
}
