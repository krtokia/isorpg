import { isMorph, MORPHS, MORPH_DURATION_MS } from '../../shared/src/morph.js'
import type { MorphId } from '../../shared/src/morph.js'
import { isJob, isSkill, learnedSkills, SKILLS } from '../../shared/src/skills.js'
import type { Job, SkillId } from '../../shared/src/skills.js'
import { AccountError, archive, digest, writeJson } from './files.js'
import { CHARACTER_LIMIT, cleanName } from '../../shared/src/protocol.js'
import type { CharacterSummary } from '../../shared/src/protocol.js'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { acceptsGear, isTwoHanded, gearSpec, emptyEquipment, enhancementType, GEAR_SLOTS, isGear, ITEM_IDS, ITEMS, LEVEL_CAP, QUICKBAR_SIZE, BUFFS, xpNeeded, legacyXpNeeded } from '../../shared/src/content.js'
import type { Stats } from '../../shared/src/stats.js'
import { CREATION_POINTS, deriveStats, spentPoints, starterEquipment, validCreation, maxHp, maxMp, noAllocation, pointsLeft, STAT_KEYS } from '../../shared/src/stats.js'
import type { BuffId, BuffTimes, Binding, Equipment, Gear, Inventory, WeaponId } from '../../shared/src/content.js'
import { DEFAULT_AUTO, parseAutoSettings } from '../../shared/src/auto.js'
import type { AutoSettings } from '../../shared/src/auto.js'
import { areaName, FIELD_MAP, isMapId, isWalkable, SPAWN } from '../../shared/src/map.js'
import type { MapId, Point } from '../../shared/src/map.js'

export interface Progress {
  morph: MorphId | null
  morphRemainingMs: number
  lastMorph: MorphId | null
  allocated: Stats
  creationPending: boolean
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
    allocated: noAllocation(), creationPending: true, freeReset: false, statNoticePending: false,
    job, mp: maxMp(1, job), skills: learnedSkills(job, 1, []), wards: {}, skillCooldowns: {},
    level: 1, xp: 0, gold: 0, inventory: { emberTonic: 2 }, gear: [],
    equipped: emptyEquipment(), nextGearId: 1,
    quickbar: Array.from({ length: QUICKBAR_SIZE }, (_, index) => index === 0 ? 'emberTonic' : null),
    buffs: {}, map: FIELD_MAP, autoSettings: { ...DEFAULT_AUTO }, tile: SPAWN, hp: maxHp(1, job),
  }
}

