import { COMBAT } from './generated/tables.js'
import { facing, samePoint } from './map.js'
import type { Point } from './map.js'
export { COMBAT }

export const RACE_NAMES = {
  slime: '슬라임', beast: '야수', undead: '언데드', poison: '독', caster: '술사',
  construct: '구조물', humanoid: '인간형', plant: '식물',
} as const
export type Race = keyof typeof RACE_NAMES
export type AttackType = 'melee' | 'ranged' | 'magic'

export function criticalChances(agility: number, magic: number, physicalBonus: number, magicBonus: number) {
  return {
    crit: Math.min(COMBAT.critCap, COMBAT.critBase + COMBAT.critPerAgility * agility + physicalBonus),
    spellCrit: Math.min(COMBAT.spellCritCap, COMBAT.spellCritBase + COMBAT.spellCritPerMagic * magic + magicBonus),
  }
}

interface AttackBonuses {
  crit: number
  spellCrit: number
  extraHit: number
  undeadBonus: number
}

// The caller resolves accuracy, size, skill power and armor first.
export function attackDamage(base: number, type: AttackType, race: Race, stats: AttackBonuses, random: () => number) {
  if (!base) return { damage: 0, critical: false }
  let damage = base
  if (type === 'melee') {
    damage += stats.extraHit
    if (race === 'undead') damage *= 1 + stats.undeadBonus
  }
  const critical = random() < (type === 'magic' ? stats.spellCrit : stats.crit)
  return { damage: Math.round(damage * (critical ? COMBAT.critMultiplier : 1)), critical }
}

// Front arc: attacker is directly in front (0 deg) or front diagonal (±45 deg) of defender's facing direction.
export function isFrontAttack(attacker: Point, defender: Point, defenderDirection: number): boolean {
  if (samePoint(attacker, defender)) return false
  const attackDir = facing(defender, attacker)
  const diff = Math.min((attackDir - defenderDirection + 8) % 8, (defenderDirection - attackDir + 8) % 8)
  return diff <= 1
}

export function applyFrontReduction(damage: number, reduction: number): number {
  if (!damage || reduction <= 0) return damage
  return Math.max(1, Math.round(damage * (1 - Math.min(1, reduction))))
}

export function reflectedDamage(rawHit: number, reflectRatio: number): number {
  if (!rawHit || reflectRatio <= 0) return 0
  return Math.max(1, Math.round(rawHit * Math.min(1, reflectRatio)))
}

export function magicDamage(damage: number, mr: number) {
  return damage ? Math.max(1, Math.round(damage * (1 - Math.min(COMBAT.mrCap, mr)))) : 0
}

export function poisonChance(resist: number) {
  return COMBAT.poisonChance * (1 - Math.min(1, resist))
}

export function poisonDamage(maxHp: number) {
  return Math.max(1, Math.round(maxHp * COMBAT.poisonHpFraction))
}
