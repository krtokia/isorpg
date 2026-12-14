import { COMBAT, criticalChances } from './combat.js'
import { actionTimes, emptyEquipment, LEVEL_CAP, gearSpec, gearPower, wornSlot } from './content.js'
import type { BuffTimes, Equipment, Gear } from './content.js'
import { MIN_ATTACK_MS, MIN_STEP_MS, MORPHS } from './morph.js'
import type { MorphId } from './morph.js'
import { JOBS, SKILLS } from './skills.js'
import type { Job, SkillId } from './skills.js'

export const STAT_NAMES = { strength: '힘', agility: '민첩', vitality: '체력', magic: '마력', mana: '마나' } as const
export type Stat = keyof typeof STAT_NAMES
export type Stats = Record<Stat, number>
export const STAT_KEYS = Object.keys(STAT_NAMES) as Stat[]
export const BASE_STATS: Record<Job, Stats> = {
  keeper: { strength: 6, agility: 4, vitality: 8, magic: 2, mana: 3 },
  weaver: { strength: 2, agility: 5, vitality: 4, magic: 6, mana: 8 },
}
export const REGEN_MS = 2000
export const noAllocation = (): Stats => ({ strength: 0, agility: 0, vitality: 0, magic: 0, mana: 0 })
export const CREATION_POINTS = 12
export const CREATION_CAP = 18
export const FIRST_STAT_LEVEL = 40
export const spentPoints = (allocated: Stats) => STAT_KEYS.reduce((sum, key) => sum + allocated[key], 0)
export function pointBudget(level: number) {
  return CREATION_POINTS + Math.max(0, Math.min(LEVEL_CAP, level) - FIRST_STAT_LEVEL + 1)
}
export function pointsLeft(level: number, allocated: Stats) {
  return pointBudget(level) - spentPoints(allocated)
}
export function canRaiseStat(job: Job, allocated: Stats, stat: Stat) {
  return spentPoints(allocated) >= CREATION_POINTS || BASE_STATS[job][stat] + allocated[stat] < CREATION_CAP
}
export function validCreation(job: Job, value: unknown): value is Stats {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== STAT_KEYS.length) return false
  const stats = value as Stats
  return STAT_KEYS.every(key => Object.hasOwn(stats, key) && Number.isSafeInteger(stats[key]) && stats[key] >= 0
    && BASE_STATS[job][key] + stats[key] <= CREATION_CAP) && spentPoints(stats) === CREATION_POINTS
}
export function resetPrice(level: number, freeReset: boolean) {
  return level <= 10 || freeReset ? 0 : 50 * level
}
export function effective(raw: number) {
  return Math.min(raw, 15) + Math.min(Math.max(0, raw - 15), 15) / 2 + Math.max(0, raw - 30) / 4
}

const growth = { keeper: { hp: 7, mp: 2, defense: .9 }, weaver: { hp: 5, mp: 4, defense: .35 } }
export function levelGrowth(job: Job, resource: 'hp' | 'mp', stat: number) {
  return growth[job][resource] + Math.floor(effective(stat) / 3)
}
export function maxHp(level: number, job: Job = 'keeper', vitality = BASE_STATS[job].vitality) {
  return Math.floor((job === 'keeper' ? 20 : 22) + 4 * effective(vitality) + (level - 1) * levelGrowth(job, 'hp', vitality))
}
export function maxMp(level: number, job: Job, mana = BASE_STATS[job].mana) {
  return Math.floor((job === 'keeper' ? 16 : 22) + 4 * effective(mana) + (level - 1) * levelGrowth(job, 'mp', mana))
}

// 새 캐릭터 기본 장비: 직업별로 상점에서 파는 가장 낮은 무기·방어구를 입힌 채 시작한다.
export const STARTER_GEAR = {
  keeper: { weapon: 'bronzeSplinter', armor: 'pineVest' },
  weaver: { weapon: 'woodStaff', armor: 'robe' },
} as const satisfies Record<Job, Record<'weapon' | 'armor', Gear['item']>>

export function starterEquipment(job: Job) {
  const kit = STARTER_GEAR[job]
  const gear: Gear[] = [{ id: 1, item: kit.weapon, level: 0 }, { id: 2, item: kit.armor, level: 0 }]
  return { gear, equipped: { ...emptyEquipment(), weapon: 1, armor: 2 } }
}

interface Character {
  job: Job
  level: number
  allocated: Stats
  gear: Gear[]
  equipped: Equipment
  morph?: MorphId | null
  slowedUntil?: number
  buffUntil?: BuffTimes
  wards?: Partial<Record<SkillId, number>>
}

export function basicRange(player: Pick<Character, 'job' | 'morph'>) {
  return player.morph ? MORPHS[player.morph].range : JOBS[player.job].range
}

