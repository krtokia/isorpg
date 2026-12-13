export const JOBS = {
  keeper: { name: '기사', range: 1 },
  weaver: { name: '마법사', range: 3 },
} as const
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

export const SKILLS = {
  splitCoal: { job: 'keeper', name: '강타', level: 1, price: 0, mp: 4, cast: 300, cooldown: 2600, range: 1, target: 'mob', effect: { kind: 'strike', power: 1.9 } },
  kilnRing: { job: 'keeper', name: '회전베기', level: 5, price: 45, mp: 8, cast: 400, cooldown: 5500, range: 0, target: 'self', effect: { kind: 'wave', radius: 2, power: 1.35 } },
  rattle: { job: 'keeper', name: '충격타', level: 9, price: 85, mp: 7, cast: 200, cooldown: 7200, range: 1, target: 'mob', effect: { kind: 'stun', duration: 1800, power: 1.1 } },
  kilnHide: { job: 'keeper', name: '철벽', level: 13, price: 140, mp: 9, cast: 400, cooldown: 14000, range: 0, target: 'self', effect: { kind: 'ward', stat: 'defense', bonus: 22, duration: 32000 } },
  bankCoals: { job: 'keeper', name: '재생', level: 18, price: 220, mp: 12, cast: 500, cooldown: 9000, range: 0, target: 'self', effect: { kind: 'heal', fraction: .34 } },
  fault: { job: 'keeper', name: '대지 가르기', level: 24, price: null, mp: 16, cast: 600, cooldown: 8500, range: 0, target: 'self', effect: { kind: 'wave', radius: 3, power: 2.3 } },
  spindle: { job: 'weaver', name: '마법 화살', level: 1, price: 0, mp: 5, cast: 300, cooldown: 2300, range: 4, target: 'mob', effect: { kind: 'strike', power: 2.25 } },
  snag: { job: 'weaver', name: '얼음 족쇄', level: 5, price: 45, mp: 7, cast: 200, cooldown: 6500, range: 4, target: 'mob', effect: { kind: 'slow', duration: 3800, power: 1.25 } },
  haste: { job: 'weaver', name: '가속', level: 5, price: 45, mp: 12, cast: 400, cooldown: 2000, range: 0, target: 'self', effect: { kind: 'haste', moveSpeed: 1.15 } },
  hemStep: { job: 'weaver', name: '순간이동', level: 9, price: 85, mp: 11, cast: 200, cooldown: 6200, range: 4, target: 'ground', effect: { kind: 'blink' } },
  ashLens: { job: 'weaver', name: '마력 집중', level: 13, price: 140, mp: 9, cast: 400, cooldown: 14000, range: 0, target: 'self', effect: { kind: 'ward', stat: 'attack', bonus: 7, duration: 32000 } },
  mend: { job: 'weaver', name: '치유', level: 18, price: 220, mp: 14, cast: 500, cooldown: 9000, range: 0, target: 'self', effect: { kind: 'heal', fraction: .40 } },
  scatter: { job: 'weaver', name: '화염 폭발', level: 24, price: null, mp: 18, cast: 600, cooldown: 8500, range: 4, target: 'mob', effect: { kind: 'wave', radius: 2, power: 2.1 } },
} as const satisfies Record<string, Art>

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
export const BOOKS = Object.fromEntries(SKILL_IDS.map(skill => {
  const { job, name, price } = SKILLS[skill]
  return [`book_${skill}`, { kind: 'book', name: (job === 'keeper' ? '기술서: ' : '마법서: ') + name, icon: 'book',
    skill, buy: price, sell: price === 0 ? 0 : 12 }]
})) as Record<BookId, Book>

export const MAGIC = { recoveryMs: 350, slowFactor: 2.4 }

export function skillDescription(skill: SkillId) {
  const effect = SKILLS[skill].effect
  switch (effect.kind) {
    case 'strike': return `한 대상에게 공격력 ×${effect.power} 피해`
    case 'wave': return `중심 ${effect.radius}칸 안의 몬스터에게 공격력 ×${effect.power} 피해`
    case 'stun': return `타격 후 ${effect.duration / 1000}초 기절`
    case 'slow': return `타격 후 ${effect.duration / 1000}초 이동 둔화`
    case 'heal': return `내 최대 HP의 ${Math.round(effect.fraction * 100)}% + 마력에 따른 추가 회복`
    case 'haste': return '마력석 1개 · 5분간 2단 가속 · 이동 ×1.15 / 공격 ×1.33'
    case 'blink': return '보이는 빈 바닥으로 순간이동'
    case 'ward': return `${effect.duration / 1000}초 동안 ${effect.stat === 'attack' ? '공격력' : '방어력'} +${effect.bonus}`
  }
}
