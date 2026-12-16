import { emptyEquipment } from '../shared/src/gear.js'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { World } from '../server/src/world.js'
import { parseMessage } from '../server/src/messages.js'
import { legacyXpNeeded, xpNeeded, rollLoot } from '../shared/src/content.js'
import type { ItemId } from '../shared/src/content.js'
import { MERCHANT } from '../shared/src/map.js'
import { BASE_STATS, deriveStats, effective, noAllocation, pointsLeft, REGEN_MS } from '../shared/src/stats.js'

it('직업별 기본 수치, 능력치 효율 감소, 민첩과 가속의 곱 및 상한을 계산한다', () => {
  const knight = freshProgress(), mage = freshProgress('weaver')
  const base = deriveStats(knight)
  expect(base).toMatchObject({ stats: BASE_STATS.keeper, maxHp: 52, maxMp: 28, attack: 10 })
  expect(deriveStats(mage)).toMatchObject({ stats: BASE_STATS.weaver, maxHp: 38, maxMp: 54, attack: 7 })
  expect([14, 15, 16, 30, 31].map(effective)).toEqual([14, 15, 15.5, 22.5, 22.75])
  const spent = { ...knight, allocated: { strength: 2, agility: 10, vitality: 7, magic: 2, mana: 6 } }
  const up = deriveStats(spent)
  expect(up).toMatchObject({ attack: 13, maxHp: 80, maxMp: 52, hpRegen: 3, mpRegen: 3, healBonus: 6 })
  expect(up.hit).toBeGreaterThan(base.hit)
  expect(up.evade).toBeGreaterThan(base.evade)
  expect(up.attackMs).toBeLessThan(base.attackMs)
  expect(deriveStats({ ...spent, buffUntil: { wind: 500 } }).attackMs).toBeCloseTo(up.attackMs / 1.33)
  const cap = deriveStats({ ...mage, allocated: { ...mage.allocated, agility: 300 }, buffUntil: { wind: 1, spark: 1, gleam: 1 } })
  expect(cap).toMatchObject({ hit: .97, evade: .3, attackMs: 330 })
})

it('지팡이와 로브는 착용 중 마력·마나에 더해지고 벗으면 MP 상한이 돌아온다', () => {
  const world = new World()
  const id = world.addPlayer('장비손님', { ...freshProgress('weaver'), mp: 60,
    gear: [{ id: 1, item: 'woodStaff', level: 2 }, { id: 2, item: 'robe', level: 0 }],
    equipped: { ...emptyEquipment(), weapon: 1, armor: 2 } })
  expect(world.state(id)!.self).toMatchObject({ stats: { magic: 8, mana: 12 }, attack: 15, defense: 1, maxMp: 70, healBonus: 12 })
  world.input(id, { type: 'equip', gearId: 2 })
  world.input(id, { type: 'equip', gearId: 1 })
  expect(world.state(id)!.self).toMatchObject({ stats: BASE_STATS.weaver, attack: 7, defense: 0, mp: 54, maxMp: 54 })
  expect(rollLoot('cinderKnight', () => 0)).toContainEqual({ kind: 'item', item: 'crystalStaff', amount: 1 })
  expect(rollLoot('basaltTusk', () => 0, 'vault')).toContainEqual({ kind: 'item', item: 'crystalStaff', amount: 1 })
})

it('HP 물약 세 등급의 재사용을 공유하고 체력·마나가 자연 회복량을 결정한다', () => {
  const world = new World()
  const id = world.addPlayer('회복손님', { ...freshProgress(), level: 30, hp: 1, mp: 0,
    allocated: { ...noAllocation(), vitality: 7, mana: 6 }, inventory: { fineTonic: 1, royalTonic: 1 } })
  world.input(id, { type: 'use', item: 'fineTonic' })
  world.input(id, { type: 'use', item: 'royalTonic' })
  expect(world.progress(id)).toMatchObject({ hp: 61, inventory: { royalTonic: 1 } })
  world.tick(1000)
  world.input(id, { type: 'use', item: 'royalTonic' })
  expect(world.progress(id)).toMatchObject({ hp: 181, inventory: {} })
  world.tick(REGEN_MS)
  expect(world.progress(id)).toMatchObject({ hp: 184, mp: 8 })
  expect(rollLoot('sootMoss', () => 0, 'hollow')).toContainEqual({ kind: 'item', item: 'royalTonic', amount: 1 })
})