export function movementMs(player: Character, now: number) {
  const form = player.morph && MORPHS[player.morph]
  const spell = player.job === 'weaver' && (player.buffUntil?.spark ?? 0) > now
  return Math.max(MIN_STEP_MS, actionTimes(player.buffUntil ?? {}, now).stepMs
    / (form ? form.moveSpeed : 1) / (spell ? SKILLS.haste.effect.moveSpeed : 1)) * ((player.slowedUntil ?? 0) > now ? 1.5 : 1)
}

export function shieldBlockChance(chance: number, job: Job) {
  return Math.min(.25, chance * (job === 'keeper' ? 1 : .5))
}

export function deriveStats(player: Character, now = 0) {
  const { job, level, allocated, gear, equipped } = player
  const stats = { ...BASE_STATS[job] }
  for (const key of STAT_KEYS) stats[key] += allocated[key]
  const form = player.morph ? MORPHS[player.morph] : undefined
  stats.magic += form?.magic ?? 0
  let weaponPower = form?.naturalWeapon ?? 0
  let smallBonus = 0, largeBonus = 0, weaponSpeed = 1, block = 0
  let protection = 0, extraHp = 0, extraMp = 0, hpRegen = 0, mpRegen = 0
  let critBonus = 0, spellCritBonus = 0, extraHit = 0, undeadBonus = 0, stun = false
  let mr = 0, poisonResist = 0, potionBonus = 0, hitBonus = 0
  for (const piece of gear) {
    const slot = wornSlot(equipped, piece)
    if (!slot || (slot === 'weapon' && form?.naturalWeapon != null)) continue
    const bonus = gearSpec(piece.item)
    if (slot === 'weapon') {
      weaponPower = gearPower(piece)
      if (job === 'keeper' && bonus.melee) {
        smallBonus = bonus.melee.small - bonus.power
        largeBonus = bonus.melee.large - bonus.power
        weaponSpeed = basicRange(player) === 1 ? bonus.melee.speed : 1
      }
    } else {
      protection += gearPower(piece)
      if (slot === 'shield') block = shieldBlockChance(bonus.block ?? 0, job)
    }
    critBonus += bonus.crit ?? 0
    spellCritBonus += bonus.spellCrit ?? 0
    extraHit += bonus.extraHit ?? 0
    undeadBonus += bonus.undeadBonus ?? 0
    stun ||= !!bonus.stun
    mr += bonus.mr ?? 0
    poisonResist += bonus.poisonResist ?? 0
    potionBonus += bonus.potionBonus ?? 0
    hitBonus += bonus.hitBonus ?? 0
    for (const key of STAT_KEYS) stats[key] += bonus[key] ?? 0
    extraHp += bonus.maxHp ?? 0
    extraMp += bonus.maxMp ?? 0
    hpRegen += bonus.hpRegen ?? 0
    mpRegen += bonus.mpRegen ?? 0
  }
  const agility = effective(stats.agility)
  const attackWard = (player.wards?.ashLens ?? 0) > now ? SKILLS.ashLens.effect.bonus : 0
  const defenseWard = (player.wards?.kilnHide ?? 0) > now ? SKILLS.kilnHide.effect.bonus : 0
  const primary = job === 'keeper' ? effective(stats.strength) * 1.7 : effective(stats.magic) * 1.3
  const attack = Math.floor(primary + (level - 1) * .9) + weaponPower + attackWard + (form?.attack ?? 0)
  const defense = Math.floor((level - 1) * growth[job].defense) + protection + defenseWard + (form?.defense ?? 0)
  const haste = Math.min(1.18, 1 + agility * .006)
  const attackMs = Math.max(MIN_ATTACK_MS, actionTimes(player.buffUntil ?? {}, now).attackMs / haste / (form?.attackSpeed ?? 1) / weaponSpeed)
  return { ...criticalChances(agility, effective(stats.magic), critBonus, spellCritBonus),
    extraHit, undeadBonus, stun, mr: Math.min(mr, COMBAT.mrCap), poisonResist: Math.min(1, poisonResist), potionBonus,
    stats, attack, attackBySize: { small: attack + smallBonus, large: attack + largeBonus }, defense, block, hit: Math.min(.97, .86 + hitBonus + agility * .005 + (form?.hit ?? 0)), evade: Math.min(.30, .10 + agility * .005 + (form?.evade ?? 0)),
    attackMs, maxHp: maxHp(level, job, stats.vitality) + extraHp, maxMp: maxMp(level, job, stats.mana) + extraMp,
    hpRegen: Math.ceil(effective(stats.vitality) / 5) + hpRegen, mpRegen: Math.ceil(effective(stats.mana) / 4) + mpRegen,
    healBonus: Math.floor(effective(stats.magic) * 1.5) }
}
export type DerivedStats = ReturnType<typeof deriveStats>

export function attackLabel(stats: DerivedStats, range = 1) {
  const { small, large } = stats.attackBySize
  if (range > 1) return String(stats.attack)
  return small === large ? String(small) : `작은 몹 ${small} · 큰 몹 ${large}`
}

export function mpRecovery(base: number, safe: boolean, idle: boolean) {
  return base + (safe ? 5 : idle ? 2 : 0)
}
