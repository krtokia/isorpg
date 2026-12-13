export const MORPH_DURATION_MS = 30 * 60_000
export const MIN_STEP_MS = 130
export const MIN_ATTACK_MS = 330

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

const base = { moveSpeed: 1, attackSpeed: 1, attack: 0, defense: 0, hit: 0, evade: 0,
  naturalWeapon: null, range: 1, skills: true, magic: 0, spellPower: 1 }

export const MORPHS = {
  slime: { ...base, name: '슬라임', level: 1, moveSpeed: .86, defense: 3, naturalWeapon: 3, skills: false },
  boar: { ...base, name: '멧돼지', level: 10, moveSpeed: 1.30, attackSpeed: 1.10, naturalWeapon: 15, skills: false },
  skeleton: { ...base, name: '해골 전사', level: 15, moveSpeed: 1.06, attackSpeed: 1.18, attack: 6, hit: .02 },
  wolf: { ...base, name: '늑대', level: 20, moveSpeed: 1.40, attackSpeed: 1.25, defense: -4, evade: .04,
    naturalWeapon: 24, skills: false },
  guardian: { ...base, name: '동굴 수호자', level: 25, moveSpeed: .82, attackSpeed: .96, attack: 8, defense: 18 },
  archer: { ...base, name: '그림자 궁수', level: 30, moveSpeed: 1.12, attackSpeed: 1.12, attack: 6,
    hit: .06, evade: .02, range: 4 },
  fireMage: { ...base, name: '화염 술사', level: 35, magic: 8, spellPower: 1.22, range: 3 },
  blackKnight: { ...base, name: '흑기사', level: 45, moveSpeed: 1.08, attackSpeed: 1.20, attack: 8, defense: 8, hit: .04 },
} satisfies Record<string, Form>

export type MorphId = keyof typeof MORPHS
export const MORPH_IDS = Object.keys(MORPHS) as MorphId[]
export function isMorph(value: unknown): value is MorphId {
  return typeof value === 'string' && Object.hasOwn(MORPHS, value)
}