it('서버가 잔여점, 무료 구간, 상인 거리와 비용, 기존 캐릭터 무료 1회를 판정한다', () => {
  const world = new World()
  const setup = (level: number, gold: number, freeReset: boolean) =>
    world.addPlayer('배분손님', { ...freshProgress(), level, gold, freeReset, tile: MERCHANT })
  const spend = (id: string) => world.input(id, { type: 'allocate', stat: 'strength' })
  const reset = (id: string, cost: number) => world.input(id, { type: 'resetStats', cost })
  const atTen = setup(10, 0, true)
  for (let i = 0; i < 12; i++) spend(atTen)
  expect(spend(atTen)).toMatchObject({ text: '남은 포인트가 없습니다.' })
  expect(world.state(atTen)!.self.stats.strength).toBe(18)
  reset(atTen, 0)
  expect(world.state(atTen)!.self).toMatchObject({ points: 12, stats: BASE_STATS.keeper, freeReset: true })
  const veteran = setup(11, 550, true), poor = setup(11, 549, false)
  expect(reset(veteran, 0)).toMatchObject({ text: '배분한 포인트가 없습니다.' })
  spend(veteran)
  reset(veteran, 0)
  expect(world.state(veteran)!.self).toMatchObject({ points: 12, freeReset: false, resetCost: 550, gold: 550 })
  spend(veteran)
  expect(reset(veteran, 0)).toMatchObject({ text: '재분배 비용을 다시 확인하세요.' })
  expect(reset(veteran, 550)).toMatchObject({ text: '상인에게 다가가 상점을 여세요.' })
  spend(poor)
  for (const id of [poor, veteran]) world.input(id, { type: 'shopOpen' })
  world.tick(100)
  expect(reset(poor, 550)).toMatchObject({ text: '금화가 부족합니다.' })
  expect(world.state(poor)!.self).toMatchObject({ points: 11, gold: 549 })
  reset(veteran, 550)
  reset(veteran, 550)
  expect(world.state(veteran)!.self).toMatchObject({ points: 12, gold: 0, stats: BASE_STATS.keeper })
  for (const stat of ['hp', '__proto__', 'toString', 1]) expect(parseMessage(JSON.stringify({ type: 'allocate', stat }))).toBeUndefined()
  expect(parseMessage('{"type":"resetStats","cost":-1}')).toBeUndefined()
})

async function withStore(run: (store: ProgressStore, dir: string, file: string) => Promise<void>) {
  await mkdir('.scratch', { recursive: true })
  const dir = await mkdtemp(resolve('.scratch/stat-save-'))
  const file = join(dir, createHash('sha256').update('저장손님').digest('hex') + '.json')
  try { await run(new ProgressStore(dir), dir, file) } finally { await rm(dir, { force: true, recursive: true }) }
}

it('4판 마법사의 스킬·장비·버프·자동 설정을 보존하고 5판 저장을 다시 불러온다', async () => {
  await withStore(async (store, _dir, file) => {
    const data = freshProgress('weaver')
    const { allocated, freeReset, statNoticePending, creationPending, ...old } = data
    Object.assign(old, { level: 20, xp: 37, gold: 700, hp: 46, mp: 17, map: 'hollow', tile: { x: 9, y: 8 },
      skills: ['spindle', 'ashLens'], quickbar: ['spindle', 'emberTonic', ...Array(8).fill(null)],
      wards: { ashLens: 21000 }, skillCooldowns: { spindle: 1750 }, buffs: { wind: 12000 },
      gear: [{ id: 9, item: 'briarCoat', level: 4 }], equipped: { weapon: null, armor: 9 }, nextGearId: 12,
      autoSettings: { ...data.autoSettings, priority: ['spindle'], radius: 11 } })
    await writeFile(file, JSON.stringify(old))
    const restored = store.read('저장손님')
    expect(restored).toEqual({ ...old, xp: Math.floor(37 * xpNeeded(20) / legacyXpNeeded(20)), creationPending: true, equipped: { ...emptyEquipment(), ...old.equipped }, allocated: noAllocation(), freeReset: true, statNoticePending: true })
    expect(pointsLeft(restored.level, restored.allocated)).toBe(12)
    const world = new World()
    const id = world.addPlayer('저장손님', restored)
    expect(world.progress(id)).toEqual(restored)
    world.input(id, { type: 'allocate', stat: 'mana' })
    store.write({ name: '저장손님', owner: '저장손님', slot: 0 }, world.progress(id)!)
    expect(store.read('저장손님')).toEqual(world.progress(id))
  })
})

