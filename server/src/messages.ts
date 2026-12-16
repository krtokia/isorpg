import { isMorph } from '../../shared/src/morph.js'
import { isDestination } from '../../shared/src/travel.js'
import { validCreation, STAT_NAMES } from '../../shared/src/stats.js'
import type { Stat } from '../../shared/src/stats.js'
import { isJob, isSkill } from '../../shared/src/skills.js'
import { isGear, isScroll, SLOT_TYPES, ITEMS, QUICKBAR_SIZE } from '../../shared/src/content.js'
import type { GearSlot, ItemId } from '../../shared/src/content.js'
import { parseAutoSettings } from '../../shared/src/auto.js'
import { MAX_MAP_SIZE } from '../../shared/src/map.js'
import { CHAT_MAX_LENGTH } from '../../shared/src/protocol.js'
import type { ClientMessage } from '../../shared/src/protocol.js'

function isCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < MAX_MAP_SIZE
}

function isItem(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(ITEMS, value)
}

function isInteger(value: unknown, minimum = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
}

function isQuickSlot(value: unknown): value is number {
  return isInteger(value) && value < QUICKBAR_SIZE
}

export function parseMessage(text: string): ClientMessage | undefined {
  let value: Record<string, unknown>
  try {
    value = JSON.parse(text)
  } catch {
    return
  }
  if (!value || typeof value !== 'object') return
  const { type, name, x, y, id, item, slot, gearId, scroll, level, confirmRisk } = value
  switch (type) {
    case 'register':
    case 'login':
      if (typeof id === 'string' && typeof value.password === 'string') return { type, id, password: value.password }
      break
    case 'resume':
      if (typeof value.token === 'string') return { type, token: value.token }
      break
    case 'enter':
      if (typeof name === 'string') return { type, name }
      break
    case 'createCharacter':
      if (typeof name === 'string' && isJob(value.job) && validCreation(value.job, value.allocation) && (slot === undefined || isInteger(slot))) {
        return { type, name, job: value.job, allocation: value.allocation, slot }
      }
      break
    case 'deleteCharacter':
      if (typeof name === 'string' && typeof value.confirmation === 'string') return { type, name, confirmation: value.confirmation }
      break
    case 'leave':
    case 'logout':
      return { type }
    case 'move':
      if (isCoordinate(x) && isCoordinate(y)) return { type, x, y }
      break
    case 'attack':
    case 'pickup':
      if (typeof id === 'string' && /^[md][0-9]{1,12}$/.test(id)) return { type, id }
      break
    case 'equip':
      if (slot !== undefined) {
        if (isInteger(gearId, 1) && typeof slot === 'string' && Object.hasOwn(SLOT_TYPES, slot)) {
          return { type, gearId, slot: slot as GearSlot }
        }
        break
      }
      if (isInteger(gearId, 1)) return { type, gearId }
      if (isItem(item) && isGear(item)) return { type, item }
      break
    case 'use':
      if (isItem(item)) return { type, item }
      break
    case 'buy':
      if (isItem(item)) return { type, item }
      break
    case 'quickBind':
      if (isQuickSlot(slot) && (item === null || isSkill(item) || (isItem(item) && !isGear(item)))) return { type, slot, item }
      break
    case 'quickUse':
      if (isQuickSlot(slot)) {
        const point = value.point as Partial<{ x: number; y: number }> | undefined
        if (point !== undefined && (!point || !isCoordinate(point.x) || !isCoordinate(point.y))) return
        if (id !== undefined && (typeof id !== 'string' || !/^m[0-9]{1,12}$/.test(id))) return
        return { type, slot, ...(id && { id }), ...(point && { point: { x: point.x!, y: point.y! } }) }
      }
      break
    case 'autoSettings': {
      const settings = parseAutoSettings(value.settings)
      if (settings) return { type, settings }
      break
    }
    case 'allocate':
      if (typeof value.stat === 'string' && Object.hasOwn(STAT_NAMES, value.stat)) return { type, stat: value.stat as Stat }
      break
    case 'resetStats':
      if (isInteger(value.cost)) return { type, cost: value.cost }
      break
    case 'morph':
      if (isMorph(value.form)) return { type, form: value.form }
      break
    case 'travel':
      if (isDestination(value.destination)) return { type, destination: value.destination }
      break
    case 'cancelMorph':
    case 'autoToggle':
    case 'shopOpen':
    case 'shopClose':
      return { type }
    case 'sell':
      if (isInteger(gearId, 1)) return { type, gearId }
      if (isItem(item) && !isGear(item)) return { type, item }
      break
    case 'enhance':
      if (isItem(scroll) && isScroll(scroll) && isInteger(gearId, 1) && isInteger(level) && typeof confirmRisk === 'boolean') {
        return { type, scroll, gearId, level, confirmRisk }
      }
      break
    case 'chat':
      if (typeof value.text === 'string') {
        const text = value.text.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').trim()
        if (text) return { type, text: Array.from(text).slice(0, CHAT_MAX_LENGTH).join('') }
      }
      break
  }
}
