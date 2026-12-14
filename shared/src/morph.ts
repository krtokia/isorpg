import { MORPHS as forms, RULES } from './generated/tables.js'

export const MORPH_DURATION_MS = RULES.morph_duration_ms
export const MIN_STEP_MS = RULES.min_step_ms
export const MIN_ATTACK_MS = RULES.min_attack_ms

interface Form {
  name: string
  level: number
  moveSpeed: number
  attackSpeed: number
  attack: number
  defense: number
  hit: number
  evade: number
  // null keeps the equipped weapon and its stat bonuses.
  naturalWeapon: number | null
  range: number
  skills: boolean
  magic: number
  spellPower: number
}

export const MORPHS = forms satisfies Record<string, Form>

export type MorphId = keyof typeof MORPHS
export const MORPH_IDS = Object.keys(MORPHS) as MorphId[]
export function isMorph(value: unknown): value is MorphId {
  return typeof value === 'string' && Object.hasOwn(MORPHS, value)
}
