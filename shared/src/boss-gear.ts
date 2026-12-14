import { melee } from './melee.js'
import type { DungeonBoss } from './floors.js'
import type { GearSpec } from './gear.js'

function relic<const S extends GearSpec['slot'], const I extends string>(slot: S, icon: I, name: string,
  power: number, bonuses: Partial<Pick<GearSpec, 'strength' | 'agility' | 'magic' | 'vitality' | 'mana' | 'hpRegen' | 'mpRegen' | 'maxHp' | 'maxMp' | 'bagBonus'>> = {}) {
  return { kind: 'gear' as const, slot, icon, name, power, buy: null, sell: 90 + 2 * power, ...bonuses }
}

export const BOSS_GEAR = {
  poolDiadem: relic('helm', 'helm', '물방울 왕관', 5, { mana: 2 }),
  poolLoop: relic('ring', 'ring', '고인물의 가락지', 0, { magic: 4 }),
  poolSash: relic('belt', 'belt', '물결 허리띠', 0, { bagBonus: 8, vitality: 4, hpRegen: 1 }),
  nightBlade: { ...relic('weapon', 'greatblade', '밤철 대검', 24), melee: melee('greatsword', 27, 45) },
  nightPlate: relic('armor', 'mail', '밤철 흉갑', 20),
  nightClasp: relic('necklace', 'necklace', '검은 맹세의 목걸이', 0, { mana: 5, mpRegen: 2 }),
  shaleFists: relic('gloves', 'gloves', '겹바위 주먹', 7, { strength: 2 }),
  shaleTreads: relic('boots', 'boots', '돌기둥 장화', 7),
  shaleLobe: relic('earring', 'earring', '층돌 귀걸이', 3, { vitality: 3 }),
  ribHelm: relic('helm', 'helm', '뼈마디 투구', 8),
  ribWand: relic('weapon', 'staff', '긴등뼈 지팡이', 15, { magic: 12 }),
  ribGreaves: relic('greaves', 'greaves', '갈비뼈 각반', 8),
  veilRobe: relic('armor', 'robe', '그늘실 법의', 20, { mana: 5 }),
  veilBand: relic('ring', 'ring', '실매듭 반지', 0, { agility: 6, magic: 3 }),
  veilCord: relic('belt', 'belt', '그늘실 띠', 0, { bagBonus: 8, vitality: 5, maxHp: 22 }),
  kilnBlade: { ...relic('weapon', 'blade', '도가니 칼날', 28), melee: melee('sword', 31, 25) },
  kilnMitts: relic('gloves', 'gloves', '불집 장갑', 9),
  kilnDrop: relic('earring', 'earring', '불씨 귀고리', 0, { magic: 7, maxMp: 15 }),
  rimeBoots: relic('boots', 'boots', '서리발 장화', 9, { agility: 2 }),
  rimeScale: relic('armor', 'mail', '얼음비늘 갑주', 23),
  rimeFang: relic('necklace', 'necklace', '서리송곳 목걸이', 0, { mana: 6, mpRegen: 3 }),
  stagCrown: relic('helm', 'helm', '쇠가지 투구', 10, { strength: 2 }),
  stagShins: relic('greaves', 'greaves', '쇠굽 각반', 10),
  stagRing: relic('ring', 'ring', '뿔마디 반지', 0, { strength: 7, vitality: 3 }),
  prismRod: relic('weapon', 'staff', '수정날개 홀', 19, { magic: 15 }),
  prismHood: relic('helm', 'hood', '나방비늘 두건', 9, { mana: 6 }),
  prismTear: relic('earring', 'earring', '겹눈 귀걸이', 0, { magic: 8, mpRegen: 2 }),
  riftEdge: { ...relic('weapon', 'greatblade', '단층 가름날', 33), melee: melee('greatsword', 37, 55) },
  riftMail: relic('armor', 'mail', '큰아귀 등갑', 26, { vitality: 3 }),
  riftBelt: relic('belt', 'belt', '단층 사슬띠', 0, { bagBonus: 8, vitality: 7, maxHp: 35, hpRegen: 2 }),
} satisfies Record<string, GearSpec>

export const TROPHIES = {
  poolCrown: ['poolDiadem', 'poolLoop', 'poolSash'], vaultKnight: ['nightBlade', 'nightPlate', 'nightClasp'],
  shaleGiant: ['shaleFists', 'shaleTreads', 'shaleLobe'], ribWarden: ['ribHelm', 'ribWand', 'ribGreaves'],
  veilSpinner: ['veilRobe', 'veilBand', 'veilCord'], kilnHeart: ['kilnBlade', 'kilnMitts', 'kilnDrop'],
  rimeWing: ['rimeBoots', 'rimeScale', 'rimeFang'], ironStag: ['stagCrown', 'stagShins', 'stagRing'],
  prismMoth: ['prismRod', 'prismHood', 'prismTear'], riftMaw: ['riftEdge', 'riftMail', 'riftBelt'],
} as const satisfies Record<DungeonBoss, readonly [keyof typeof BOSS_GEAR, keyof typeof BOSS_GEAR, keyof typeof BOSS_GEAR]>

export function isTrophy(item: string): item is keyof typeof BOSS_GEAR { return Object.hasOwn(BOSS_GEAR, item) }
