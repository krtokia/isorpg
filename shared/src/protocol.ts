import type { Inventory, ItemId, Loot, MonsterKind, WeaponId } from './content.js'
import type { Point } from './map.js'

export const MAX_MESSAGE_BYTES = 1024
export const MAX_MESSAGES_PER_SECOND = 16
export const CHAT_MAX_LENGTH = 120

export function cleanName(value: string): string | null {
  const name = value.trim().normalize('NFC')
  return /^[가-힣A-Za-z0-9]{2,12}$/.test(name) ? name : null
}

export type ClientMessage =
  | { type: 'join'; name: string }
  | { type: 'move'; x: number; y: number }
  | { type: 'attack'; id: string }
  | { type: 'pickup'; id: string }
  | { type: 'equip'; item: ItemId }
  | { type: 'use'; item: ItemId }
  | { type: 'chat'; text: string }

export interface PlayerView extends Point {
  id: string
  name: string
  direction: number
  hp: number
  maxHp: number
  level: number
}

export interface MonsterView extends Point {
  id: string
  kind: MonsterKind
  direction: number
  hp: number
  maxHp: number
}

export type DropView = Point & Loot & { id: string }

export interface SelfView {
  xp: number
  nextXp: number
  gold: number
  inventory: Inventory
  weapon: WeaponId | null
  attack: number
  safe: boolean
}

export type GameEvent =
  | { kind: 'hit'; attacker: string; target: string; at: Point; damage: number }
  | { kind: 'death'; target: string; at: Point }
  | { kind: 'respawn'; target: string; at: Point }
  | { kind: 'level'; target: string; at: Point }
  | { kind: 'heal'; target: string; at: Point; amount: number }

export type ServerMessage =
  | { type: 'welcome'; id: string }
  | { type: 'state'; tick: number; players: PlayerView[]; monsters: MonsterView[];
      drops: DropView[]; self: SelfView; events: GameEvent[] }
  | { type: 'chat'; name: string; text: string }
  | { type: 'error'; text: string }
