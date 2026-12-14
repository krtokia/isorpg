import { JOBS, SKILLS as arts, BOOKS as tomes, RULES, SPEED_BUFFS } from './generated/tables.js'
export { JOBS }

export type Job = keyof typeof JOBS

export function isJob(value: unknown): value is Job {
  return typeof value === 'string' && Object.hasOwn(JOBS, value)
}

type Effect =
  | { kind: 'strike'; power: number }
  | { kind: 'wave'; power: number; radius: number }
  | { kind: 'stun' | 'slow'; power: number; duration: number }
  | { kind: 'ward'; stat: 'attack' | 'defense'; bonus: number; duration: number }
  | { kind: 'heal'; fraction: number }
  | { kind: 'haste'; moveSpeed: number }
  | { kind: 'blink' }

interface Art {
  job: Job
  name: string
  level: number
  price: number | null
  mp: number
  cast: number
  cooldown: number
  range: number
  target: 'mob' | 'self' | 'ground'
  effect: Effect
}

export const SKILLS = arts satisfies Record<string, Art>

export type SkillId = keyof typeof SKILLS
export const SKILL_IDS = Object.keys(SKILLS) as SkillId[]
export function isSkill(value: unknown): value is SkillId {
  return typeof value === 'string' && Object.hasOwn(SKILLS, value)
}
export function isOffensive(id: SkillId) {
  return 'power' in SKILLS[id].effect
}

export type BookId = `book_${SkillId}`
type Book = { kind: 'book'; name: string; icon: 'book'; skill: SkillId; buy: number | null; sell: number }
export const BOOKS = tomes satisfies Record<BookId, Book>

export const MAGIC = { recoveryMs: RULES.magic_recovery_ms, slowFactor: RULES.magic_slow_factor }

export function skillDescription(skill: SkillId) {
  const effect = SKILLS[skill].effect
  switch (effect.kind) {
    case 'strike': return `한 대상에게 공격력 ×${effect.power} 피해`
    case 'wave': return `중심 ${effect.radius}칸 안의 몬스터에게 공격력 ×${effect.power} 피해`
    case 'stun': return `타격 후 ${effect.duration / 1000}초 기절`
    case 'slow': return `타격 후 ${effect.duration / 1000}초 이동 둔화`
    case 'heal': return `내 최대 HP의 ${Math.round(effect.fraction * 100)}% + 마력에 따른 추가 회복`
    case 'haste': return `마력석 1개 · ${SPEED_BUFFS.spark.duration / 60_000}분간 2단 가속 · 이동 ×${effect.moveSpeed} / 공격 ×${SPEED_BUFFS.spark.attack}`
    case 'blink': return '보이는 빈 바닥으로 순간이동'
    case 'ward': return `${effect.duration / 1000}초 동안 ${effect.stat === 'attack' ? '공격력' : '방어력'} +${effect.bonus}`
  }
}
