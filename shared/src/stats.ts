import { BASE_STATS as baseStats, GROWTH, STARTER_GEAR, RULES } from './generated/tables.js'
export { STARTER_GEAR }
import { COMBAT, criticalChances } from './combat.js'
import { actionTimes, emptyEquipment, LEVEL_CAP, gearSpec, gearPower, wornSlot } from './content.js'
import type { BuffTimes, Equipment, Gear } from './content.js'
import { MIN_ATTACK_MS, MIN_STEP_MS, MORPHS } from './morph.js'
import type { MorphId } from './morph.js'
import { JOBS, SKILL_IDS, SKILLS } from './skills.js'
import type { Job, SkillId } from './skills.js'

export const STAT_NAMES = { strength: '힘', agility: '민첩', vitality: '체력', magic: '마력', mana: '마나' } as const
export type Stat = keyof typeof STAT_NAMES
export type Stats = Record<Stat, number>
export const STAT_KEYS = Object.keys(STAT_NAMES) as Stat[]
export const BASE_STATS: Record<Job, Stats> = baseStats
export const REGEN_MS = RULES.regen_ms
export const noAllocation = (): Stats => ({ strength: 0, agility: 0, vitality: 0, magic: 0, mana: 0 })
export const CREATION_POINTS = RULES.creation_points
export const CREATION_CAP = RULES.creation_cap
export const FIRST_STAT_LEVEL = RULES.first_stat_level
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
  return level <= RULES.free_reset_level || freeReset ? 0 : RULES.reset_price * level
}
export function effective(raw: number) {
  return Math.min(raw, RULES.soft_first)
    + Math.min(Math.max(0, raw - RULES.soft_first), RULES.soft_second - RULES.soft_first) / RULES.soft_mid_divisor
    + Math.max(0, raw - RULES.soft_second) / RULES.soft_high_divisor
}

export function levelGrowth(job: Job, resource: 'hp' | 'mp', stat: number) {
  return GROWTH[job][resource === 'hp' ? 'hpGrowth' : 'mpGrowth'] + Math.floor(effective(stat) / RULES.growth_divisor)
}
export function maxHp(level: number, job: Job = 'keeper', vitality = BASE_STATS[job].vitality) {
  return Math.floor(GROWTH[job].hpBase + RULES.resource_factor * effective(vitality) + (level - 1) * levelGrowth(job, 'hp', vitality))
}
export function maxMp(level: number, job: Job, mana = BASE_STATS[job].mana) {
  return Math.floor(GROWTH[job].mpBase + RULES.resource_factor * effective(mana) + (level - 1) * levelGrowth(job, 'mp', mana))
}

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
    / (form ? form.moveSpeed : 1) / (spell ? SKILLS.haste.effect.moveSpeed : 1)) * ((player.slowedUntil ?? 0) > now ? RULES.slow_factor : 1)
}

export function shieldBlockChance(chance: number, job: Job) {
  return Math.min(RULES.block_cap, chance * (job === 'keeper' ? 1 : RULES.mage_block_factor))
}

const wardSkills = SKILL_IDS.flatMap(id => {
  const effect = SKILLS[id].effect
  return effect.kind === 'ward' ? [{ id, effect }] : []
})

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
  let mr = 0, poisonResist = 0, potionBonus = 0, hitBonus = 0, reflect = 0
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
      if (slot === 'shield') {
        block = shieldBlockChance(bonus.block ?? 0, job)
        reflect += bonus.reflect ?? 0
      }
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
  if ((player.buffUntil?.food_hp ?? 0) > now) extraHp += RULES.food_hp_bonus
  const agility = effective(stats.agility)
  const wardBonus = { attack: 0, defense: 0 }
  for (const { id, effect } of wardSkills) {
    if ((player.wards?.[id] ?? 0) > now) {
      if (effect.stat === 'strength') stats.strength += effect.bonus
      else wardBonus[effect.stat] += effect.bonus
    }
  }
  const strength = effective(stats.strength)
  const strengthHit = job === 'keeper' ? (strength - effective(BASE_STATS.keeper.strength)) * RULES.keeper_hit_strength : 0
  const primary = (job === 'keeper' ? strength : effective(stats.magic)) * GROWTH[job].primaryFactor
  const attack = Math.floor(primary + (level - 1) * RULES.attack_growth) + weaponPower + wardBonus.attack + (form?.attack ?? 0)
  const defense = Math.floor((level - 1) * GROWTH[job].defenseGrowth) + protection + wardBonus.defense + (form?.defense ?? 0)
  const haste = Math.min(RULES.haste_cap, 1 + agility * RULES.haste_agility)
  const bloodRush = (player.wards?.blood_rush ?? 0) > now
  const baseAttackMs = actionTimes(player.buffUntil ?? {}, now, bloodRush).attackMs
  const attackMs = Math.max(MIN_ATTACK_MS, baseAttackMs / haste / (form?.attackSpeed ?? 1) / weaponSpeed)
  return { ...criticalChances(agility, effective(stats.magic), critBonus, spellCritBonus),
    extraHit, undeadBonus, stun, mr: Math.min(mr, COMBAT.mrCap), poisonResist: Math.min(1, poisonResist), potionBonus,
    reflect: Math.min(1, reflect),
    stats, attack, attackBySize: { small: attack + smallBonus, large: attack + largeBonus }, defense, block,
    hit: Math.min(RULES.hit_cap, RULES.hit_base + hitBonus + strengthHit + agility * RULES.hit_agility + (form?.hit ?? 0)),
    evade: Math.min(RULES.evade_cap, RULES.evade_base + agility * RULES.evade_agility + (form?.evade ?? 0)),
    attackMs, maxHp: maxHp(level, job, stats.vitality) + extraHp, maxMp: maxMp(level, job, stats.mana) + extraMp,
    hpRegen: Math.ceil(effective(stats.vitality) / RULES.hp_regen_divisor) + hpRegen,
    mpRegen: Math.ceil(effective(stats.mana) / RULES.mp_regen_divisor) + mpRegen,
    healBonus: Math.floor(effective(stats.magic) * RULES.heal_magic) }
}
export type DerivedStats = ReturnType<typeof deriveStats>

export function attackLabel(stats: DerivedStats, range = 1) {
  const { small, large } = stats.attackBySize
  if (range > 1) return String(stats.attack)
  return small === large ? String(small) : `작은 몹 ${small} · 큰 몹 ${large}`
}

export function mpRecovery(base: number, safe: boolean, idle: boolean) {
  return base + (safe ? RULES.safe_mp : idle ? RULES.idle_mp : 0)
}
