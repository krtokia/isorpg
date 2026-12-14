import { FAMILIES } from './generated/tables.js'
export type MonsterSize = 'small' | 'large'
export const SIZE_NAMES = { small: '작은 몹', large: '큰 몹' } as const
export const WEAPON_FAMILIES = FAMILIES

export function melee(family: keyof typeof WEAPON_FAMILIES, small: number, large: number,
  pace?: { speed: number; pace: string; hands?: 1 | 2 }) {
  return { family, small, large, ...WEAPON_FAMILIES[family], ...pace }
}
