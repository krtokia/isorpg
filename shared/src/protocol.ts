import type { Race } from './combat.js'
import type { MonsterSize } from './melee.js'
import type { BossPattern } from './floors.js'
import type { MorphId } from './morph.js'
import type { DestinationId } from './travel.js'
import type { DerivedStats, Stat, Stats } from './stats.js'
import type { Job, SkillId } from './skills.js'
import type { Binding, BuffTimes, ConsumableId, Equipment, Gear, GearSlot, Inventory, ItemId, ITEMS, WeaponId, Loot, MonsterKind, ScrollId } from './content.js'
import type { MapId, Point } from './map.js'
import type { AutoAction, AutoSettings } from './auto.js'

export const MAX_MESSAGE_BYTES = 1024
export const MAX_MESSAGES_PER_SECOND = 16
export const CHAT_MAX_LENGTH = 120

export function cleanName(value: string): string | null {
  const name = value.trim().normalize('NFC')
  return /^[가-힣A-Za-z0-9]{2,12}$/.test(name) ? name : null
}

export const CHARACTER_LIMIT = 4

export function accountId(input: string): string | null {
  const id = input.normalize('NFC')
  return /^[가-힣A-Za-z0-9]{2,16}$/.test(id) ? id.toLowerCase() : null
}

export const limitPassword = (input: string) => Array.from(input).slice(0, 128).join('')

export interface CharacterSummary {
  slot: number
  name: string
  job: Job
  level: number
  location: string
}

export type LobbyMessage =
  | { type: 'register'; id: string; password: string }
  | { type: 'login'; id: string; password: string }
  | { type: 'resume'; token: string }
  | { type: 'createCharacter'; name: string; job: Job; allocation: Stats; slot?: number }
  | { type: 'deleteCharacter'; name: string; confirmation: string }
  | { type: 'enter'; name: string }
  | { type: 'leave' | 'logout' }

export type ClientMessage = LobbyMessage | GameMessage

export type GameMessage =
  | { type: 'move'; x: number; y: number }
  | { type: 'attack'; id: string }
  | { type: 'pickup'; id: string }
  | { type: 'equip'; gearId: number; slot?: GearSlot }
  | { type: 'equip'; item: ItemId }
  | { type: 'use'; item: ItemId }
  | { type: 'quickBind'; slot: number; item: Binding | null }
  | { type: 'quickUse'; slot: number; id?: string; point?: Point }
  | { type: 'enhance'; scroll: ScrollId; gearId: number; level: number; confirmRisk: boolean }
  | { type: 'morph'; form: MorphId }
  | { type: 'cancelMorph' }
  | { type: 'travel'; destination: DestinationId }
  | { type: 'allocate'; stat: Stat }
  | { type: 'resetStats'; cost: number }
  | { type: 'autoToggle' }
  | { type: 'autoSettings'; settings: AutoSettings }
  | { type: 'shopOpen' }
  | { type: 'shopClose' }
  | { type: 'buy'; item: ItemId }
  | { type: 'sell'; item: ConsumableId }
  | { type: 'sell'; gearId: number }
  | { type: 'chat'; text: string }

export interface PlayerView extends Point {
  id: string
  name: string
  job: Job
  direction: number
  hp: number
  maxHp: number
  level: number
  morph: MorphId | null
  bloodRush?: boolean
  ward: boolean
  hasted: boolean
  casting: boolean
  orb?: boolean
  shield: boolean
  reflectShield?: boolean
  stunned?: boolean
  weapon: (typeof ITEMS)[WeaponId]['icon'] | null
  helm: 'helm' | 'hood' | 'manaHelm' | 'manor_helm' | null
  manorPieces?: string
  trophySlots?: { weapon: boolean; helm: boolean; armor: boolean }
  armored: boolean
  glow: number
}

export interface BossWarning { pattern: BossPattern; at: Point; radius: number; tiles?: Point[] }

export interface MonsterView extends Point {
  id: string
  shadowless?: boolean
  warning?: BossWarning
  enraged?: boolean
  healing?: boolean
  stunned: boolean
  slowed: boolean
  kind: MonsterKind
  race: Race
  size: MonsterSize
  direction: number
  hp: number
  maxHp: number
}

export type DropView = Point & Loot & { id: string; pileIndex: number }

export interface SelfView extends DerivedStats {
  morphRemainingMs: number
  lastMorph: MorphId | null
  allocated: Stats
  creationPending: boolean
  points: number
  resetCost: number
  freeReset: boolean
  xp: number
  nextXp: number
  gold: number
  inventory: Inventory
  gear: Gear[]
  equipped: Equipment
  bagSlots: number
  bagCapacity: number
  mp: number
  skills: SkillId[]
  wards: Partial<Record<SkillId, number>>
  quickbar: (Binding | null)[]
  cooldowns: Partial<Record<Binding, number>>
  buffs: BuffTimes
  shop: boolean
  safe: boolean
  stunnedMs?: number
  auto: { settings: AutoSettings; action: AutoAction | null; hint?: string; target?: string }
}

export type GameEvent =
  | { kind: 'skill'; skill: SkillId | 'bolt' | 'arrow' | 'darkBolt' | 'stone'; caster: string; target: string; from: Point; at: Point }
  | { kind: 'bossCast'; pattern: BossPattern; target: string; from: Point; at: Point }
  | { kind: 'hit'; attacker: string; target: string; at: Point; damage: number; blocked?: boolean; critical?: boolean; poison?: boolean; reduced?: boolean; reflect?: boolean; stun?: boolean }
  | { kind: 'revive'; target: string; at: Point; amount: number }
  | { kind: 'death'; target: string; at: Point }
  | { kind: 'respawn'; target: string; at: Point }
  | { kind: 'morph'; target: string; at: Point }
  | { kind: 'level'; target: string; at: Point }
  | { kind: 'rushHp'; target: string; at: Point; amount: number }
  | { kind: 'heal'; source?: 'ash_breath'; target: string; at: Point; amount: number }
  | { kind: 'return'; target: string; at: Point }
  | { kind: 'enhance'; target: string; at: Point; success: boolean; retained?: boolean; text: string; announce: boolean }
  | { kind: 'notice'; target: string; at: Point; text: string }

export type ServerMessage =
  | { type: 'roster'; account: string; characters: CharacterSummary[]; token?: string }
  | { type: 'signedOut'; text?: string }
  | { type: 'welcome'; id: string; openStats?: boolean }
  | { type: 'state'; tick: number; map: MapId; online: number; players: PlayerView[]; monsters: MonsterView[];
      drops: DropView[]; self: SelfView; events: GameEvent[]; announcements: string[] }
  | { type: 'chat'; name: string; text: string }
  | { type: 'notice'; text: string }
  | { type: 'chooseMorph' }
  | { type: 'chooseDestination' }
  | { type: 'chooseEnhancement'; scroll: ScrollId }
  | { type: 'error'; text: string }
