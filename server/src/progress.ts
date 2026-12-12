import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ITEMS, maxHp, xpNeeded } from '../../shared/src/content.js'
import type { Inventory, ItemId, WeaponId } from '../../shared/src/content.js'
import { isWalkable, SPAWN } from '../../shared/src/map.js'
import type { Point } from '../../shared/src/map.js'

export interface Progress {
  level: number
  xp: number
  gold: number
  inventory: Inventory
  weapon: WeaponId | null
  tile: Point
  hp: number
}

export function freshProgress(): Progress {
  return { level: 1, xp: 0, gold: 0, inventory: { emberTonic: 2 }, weapon: null, tile: SPAWN, hp: maxHp(1) }
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

export class ProgressStore {
  constructor(private folder: string) {
    mkdirSync(folder, { recursive: true })
  }

  private file(name: string) {
    const key = createHash('sha256').update(name.toLowerCase()).digest('hex')
    return join(this.folder, key + '.json')
  }

  read(name: string): Progress {
    let data: Partial<Progress> | null
    try {
      data = JSON.parse(readFileSync(this.file(name), 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return freshProgress()
      throw error
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid progress file')
    const level = count(data.level) || 1
    const inventory: Inventory = {}
    for (const key of Object.keys(ITEMS) as ItemId[]) {
      const amount = count(data.inventory?.[key])
      if (amount) inventory[key] = amount
    }
    const weapon = data.weapon === 'bronzeSplinter' || data.weapon === 'duskBrand' ? data.weapon : null
    return {
      level,
      xp: Math.min(count(data.xp), xpNeeded(level) - 1),
      gold: count(data.gold),
      inventory,
      weapon: weapon && inventory[weapon] ? weapon : null,
      tile: data.tile && Number.isInteger(data.tile.x) && Number.isInteger(data.tile.y) && isWalkable(data.tile)
        ? data.tile : SPAWN,
      hp: Math.min(count(data.hp) || maxHp(level), maxHp(level)),
    }
  }

  write(name: string, progress: Progress) {
    const file = this.file(name)
    const temp = file + '.tmp'
    writeFileSync(temp, JSON.stringify(progress) + '\n', { mode: 0o600 })
    renameSync(temp, file)
  }
}
