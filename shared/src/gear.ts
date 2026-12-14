import { BOSS_GEAR } from './boss-gear.js'
import type { Stat } from './stats.js'

export const GEAR_TYPES = {
  weapon: { name: '무기', scroll: 'weapon' },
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
  belt: 'belt', necklace: 'necklace', earring: 'earring', ringLeft: 'ring', ringRight: 'ring',
} as const satisfies Record<string, keyof typeof GEAR_TYPES>
export type GearSlot = keyof typeof SLOT_TYPES
export const GEAR_SLOTS = Object.keys(SLOT_TYPES) as GearSlot[]

export function slotName(slot: GearSlot) {
  if (slot === 'ringLeft') return '왼손 반지'
  if (slot === 'ringRight') return '오른손 반지'
  return GEAR_TYPES[SLOT_TYPES[slot]].name
}

export const ENHANCEMENT = {
  weapon: { safe: 6, chances: [.50, .40, .33, .25, .20, .15, .10], bonus: 2 },
  armor: { safe: 4, chances: [.50, .40, .33, .25, .20, .15, .10], bonus: 1 },
} as const

type BonusKey = Stat | 'maxHp' | 'maxMp' | 'hpRegen' | 'mpRegen'
type GearBonuses = Partial<Record<BonusKey, number>>
export interface GearSpec extends GearBonuses {
  kind: 'gear'
  slot: keyof typeof GEAR_TYPES
  name: string
  icon: string
  power: number
  buy: number | null
  sell: number
}

