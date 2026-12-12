import { ITEMS } from '../../shared/src/content.js'
import type { ItemId } from '../../shared/src/content.js'
import { MAP_SIZE } from '../../shared/src/map.js'
import { CHAT_MAX_LENGTH, cleanName } from '../../shared/src/protocol.js'
import type { ClientMessage } from '../../shared/src/protocol.js'

function isCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < MAP_SIZE
}

function isItem(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(ITEMS, value)
}

export function parseMessage(text: string): ClientMessage | undefined {
  let value: Record<string, unknown>
  try {
    value = JSON.parse(text)
  } catch {
    return
  }
  if (!value || typeof value !== 'object') return
  const { type, name, x, y, id, item } = value
  switch (type) {
    case 'join':
      if (typeof name === 'string') return { type, name: cleanName(name) ?? '' }
      break
    case 'move':
      if (isCoordinate(x) && isCoordinate(y)) return { type, x, y }
      break
    case 'attack':
    case 'pickup':
      if (typeof id === 'string' && /^[md][0-9]{1,12}$/.test(id)) return { type, id }
      break
    case 'equip':
    case 'use':
      if (isItem(item)) return { type, item }
      break
    case 'chat':
      if (typeof value.text === 'string') {
        const text = value.text.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').trim()
        if (text) return { type, text: Array.from(text).slice(0, CHAT_MAX_LENGTH).join('') }
      }
      break
  }
}