it('7판 계정 저장의 두 장비 ID·강화와 체력을 보존해 모든 착용 칸을 다시 저장한다', async () => {
  await withStore(async (store, _dir, file) => {
    const owner = { name: '저장손님', owner: '계정손님', slot: 0 }
    const gear = [{ id: 4, item: 'bronzeSplinter', level: 6 }, { id: 9, item: 'briarCoat', level: 4 }]
    const oldSlots = { weapon: 4, armor: 9 }
    await writeFile(file, JSON.stringify({ ...freshProgress(), ...owner, hp: 23, gold: 117,
      equipped: oldSlots, gear, nextGearId: 12 }))
    const loaded = store.read(owner.name, owner.owner)
    expect(loaded.equipped).toEqual({ ...emptyEquipment(), ...oldSlots })
    expect(loaded).toMatchObject({ gear, nextGearId: 12, hp: 23, gold: 117 })
    store.write(owner, loaded)
    expect(JSON.parse(await readFile(file, 'utf8')).equipped).toEqual(loaded.equipped)
    expect(store.read(owner.name, owner.owner)).toEqual(loaded)
  })
})

it('11판 저장을 방패 빈 칸만 추가해 다시 읽고 스탯·경험치·버프·개별 무기 ID를 유지한다', async () => {
  await withStore(async (store, _dir, file) => {
    const owner = { name: '저장손님', owner: '계정손님', slot: 0 }
    const p = { ...freshProgress(), level: 32, xp: 5375, gold: 5524, hp: 240, mp: 72, creationPending: false,
      allocated: { ...noAllocation(), strength: 6, vitality: 6 }, buffs: { experience: 45000 },
      gear: [{ id: 9, item: 'basaltBrand' as const, level: 6 }], nextGearId: 14 }
    const { shield, ...oldSlots } = { ...p.equipped, weapon: 9 }
    await writeFile(file, JSON.stringify({ ...p, ...owner, equipped: oldSlots }))
    const loaded = store.read(owner.name, owner.owner)
    expect(loaded).toEqual({ ...p, equipped: { ...oldSlots, shield: null } })
    store.write(owner, loaded)
    expect(store.read(owner.name, owner.owner)).toEqual(loaded)
  })
})

const backupDir = process.env.ISORPG_BACKUP_DIR
if (backupDir) it('실제 저장 사본 두 개의 소지품·착용·강화·위치와 진행을 대조한다', async () => {
  const files = (await readdir(backupDir)).filter(s => s.endsWith('.json'))
  const levels: number[] = []
  for (const name of files) await withStore(async (store, _dir, file) => {
    await copyFile(join(backupDir, name), file)
    const old = JSON.parse(await readFile(file, 'utf8'))
    const saved = store.read('저장손님')
    const world = new World()
    const id = world.addPlayer('저장손님', saved)
    expect(world.progress(id)).toEqual(saved)
    const self = world.state(id)!.self
    for (const key of ['level', 'xp', 'gold', 'hp', 'mp', 'job', 'tile', 'map', 'gear', 'equipped', 'nextGearId',
      'quickbar', 'skills', 'wards', 'skillCooldowns', 'buffs', 'autoSettings'] as const) {
      if (key === 'xp') expect(saved.xp).toBe(Math.floor(old.xp * xpNeeded(old.level) / legacyXpNeeded(old.level)))
      else if ((key === 'autoSettings' || key === 'equipped') && old[key]) expect(saved[key]).toMatchObject(old[key])
      else if (old[key] !== undefined) expect(saved[key]).toEqual(old[key])
    }
    for (const [item, count] of Object.entries(old.inventory)) {
      expect(self.inventory[item as ItemId]).toBe(count)
    }
    if (old.weapon) expect(saved.gear.find(g => g.id === saved.equipped.weapon)?.item).toBe(old.weapon)
    expect(self).toMatchObject({ points: 12, stats: BASE_STATS.keeper, freeReset: true })
    store.write({ name: '저장손님', owner: '저장손님', slot: 0 }, saved)
    expect(store.read('저장손님')).toEqual(saved)
    levels.push(saved.level)
    console.log(JSON.stringify({ level: saved.level, xp: saved.xp, gold: saved.gold, hp: saved.hp, mp: saved.mp,
      gear: saved.gear.length, slots: self.bagSlots, points: self.points, freeReset: self.freeReset }))
  })
  expect(levels.sort((a, b) => a - b)).toEqual([15, 37])
})