export const GEAR_ITEMS = {
  ...BOSS_GEAR,
  woodStaff: { kind: 'gear', slot: 'weapon', name: '나무 지팡이', icon: 'staff', power: 1, magic: 2, buy: 24, sell: 8 },
  mageStaff: { kind: 'gear', slot: 'weapon', name: '마법 지팡이', icon: 'staff', power: 4, magic: 5, buy: null, sell: 34 },
  crystalStaff: { kind: 'gear', slot: 'weapon', name: '수정 지팡이', icon: 'staff', power: 8, magic: 9, buy: null, sell: 84 },
  robe: { kind: 'gear', slot: 'armor', name: '로브', icon: 'robe', power: 1, mana: 4, buy: 26, sell: 8 },
  bronzeSplinter: { kind: 'gear', slot: 'weapon', name: '단검', icon: 'blade', power: 4, buy: 22, sell: 7 },
  briarEdge: { kind: 'gear', slot: 'weapon', name: '장검', icon: 'blade', power: 6, buy: null, sell: 14 },
  duskBrand: { kind: 'gear', slot: 'weapon', name: '대검', icon: 'greatblade', power: 9, buy: null, sell: 32 },
  pineVest: { kind: 'gear', slot: 'armor', name: '가죽갑옷', icon: 'vest', power: 2, buy: 25, sell: 8 },
  briarCoat: { kind: 'gear', slot: 'armor', name: '징박은 가죽갑옷', icon: 'vest', power: 4, buy: null, sell: 15 },
  ashMail: { kind: 'gear', slot: 'armor', name: '사슬갑옷', icon: 'mail', power: 6, buy: null, sell: 28 },
  sootSaber: { kind: 'gear', slot: 'weapon', name: '강철 장검', icon: 'blade', power: 13, buy: null, sell: 52 },
  basaltBrand: { kind: 'gear', slot: 'weapon', name: '흑철 대검', icon: 'greatblade', power: 19, buy: null, sell: 84 },
  shaleCoat: { kind: 'gear', slot: 'armor', name: '비늘갑옷', icon: 'mail', power: 10, buy: null, sell: 48 },
  basaltMantle: { kind: 'gear', slot: 'armor', name: '판금갑옷', icon: 'mail', power: 15, buy: null, sell: 76 },
  leatherHelm: { kind: 'gear', slot: 'helm', name: '가죽 투구', icon: 'helm', power: 1, buy: 16, sell: 4 },
  chainHelm: { kind: 'gear', slot: 'helm', name: '사슬 투구', icon: 'helm', power: 2, buy: null, sell: 10 },
  plateHelm: { kind: 'gear', slot: 'helm', name: '판금 투구', icon: 'helm', power: 3, buy: null, sell: 21 },
  leatherGloves: { kind: 'gear', slot: 'gloves', name: '가죽 장갑', icon: 'gloves', power: 1, buy: 12, sell: 4 },
  chainGloves: { kind: 'gear', slot: 'gloves', name: '사슬 장갑', icon: 'gloves', power: 2, buy: null, sell: 10 },
  plateGloves: { kind: 'gear', slot: 'gloves', name: '판금 장갑', icon: 'gloves', power: 3, buy: null, sell: 21 },
  leatherGreaves: { kind: 'gear', slot: 'greaves', name: '가죽 각반', icon: 'greaves', power: 1, buy: 16, sell: 4 },
  chainGreaves: { kind: 'gear', slot: 'greaves', name: '사슬 각반', icon: 'greaves', power: 2, buy: null, sell: 10 },
  plateGreaves: { kind: 'gear', slot: 'greaves', name: '판금 각반', icon: 'greaves', power: 3, buy: null, sell: 21 },
  leatherBoots: { kind: 'gear', slot: 'boots', name: '가죽 부츠', icon: 'boots', power: 1, buy: 14, sell: 4 },
  chainBoots: { kind: 'gear', slot: 'boots', name: '사슬 부츠', icon: 'boots', power: 2, buy: null, sell: 10 },
  plateBoots: { kind: 'gear', slot: 'boots', name: '판금 부츠', icon: 'boots', power: 3, buy: null, sell: 21 },
  clothHood: { kind: 'gear', slot: 'helm', name: '천 두건', icon: 'hood', power: 0, mana: 1, buy: 14, sell: 4 },
  clothGloves: { kind: 'gear', slot: 'gloves', name: '천 장갑', icon: 'gloves', power: 0, mana: 1, buy: 14, sell: 4 },
  hideBelt: { kind: 'gear', slot: 'belt', name: '가죽 벨트', icon: 'belt', power: 0, maxHp: 4, buy: 18, sell: 5 },
  vitalBelt: { kind: 'gear', slot: 'belt', name: '체력의 벨트', icon: 'belt', power: 0, vitality: 2, buy: null, sell: 14 },
  recoveryBelt: { kind: 'gear', slot: 'belt', name: '회복의 벨트', icon: 'belt', power: 0, vitality: 3, hpRegen: 1, buy: null, sell: 28 },
  copperNecklace: { kind: 'gear', slot: 'necklace', name: '구리 목걸이', icon: 'necklace', power: 0, maxMp: 4, buy: 18, sell: 5 },
  manaNecklace: { kind: 'gear', slot: 'necklace', name: '마나의 목걸이', icon: 'necklace', power: 0, mana: 2, buy: null, sell: 14 },
  springNecklace: { kind: 'gear', slot: 'necklace', name: '회복의 목걸이', icon: 'necklace', power: 0, mana: 3, mpRegen: 1, buy: null, sell: 28 },
  copperEarring: { kind: 'gear', slot: 'earring', name: '구리 귀걸이', icon: 'earring', power: 0, maxHp: 3, buy: 16, sell: 4 },
  guardEarring: { kind: 'gear', slot: 'earring', name: '수호의 귀걸이', icon: 'earring', power: 1, buy: null, sell: 12 },
  sageEarring: { kind: 'gear', slot: 'earring', name: '마력의 귀걸이', icon: 'earring', power: 0, magic: 3, buy: null, sell: 25 },
  strengthRing: { kind: 'gear', slot: 'ring', name: '힘의 반지', icon: 'ring', power: 0, strength: 1, buy: 20, sell: 5 },
  agilityRing: { kind: 'gear', slot: 'ring', name: '민첩의 반지', icon: 'ring', power: 0, agility: 2, buy: null, sell: 13 },
  magicRing: { kind: 'gear', slot: 'ring', name: '마력의 반지', icon: 'ring', power: 0, magic: 3, buy: null, sell: 25 },
  mightRing: { kind: 'gear', slot: 'ring', name: '괴력의 반지', icon: 'ring', power: 0, strength: 3, buy: null, sell: 25 },
} as const satisfies Record<string, GearSpec>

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
  if (kind !== 'ring') return equipped[kind] === gear.id ? kind : undefined
  if (equipped.ringLeft === gear.id) return 'ringLeft'
  if (equipped.ringRight === gear.id) return 'ringRight'
}

// Both the shop comparison and equipping a new copy use this destination.
export function equipDestination(equipped: Equipment, item: GearId): GearSlot {
  const kind = GEAR_ITEMS[item].slot
  if (kind !== 'ring') return kind
  return equipped.ringLeft !== null && equipped.ringRight === null ? 'ringRight' : 'ringLeft'
}

export function gearName(gear: Gear): string {
  return (gear.level ? `+${gear.level} ` : '') + GEAR_ITEMS[gear.item].name
}

export function enhancementType(item: GearId) {
  return GEAR_TYPES[GEAR_ITEMS[item].slot].scroll
}

export function gearPower(gear: Gear): number {
  const type = enhancementType(gear.item)
  return GEAR_ITEMS[gear.item].power + (type ? gear.level * ENHANCEMENT[type].bonus : 0)
}

export function enhancementChance(type: keyof typeof ENHANCEMENT, targetLevel: number): number {
  const { safe, chances } = ENHANCEMENT[type]
  return targetLevel <= safe ? 1 : chances[Math.min(targetLevel - safe - 1, chances.length - 1)]
}

export function gearSpec(item: GearId): GearSpec {
  return GEAR_ITEMS[item]
}
