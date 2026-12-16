import { availability, isKeeperBuff, KEEPER_BUFFS, isOffensive, isSkill } from './skills.js'
import type { KeeperBuff, SkillId } from './skills.js'

export interface AutoSettings {
  radius: number
  healHp: number
  returnHp: number
  pickupRadius: number
  pickup: 'gold' | 'all'
  boss: boolean
  priority: SkillId[]
  blink: boolean
  maintainMorph: boolean
  maintainWard: boolean
  keeperBuffs?: KeeperBuff[]
  skillHealHp: number
  mpFloor: number
  experience: boolean
  haste: boolean
}

export type AutoAction = 'search' | 'attack' | 'pickup' | 'return'

export const AUTO_LIMITS = {
  skillHealHp: { min: 0, max: 100 },
  mpFloor: { min: 0, max: 100 },
  radius: { min: 2, max: 16 },
  pickupRadius: { min: 1, max: 8 },
  healHp: { min: 1, max: 100 },
  returnHp: { min: 1, max: 100 },
} as const

export const DEFAULT_AUTO: Readonly<AutoSettings> = {
  radius: 8, healHp: 50, returnHp: 25, pickupRadius: 4, pickup: 'all', boss: false, haste: true, experience: false,
  priority: [], blink: false, maintainMorph: false, maintainWard: true, skillHealHp: 45, mpFloor: 15,
}

export function maintainsBuff(settings: AutoSettings, skill: KeeperBuff) {
  return settings.keeperBuffs?.includes(skill) ?? (skill !== 'blood_rush' && settings.maintainWard)
}

export function parseAutoSettings(value: unknown): AutoSettings | undefined {
  if (!value || typeof value !== 'object') return
  const { experience, keeperBuffs, priority, blink, maintainMorph, maintainWard, skillHealHp, mpFloor } = { ...DEFAULT_AUTO, ...value }
  if (!Array.isArray(priority) || priority.length > 3 || !priority.every(id => isSkill(id) && isOffensive(id))
    || new Set(priority).size !== priority.length || typeof experience !== 'boolean' || typeof maintainMorph !== 'boolean' || typeof maintainWard !== 'boolean' || typeof blink !== 'boolean') return
  if (keeperBuffs !== undefined && (!Array.isArray(keeperBuffs) || keeperBuffs.length > KEEPER_BUFFS.length
    || !keeperBuffs.every(isKeeperBuff) || new Set(keeperBuffs).size !== keeperBuffs.length)) return
  const { radius, healHp, returnHp, pickupRadius, pickup, boss, haste } = value as Partial<AutoSettings>
  if (typeof radius !== 'number' || typeof healHp !== 'number'
    || typeof returnHp !== 'number' || typeof pickupRadius !== 'number'
    || (pickup !== 'gold' && pickup !== 'all') || typeof boss !== 'boolean' || typeof haste !== 'boolean') return
  const settings = { radius, healHp, returnHp, pickupRadius, pickup, boss, haste, experience, priority: priority.filter(id => availability(id) !== 'retired'),
    ...(keeperBuffs && { keeperBuffs }), blink, maintainMorph, maintainWard, skillHealHp, mpFloor }
  for (const key of Object.keys(AUTO_LIMITS) as (keyof typeof AUTO_LIMITS)[]) {
    const { min, max } = AUTO_LIMITS[key]
    if (!Number.isInteger(settings[key]) || settings[key] < min || settings[key] > max) return
  }
  return settings
}
