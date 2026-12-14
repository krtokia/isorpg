export const RACE_NAMES = {
  slime: '슬라임', beast: '야수', undead: '언데드', poison: '독', caster: '술사', construct: '구조물',
} as const
export type Race = keyof typeof RACE_NAMES
export type AttackType = 'melee' | 'ranged' | 'magic'

export const COMBAT = {
  critBase: .012, critPerAgility: .0015, critCap: .25,
  spellCritBase: .01, spellCritPerMagic: .001, spellCritCap: .20, critMultiplier: 1.5,
  mrCap: .60, casterRange: 4, casterArmorFactor: .5,
  poisonChance: .32, poisonDuration: 6000, poisonInterval: 1500, poisonHpFraction: .02,
  stunChance: .08, stunMs: 700,
} as const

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

export function magicDamage(damage: number, mr: number) {
  return damage ? Math.max(1, Math.round(damage * (1 - Math.min(COMBAT.mrCap, mr)))) : 0
}

export function poisonChance(resist: number) {
  return COMBAT.poisonChance * (1 - Math.min(1, resist))
}

export function poisonDamage(maxHp: number) {
  return Math.max(1, Math.round(maxHp * COMBAT.poisonHpFraction))
}