export function starterProgress(job: Job, allocated = noAllocation()): Progress {
  const progress = { ...freshProgress(job), ...starterEquipment(job), allocated: { ...allocated }, nextGearId: 3,
    creationPending: spentPoints(allocated) < CREATION_POINTS }
  const { maxHp, maxMp } = deriveStats(progress)
  return { ...progress, hp: maxHp, mp: maxMp }
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

type SavedBag = Pick<Partial<Progress>, 'gear' | 'inventory' | 'nextGearId'> & {
  equipped?: Partial<Equipment>
  weapon?: WeaponId | null
}

export function restoreBag(data: SavedBag & { job?: Job }) {
  const inventory: Inventory = {}
  const gear: Gear[] = []
  const ids = new Set<number>()
  let nextGearId = count(data.nextGearId) || 1
  if (Array.isArray(data.gear)) {
    for (const entry of data.gear) {
      if (!entry || !Object.hasOwn(ITEMS, entry.item) || !isGear(entry.item) || !count(entry.id) || ids.has(entry.id)) continue
      gear.push({ id: entry.id, item: entry.item, level: enhancementType(entry.item) ? count(entry.level) : 0 })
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
  const equipped = emptyEquipment()
  for (const slot of GEAR_SLOTS) {
    const piece = gear.find(entry => entry.id === data.equipped?.[slot])
    if (!piece || !acceptsGear(slot, piece.item) || Object.values(equipped).includes(piece.id)) continue
    const job = gearSpec(piece.item).job
    if (!job || job === data.job) equipped[slot] = piece.id
  }
  if (equipped.weapon === null && data.weapon) {
    equipped.weapon = gear.find(entry => entry.item === data.weapon && acceptsGear('weapon', entry.item))?.id ?? null
  }
  const weapon = gear.find(piece => piece.id === equipped.weapon)
  const shield = gear.find(piece => piece.id === equipped.shield)
  // A damaged full save may exceed capacity until the owner frees one. Keep every copy.
  if (shield && ((weapon && isTwoHanded(weapon.item)) || (data.job === 'weaver' && gearSpec(shield.item).heavy))) equipped.shield = null
  return { inventory, gear, equipped, nextGearId }
}

export interface OwnedCharacter {
  name: string
  owner: string
  slot: number
}

export class ProgressStore {
  constructor(private folder: string) {
    mkdirSync(folder, { recursive: true })
  }

  private file(name: string) {
    const key = digest(name.toLowerCase())
    return join(this.folder, key + '.json')
  }

  private byOwner = new Map<string, OwnedCharacter[]>()

  loadCharacters(quarantine = false) {
    this.byOwner.clear()
    for (const filename of readdirSync(this.folder)) {
      if (!/^[a-f0-9]{64}\.json$/.test(filename)) continue
      const file = join(this.folder, filename)
      const { name, owner, slot } = JSON.parse(readFileSync(file, 'utf8'))
      if (!owner) {
        if (quarantine) {
          archive(file, join(this.folder, 'legacy'))
          console.info('주인 없는 옛 저장을 legacy/로 옮겼습니다.', filename)
        }
        continue
      }
      if (typeof name !== 'string' || cleanName(name) !== name || this.file(name) !== file || typeof owner !== 'string') {
        throw new Error('캐릭터 저장의 이름 또는 소유 계정이 잘못되었습니다.')
      }
      this.index({ name, owner, slot: this.freeSlot(owner, slot) })
    }
  }

  owned(owner: string, name: string) {
    const character = this.characters(owner).find(c => c.name.toLowerCase() === name.toLowerCase())
    if (!character) throw new AccountError('이 계정의 캐릭터가 아닙니다.')
    return character
  }

  private index(character: OwnedCharacter) {
    const list = [...this.characters(character.owner), character].sort((a, b) => a.slot - b.slot)
    this.byOwner.set(character.owner, list)
  }

  characters(owner: string): readonly OwnedCharacter[] {
    return this.byOwner.get(owner) ?? []
  }

  roster(owner: string): CharacterSummary[] {
    return this.characters(owner).map(({ name, slot }) => {
      const { level, job, map, tile } = this.read(name, owner)
      return { name, slot, level, job, location: areaName(map, tile) }
    })
  }

  private freeSlot(owner: string, requested?: number) {
    const used = new Set(this.characters(owner).map(c => c.slot))
    if (used.size >= CHARACTER_LIMIT) throw new AccountError('캐릭터 네 칸이 가득 찼습니다.')
    let slot = 0
    while (used.has(slot)) slot++
    if (requested === undefined) return slot
    if (!Number.isInteger(requested) || requested < 0 || requested >= CHARACTER_LIMIT || used.has(requested)) {
      throw new AccountError('빈 캐릭터 칸을 선택하세요.')
    }
    return requested
  }

  create(owner: string, input: string, job: Job, allocation: Stats, slot?: number) {
    const name = cleanName(input)
    if (!name) throw new AccountError('이름은 한글·영문·숫자 2~12자로 입력하세요.')
    if (existsSync(this.file(name))) throw new AccountError('이미 사용 중인 캐릭터 이름입니다.')
    if (!validCreation(job, allocation)) throw new AccountError('생성 보너스를 상한 안에서 모두 배분하세요.')
    const character = { name, owner, slot: this.freeSlot(owner, slot) }
    this.write(character, starterProgress(job, allocation))
    this.index(character)
  }

  remove(owner: string, input: string, confirmation: string) {
    const { name } = this.owned(owner, input)
    if (confirmation !== name) throw new AccountError('캐릭터 이름을 그대로 입력하세요.')
    archive(this.file(name), join(this.folder, 'deleted'))
    this.byOwner.set(owner, this.characters(owner).filter(c => c.name !== name))
  }

  read(name: string, owner?: string): Progress {
    const data: Omit<Partial<Progress>, 'equipped'> & SavedBag & { owner?: string; name?: string } = JSON.parse(readFileSync(this.file(name), 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid progress file')
    if (owner !== undefined && (data.owner !== owner || data.name !== name)) throw new AccountError('캐릭터 소유 정보를 확인할 수 없습니다.')
    const savedLevel = count(data.level) || 1
    const level = Math.min(savedLevel, LEVEL_CAP)
    const job = isJob(data.job) ? data.job : 'keeper'
    const skills = learnedSkills(job, level, Array.isArray(data.skills) ? data.skills : [])
    const wards: Progress['wards'] = {}, skillCooldowns: Progress['skillCooldowns'] = {}
    for (const id of skills) {
      const spec = SKILLS[id]
      const cd = Math.min(count(data.skillCooldowns?.[id]), spec.cooldown)
      if (cd) skillCooldowns[id] = cd
      if (spec.effect.kind === 'ward' || spec.effect.kind === 'regen' || spec.effect.kind === 'rush') {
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
    for (const buff of Object.keys(BUFFS) as BuffId[]) {
      const ms = Math.min(count(data.buffs?.[buff]), BUFFS[buff].duration)
      if (ms) buffs[buff] = ms
    }
    const savedMap = isMapId(data.map) ? data.map : FIELD_MAP
    const tile = (data.map === undefined || isMapId(data.map)) && data.tile && Number.isInteger(data.tile.x) && Number.isInteger(data.tile.y)
      && isWalkable(data.tile, savedMap) ? data.tile : undefined
    const legacy = data.creationPending === undefined
    const allocated = noAllocation()
    if (!legacy) {
      for (const key of STAT_KEYS) allocated[key] = count(data.allocated?.[key])
      if (savedLevel > LEVEL_CAP && pointsLeft(level, allocated) < 0) Object.assign(allocated, noAllocation())
      if (pointsLeft(level, allocated) < 0) throw new Error('Invalid stat allocation')
    }
    const eligible = (id: unknown) => isMorph(id) && MORPHS[id].level <= level ? id : null
    const remaining = Math.min(count(data.morphRemainingMs), MORPH_DURATION_MS)
    const morph = remaining ? eligible(data.morph) : null
    const bag = restoreBag(data)
    const limits = deriveStats({ job, level, allocated, ...bag, buffUntil: buffs })
    let xp = count(data.xp)
    if (legacy) {
      const oldTarget = legacyXpNeeded(level)
      xp = Math.floor(Math.min(xp, oldTarget - 1) * xpNeeded(level) / oldTarget)
    }
    return {
      morph, morphRemainingMs: morph ? remaining : 0, lastMorph: eligible(data.lastMorph),
      allocated, creationPending: spentPoints(allocated) < CREATION_POINTS,
      freeReset: data.allocated === undefined || data.freeReset === true,
      statNoticePending: legacy || data.statNoticePending === true,
      level, job, skills, wards, skillCooldowns,
      mp: Math.min(data.mp === undefined ? limits.maxMp : count(data.mp), limits.maxMp),
      xp: level === LEVEL_CAP ? 0 : Math.min(xp, xpNeeded(level) - 1),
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

  write({ name, owner, slot }: OwnedCharacter, progress: Progress) {
    writeJson(this.file(name), { ...progress, name, owner, slot })
  }
}
