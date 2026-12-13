import { isMorph, MORPHS, MORPH_DURATION_MS } from '../../shared/src/morph.js'
import type { MorphId } from '../../shared/src/morph.js'
import { isJob, isSkill, SKILLS } from '../../shared/src/skills.js'
import type { Job, SkillId } from '../../shared/src/skills.js'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isGear, ITEM_IDS, ITEMS, QUICKBAR_SIZE, SPEED_BUFFS, xpNeeded } from '../../shared/src/content.js'
import type { Stats } from '../../shared/src/stats.js'
import { deriveStats, maxHp, maxMp, noAllocation, pointsLeft, STAT_KEYS } from '../../shared/src/stats.js'
import type { BuffId, BuffTimes, Binding, Equipment, Gear, Inventory, WeaponId } from '../../shared/src/content.js'
import { DEFAULT_AUTO, parseAutoSettings } from '../../shared/src/auto.js'
import type { AutoSettings } from '../../shared/src/auto.js'
import { FIELD_MAP, isMapId, isWalkable, SPAWN } from '../../shared/src/map.js'
import type { MapId, Point } from '../../shared/src/map.js'

export interface Progress {
  morph: MorphId | null
  morphRemainingMs: number
  lastMorph: MorphId | null
  allocated: Stats
  freeReset: boolean
  statNoticePending: boolean
  job: Job
  skills: SkillId[]
  mp: number
  wards: Partial<Record<SkillId, number>>
  skillCooldowns: Partial<Record<SkillId, number>>
  level: number
  xp: number
  gold: number
  inventory: Inventory
  gear: Gear[]
  equipped: Equipment
  nextGearId: number
  quickbar: (Binding | null)[]
  buffs: BuffTimes
  map: MapId
  autoSettings: AutoSettings
  tile: Point
  hp: number
}

export function freshProgress(job: Job = 'keeper'): Progress {
  return {
    morph: null, morphRemainingMs: 0, lastMorph: null,
    allocated: noAllocation(), freeReset: false, statNoticePending: false,
    job, mp: maxMp(1, job), skills: [], wards: {}, skillCooldowns: {},
    level: 1, xp: 0, gold: 0, inventory: { emberTonic: 2 }, gear: [],
    equipped: { weapon: null, armor: null }, nextGearId: 1,
    quickbar: Array.from({ length: QUICKBAR_SIZE }, (_, index) => index === 0 ? 'emberTonic' : null),
    buffs: {}, map: FIELD_MAP, autoSettings: { ...DEFAULT_AUTO }, tile: SPAWN, hp: maxHp(1, job),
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

  exists(name: string) {
    return existsSync(this.file(name))
  }

  read(name: string, newJob: Job = 'keeper'): Progress {
    let data: (Partial<Progress> & { weapon?: WeaponId | null }) | null
    try {
      data = JSON.parse(readFileSync(this.file(name), 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return freshProgress(newJob)
      throw error
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid progress file')
    const level = count(data.level) || 1
    const job = isJob(data.job) ? data.job : 'keeper'
    const skills = Array.isArray(data.skills) ? [...new Set(data.skills.filter(id => isSkill(id)
      && SKILLS[id].job === job && SKILLS[id].level <= level))] : []
    const wards: Progress['wards'] = {}, skillCooldowns: Progress['skillCooldowns'] = {}
    for (const id of skills) {
      const spec = SKILLS[id]
      const cd = Math.min(count(data.skillCooldowns?.[id]), spec.cooldown)
      if (cd) skillCooldowns[id] = cd
      if (spec.effect.kind === 'ward') {
        const remaining = Math.min(count(data.wards?.[id]), spec.effect.duration)
        if (remaining) wards[id] = remaining
      }
    }
    const quickbar = Array.isArray(data.quickbar) ? Array.from({ length: QUICKBAR_SIZE }, (_, index) => {
      const item = data.quickbar?.[index]
      if (isSkill(item)) return skills.includes(item) ? item : null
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
    const legacy = data.allocated === undefined
    const allocated = noAllocation()
    if (!legacy) {
      for (const key of STAT_KEYS) allocated[key] = count(data.allocated?.[key])
      if (pointsLeft(level, allocated) < 0) throw new Error('Invalid stat allocation')
    }
    const eligible = (id: unknown) => isMorph(id) && MORPHS[id].level <= level ? id : null
    const remaining = Math.min(count(data.morphRemainingMs), MORPH_DURATION_MS)
    const morph = remaining ? eligible(data.morph) : null
    const bag = restoreBag(data)
    const limits = deriveStats({ job, level, allocated, ...bag })
    return {
      morph, morphRemainingMs: morph ? remaining : 0, lastMorph: eligible(data.lastMorph),
      allocated, freeReset: legacy || data.freeReset === true, statNoticePending: legacy || data.statNoticePending === true,
      level, job, skills, wards, skillCooldowns,
      mp: Math.min(data.mp === undefined ? limits.maxMp : count(data.mp), limits.maxMp),
      xp: Math.min(count(data.xp), xpNeeded(level) - 1),
      gold: count(data.gold),
      ...bag,
      quickbar,
      buffs,
      map: tile ? savedMap : FIELD_MAP,
      autoSettings: parseAutoSettings(data.autoSettings) ?? { ...DEFAULT_AUTO },
      tile: tile ?? SPAWN,
      hp: Math.min(count(data.hp) || limits.maxHp, limits.maxHp),
    }
  }

  write(name: string, progress: Progress) {
    const file = this.file(name)
    const temp = file + '.tmp'
    writeFileSync(temp, JSON.stringify(progress) + '\n', { mode: 0o600 })
    renameSync(temp, file)
  }
}
