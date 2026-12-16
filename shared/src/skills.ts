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
  | { kind: 'ward'; stat: 'attack' | 'defense' | 'strength'; bonus: number; duration: number }
  | { kind: 'heal'; fraction: number }
  | { kind: 'haste'; moveSpeed: number }
  | { kind: 'regen'; duration: number; interval: number; fraction: number }
  | { kind: 'rush'; duration: number; interval: number; attackSpeed: number; leech: number; drain: number; hpFloor: number; material: string; cost: number }
  | { kind: 'blink' }

interface Art {
  job: Job
  name: string
  level: number
  availability?: 'retired' | 'rare'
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
export function availability(id: SkillId) {
  const art: Art = SKILLS[id]
  return art.availability ?? 'regular'
}
export const SKILL_IDS = (Object.keys(SKILLS) as SkillId[]).filter(id => availability(id) !== 'retired')
export const KEEPER_BUFFS = ['ember_will', 'kilnHide', 'ash_breath', 'blood_rush'] as const
export type KeeperBuff = typeof KEEPER_BUFFS[number]
export function isKeeperBuff(id: unknown): id is KeeperBuff {
  return KEEPER_BUFFS.some(skill => skill === id)
}

export function learnedSkills(job: Job, level: number, saved: readonly SkillId[]) {
  if (job === 'keeper') return SKILL_IDS.filter(id => SKILLS[id].job === job && SKILLS[id].level <= level
    && (id === 'rattle' || saved.includes(id)))
  return [...new Set(saved.filter(id => isSkill(id) && SKILLS[id].job === job && SKILLS[id].level <= level))]
}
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
  if (availability(skill) === 'retired') return '더 이상 배울 수 없는 기술'
  const effect = SKILLS[skill].effect
  switch (effect.kind) {
    case 'strike': return `한 대상에게 공격력 ×${effect.power} 피해`
    case 'wave': return `중심 ${effect.radius}칸 안의 몬스터에게 공격력 ×${effect.power} 피해`
    case 'stun': return `피해 ×${effect.power} · 타격 후 ${effect.duration / 1000}초 기절`
    case 'slow': return `타격 후 ${effect.duration / 1000}초 이동 둔화`
    case 'heal': return `내 최대 HP의 ${Math.round(effect.fraction * 100)}% + 마력에 따른 추가 회복`
    case 'haste': return `마력석 1개 · ${SPEED_BUFFS.spark.duration / 60_000}분간 2단 가속 · 이동 ×${effect.moveSpeed} / 공격 ×${SPEED_BUFFS.spark.attack}`
    case 'blink': return '보이는 빈 바닥으로 순간이동'
    case 'regen': return `${effect.duration / 60000}분간 ${effect.interval / 1000}초마다 최대 HP의 ${effect.fraction * 100}% 회복`
    case 'rush': return `투지 물약 ${effect.cost}개 · ${effect.duration / 1000}초간 공격 ×${effect.attackSpeed}, 준 피해의 ${effect.leech * 100}% 회복 · ${effect.interval / 1000}초마다 최대 HP ${effect.drain * 100}% 소모 (하한 ${effect.hpFloor * 100}%)`
    case 'ward': return `${effect.duration / 1000}초 동안 ${effect.stat === 'attack' ? '공격력' : effect.stat === 'strength' ? '힘' : '방어력'} +${effect.bonus}`
  }
}
