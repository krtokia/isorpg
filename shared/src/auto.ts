export interface AutoSettings {
  radius: number
  healHp: number
  returnHp: number
  pickupRadius: number
  pickup: 'gold' | 'all'
  boss: boolean
  haste: boolean
}

export type AutoAction = 'search' | 'attack' | 'pickup' | 'return'

export const AUTO_LIMITS = {
  radius: { min: 2, max: 16 },
  pickupRadius: { min: 1, max: 8 },
  healHp: { min: 1, max: 100 },
  returnHp: { min: 1, max: 100 },
} as const

export const DEFAULT_AUTO: Readonly<AutoSettings> = {
  radius: 8, healHp: 50, returnHp: 25, pickupRadius: 4, pickup: 'all', boss: false, haste: true,
}

export function parseAutoSettings(value: unknown): AutoSettings | undefined {
  if (!value || typeof value !== 'object') return
  const { radius, healHp, returnHp, pickupRadius, pickup, boss, haste } = value as Partial<AutoSettings>
  if (typeof radius !== 'number' || typeof healHp !== 'number'
    || typeof returnHp !== 'number' || typeof pickupRadius !== 'number'
    || (pickup !== 'gold' && pickup !== 'all') || typeof boss !== 'boolean' || typeof haste !== 'boolean') return
  const settings = { radius, healHp, returnHp, pickupRadius, pickup, boss, haste }
  for (const key of Object.keys(AUTO_LIMITS) as (keyof typeof AUTO_LIMITS)[]) {
    const { min, max } = AUTO_LIMITS[key]
    if (!Number.isInteger(settings[key]) || settings[key] < min || settings[key] > max) return
  }
  return settings
}
