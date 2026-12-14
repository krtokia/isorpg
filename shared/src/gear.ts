import { ENHANCEMENT, GEAR } from './generated/tables.js'
export { ENHANCEMENT }
import type { melee } from './melee.js'
import type { MonsterSize } from './melee.js'
import type { Stat } from './stats.js'

export const GEAR_TYPES = {
  weapon: { name: '무기', scroll: 'weapon' },
  shield: { name: '방패', scroll: 'armor' },
  helm: { name: '투구', scroll: 'armor' },
  armor: { name: '갑옷', scroll: 'armor' },
  gloves: { name: '장갑', scroll: 'armor' },
  greaves: { name: '각반', scroll: 'armor' },
  boots: { name: '부츠', scroll: 'armor' },
  belt: { name: '벨트', scroll: null },
  necklace: { name: '목걸이', scroll: null },
  earring: { name: '귀걸이', scroll: null },
  ring: { name: '반지', scroll: null },
} as const

export const SLOT_TYPES = {
  weapon: 'weapon', helm: 'helm', armor: 'armor', gloves: 'gloves', greaves: 'greaves', boots: 'boots',
  shield: 'shield', belt: 'belt', necklace: 'necklace', earring: 'earring', earringRight: 'earring', ringLeft: 'ring', ringRight: 'ring',
} as const satisfies Record<string, keyof typeof GEAR_TYPES>
export type GearSlot = keyof typeof SLOT_TYPES
export const GEAR_SLOTS = Object.keys(SLOT_TYPES) as GearSlot[]

export function slotName(slot: GearSlot) {
  if (slot === 'earring') return '왼쪽 귀걸이'
  if (slot === 'earringRight') return '오른쪽 귀걸이'
  if (slot === 'ringLeft') return '왼손 반지'
  if (slot === 'ringRight') return '오른손 반지'
  return GEAR_TYPES[SLOT_TYPES[slot]].name
}

type BonusKey = Stat | 'maxHp' | 'maxMp' | 'hpRegen' | 'mpRegen' | 'crit' | 'spellCrit' | 'extraHit' | 'undeadBonus'
  | 'mr' | 'poisonResist' | 'potionBonus' | 'bagBonus' | 'hitBonus' | 'reflect'
type GearBonuses = Partial<Record<BonusKey, number>>
export interface GearSpec extends GearBonuses {
  kind: 'gear'
  slot: keyof typeof GEAR_TYPES
  name: string
  icon: string
  melee?: ReturnType<typeof melee>
  block?: number
  job?: 'weaver'
  safeLevel?: number
  stun?: boolean
  heavy?: boolean
  power: number
  buy: number | null
  sell: number
}

export const GEAR_ITEMS = GEAR satisfies Record<string, GearSpec>

export type GearId = keyof typeof GEAR_ITEMS
export type Gear = { id: number; item: GearId; level: number }
export type Equipment = Record<GearSlot, number | null>

export function emptyEquipment(): Equipment {
  return Object.fromEntries(GEAR_SLOTS.map(slot => [slot, null])) as Equipment
}

export function acceptsGear(slot: GearSlot, item: GearId) {
  return SLOT_TYPES[slot] === GEAR_ITEMS[item].slot
}

export function wornSlot(equipped: Equipment, gear: Gear): GearSlot | undefined {
  const kind = GEAR_ITEMS[gear.item].slot
  if (kind === 'earring' && equipped.earringRight === gear.id) return 'earringRight'
  if (kind !== 'ring') return equipped[kind] === gear.id ? kind : undefined
  if (equipped.ringLeft === gear.id) return 'ringLeft'
  if (equipped.ringRight === gear.id) return 'ringRight'
}

// Both the shop comparison and equipping a new copy use this destination.
export function equipDestination(equipped: Equipment, item: GearId): GearSlot {
  const kind = GEAR_ITEMS[item].slot
  if (kind === 'earring' && equipped.earring !== null && equipped.earringRight === null) return 'earringRight'
  if (kind !== 'ring') return kind
  return equipped.ringLeft !== null && equipped.ringRight === null ? 'ringRight' : 'ringLeft'
}

export function gearName(gear: Gear): string {
  return (gear.level ? `+${gear.level} ` : '') + GEAR_ITEMS[gear.item].name
}

export function enhancementType(item: GearId) {
  return GEAR_TYPES[GEAR_ITEMS[item].slot].scroll
}

export function gearPower(gear: Gear, size?: MonsterSize): number {
  const type = enhancementType(gear.item)
  const spec = gearSpec(gear.item)
  const base = size && spec.melee ? spec.melee[size] : spec.power
  return base + (type ? gear.level * ENHANCEMENT[type].bonus : 0)
}

export function enhancementChance(type: keyof typeof ENHANCEMENT, targetLevel: number, item?: GearId): number {
  const { chances } = ENHANCEMENT[type]
  const safe = (item && gearSpec(item).safeLevel) ?? ENHANCEMENT[type].safe
  return targetLevel <= safe ? 1 : chances[Math.min(targetLevel - safe - 1, chances.length - 1)]
}

export function gearSpec(item: GearId): GearSpec {
  return GEAR_ITEMS[item]
}

export function isTwoHanded(item: GearId) {
  return gearSpec(item).melee?.hands === 2
}
