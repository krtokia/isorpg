import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isGear, ITEM_IDS, ITEMS, maxHp, QUICKBAR_SIZE, SPEED_BUFFS, xpNeeded } from '../../shared/src/content.js'
import type { BuffId, BuffTimes, ConsumableId, Equipment, Gear, Inventory, WeaponId } from '../../shared/src/content.js'
import { DEFAULT_AUTO, parseAutoSettings } from '../../shared/src/auto.js'
import type { AutoSettings } from '../../shared/src/auto.js'
import { FIELD_MAP, isMapId, isWalkable, SPAWN } from '../../shared/src/map.js'
import type { MapId, Point } from '../../shared/src/map.js'

export interface Progress {
  level: number
  xp: number
  gold: number
  inventory: Inventory
  gear: Gear[]
  equipped: Equipment
  nextGearId: number
  quickbar: (ConsumableId | null)[]
  buffs: BuffTimes
  map: MapId
  autoSettings: AutoSettings
  tile: Point
  hp: number
}

export function freshProgress(): Progress {
  return {
    level: 1, xp: 0, gold: 0, inventory: { emberTonic: 2 }, gear: [],
    equipped: { weapon: null, armor: null }, nextGearId: 1,
    quickbar: Array.from({ length: QUICKBAR_SIZE }, (_, index) => index === 0 ? 'emberTonic' : null),
    buffs: {}, map: FIELD_MAP, autoSettings: { ...DEFAULT_AUTO }, tile: SPAWN, hp: maxHp(1),
  }
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

export function restoreBag(data: Partial<Progress> & { weapon?: WeaponId | null }) {
  const inventory: Inventory = {}
  const gear: Gear[] = []
  const ids = new Set<number>()
  let nextGearId = count(data.nextGearId) || 1
  if (Array.isArray(data.gear)) {
    for (const entry of data.gear) {
      if (!entry || !Object.hasOwn(ITEMS, entry.item) || !isGear(entry.item) || !count(entry.id) || ids.has(entry.id)) continue
      gear.push({ id: entry.id, item: entry.item, level: count(entry.level) })
      ids.add(entry.id)
      nextGearId = Math.max(nextGearId, entry.id + 1)
    }
  }
  for (const item of ITEM_IDS) {
    const amount = count(data.inventory?.[item])
    if (!amount) continue
    if (isGear(item)) {
      for (let copy = 0; copy < amount; copy++) gear.push({ id: nextGearId++, item, level: 0 })
    } else {
      inventory[item] = amount
    }
  }
  const equipped = {
    weapon: gear.find(entry => entry.id === data.equipped?.weapon && ITEMS[entry.item].slot === 'weapon')?.id
      ?? gear.find(entry => entry.item === data.weapon)?.id ?? null,
    armor: gear.find(entry => entry.id === data.equipped?.armor && ITEMS[entry.item].slot === 'armor')?.id ?? null,
  }
  return { inventory, gear, equipped, nextGearId }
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
    let data: (Partial<Progress> & { weapon?: WeaponId | null }) | null
    try {
      data = JSON.parse(readFileSync(this.file(name), 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return freshProgress()
      throw error
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid progress file')
    const level = count(data.level) || 1
    const quickbar = Array.isArray(data.quickbar) ? Array.from({ length: QUICKBAR_SIZE }, (_, index) => {
      const item = data.quickbar?.[index]
      return typeof item === 'string' && Object.hasOwn(ITEMS, item) && !isGear(item) ? item : null
    }) : freshProgress().quickbar
    const buffs: BuffTimes = {}
    for (const buff of Object.keys(SPEED_BUFFS) as BuffId[]) {
      const ms = Math.min(count(data.buffs?.[buff]), SPEED_BUFFS[buff].duration)
      if (ms) buffs[buff] = ms
    }
    const savedMap = isMapId(data.map) ? data.map : FIELD_MAP
    const tile = data.tile && Number.isInteger(data.tile.x) && Number.isInteger(data.tile.y)
      && isWalkable(data.tile, savedMap) ? data.tile : undefined
    return {
      level,
      xp: Math.min(count(data.xp), xpNeeded(level) - 1),
      gold: count(data.gold),
      ...restoreBag(data),
      quickbar,
      buffs,
      map: tile ? savedMap : FIELD_MAP,
      autoSettings: parseAutoSettings(data.autoSettings) ?? { ...DEFAULT_AUTO },
      tile: tile ?? SPAWN,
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
