import { copyFile, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { parseMessage } from '../server/src/messages.js'
import { ProgressStore, starterProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'
import { DEFAULT_AUTO } from '../shared/src/auto.js'
import { actionTimes, formatXp, gainXp, ITEMS, rollLoot, xpNeeded } from '../shared/src/content.js'
import { MERCHANT } from '../shared/src/map.js'
import { deriveStats, noAllocation, pointsLeft, spentPoints } from '../shared/src/stats.js'

const balanced = { ...noAllocation(), strength: 6, vitality: 6 }

it('생성 요청의 다섯 정수·합·기본값 포함 상한을 서버가 검사한다', () => {
  const request = (allocation: unknown) => parseMessage(JSON.stringify({ type: 'createCharacter', job: 'keeper', name: '단풍기사', allocation }))
  expect(request(balanced)).toMatchObject({ allocation: balanced })
  for (const allocation of [undefined, null, [], { strength: 12 }, { ...balanced, luck: 0 },
    { ...balanced, agility: -1, strength: 7 }, { ...balanced, strength: 5 }, { ...balanced, strength: 7 },
    { ...balanced, vitality: 11, strength: 1 }, { ...balanced, strength: 5.5, vitality: 6.5 }]) {
    expect(request(allocation)).toBeUndefined()
  }
})

it('생성 배분에 따른 HP·MP 성장과 39/40/60의 점수 경계, 재분배 시 상한 순서를 지킨다', () => {
  for (const job of ['keeper', 'weaver'] as const) {
    const health = starterProgress(job, { ...noAllocation(), vitality: 10, mana: 2 })
    const spirit = starterProgress(job, { ...noAllocation(), vitality: 2, mana: 10 })
    const delta = (data: typeof health, key: 'maxHp' | 'maxMp') => deriveStats({ ...data, level: 32 })[key] - deriveStats({ ...data, level: 31 })[key]
    expect(delta(health, 'maxHp')).toBeGreaterThan(delta(spirit, 'maxHp'))
    expect(delta(spirit, 'maxMp')).toBeGreaterThan(delta(health, 'maxMp'))
  }
  for (let l = 1; l <= 60; l++) expect(pointsLeft(l, balanced)).toBe(Math.max(0, l - 39))
  const world = new World()
  const id = world.addPlayer('장수기사', { ...starterProgress('keeper', balanced), level: 40, gold: 2000, tile: MERCHANT })
  world.input(id, { type: 'shopOpen' })
  world.tick(100)
  world.input(id, { type: 'allocate', stat: 'strength' })
  world.input(id, { type: 'resetStats', cost: 2000 })
  expect(world.state(id)!.self).toMatchObject({ points: 13, creationPending: true, gold: 0 })
  for (let i = 0; i < 10; i++) world.input(id, { type: 'allocate', stat: 'vitality' })
  expect(world.input(id, { type: 'allocate', stat: 'vitality' })).toMatchObject({ type: 'notice' })
  for (let i = 0; i < 2; i++) world.input(id, { type: 'allocate', stat: 'strength' })
  world.input(id, { type: 'allocate', stat: 'vitality' })
  expect(world.state(id)!.self).toMatchObject({ points: 0, creationPending: false, stats: { vitality: 19 } })
})

it('38→39 이후 매번 정확히 두 배이고 마지막 경험치 1점까지 안전 정수로 다룬다', () => {
  let total = 0
  for (let level = 1; level < 60; level++) {
    total += xpNeeded(level)
    expect(Number.isSafeInteger(total)).toBe(true)
    if (level >= 39) expect(xpNeeded(level)).toBe(xpNeeded(level - 1) * 2)
    else if (level > 1) expect(xpNeeded(level)).toBeGreaterThan(xpNeeded(level - 1))
  }
  expect(xpNeeded(59)).toBe(16_280_190_976)
  expect(formatXp(xpNeeded(59))).toContain('억')
  expect(gainXp(1, 0, total - 1)).toEqual({ level: 59, xp: xpNeeded(59) - 1 })
  expect(gainXp(1, 0, total)).toEqual({ level: 60, xp: 0 })
})

it('처치 시점의 버프와 39→40 경계를 판정하고 같은 처치의 금화는 보존한다', () => {
  const kill = (remaining: number, level: number, startXp: number) => {
    const world = new World(() => .5)
    const progress = starterProgress('keeper', balanced)
    progress.gear[0].level = 200
    const id = world.addPlayer('경계기사', { ...progress, level, xp: startXp, tile: { x: 40, y: 32 }, buffs: { experience: remaining } })
    world.tick(100)
    world.input(id, { type: 'attack', id: world.state(id)!.monsters[0].id })
    world.tick(200)
    return world.state(id)!
  }
  const expired = kill(200, 38, xpNeeded(38) - 18)
  const active = kill(201, 39, xpNeeded(39) - 18)
  expect(expired.players[0].level).toBe(39)
  expect(expired.self).toMatchObject({ xp: 0, points: 0 })
  expect(active.players[0].level).toBe(40)
  expect(active.self).toMatchObject({ xp: 18, points: 1 })
  for (const s of [expired, active]) expect(s.drops.find(d => d.kind === 'gold')).toMatchObject({ amount: 10 })
})

it('경험치 물약의 희귀도와 상점 판정, 독립적인 자동 유지 설정을 확인한다', () => {
  for (const [kind, map, expected] of [
    ['mossling', 'field', 1], ['sootMoss', 'hollow', 5], ['flintMoss', 'grotto10', 45], ['riftMaw', 'grotto10', 890],
  ] as const) {
    let seed = 5274, found = 0
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2**32)
    for (let i = 0; i < 10_000; i++) {
      if (rollLoot(kind, random, map).some(l => l.kind === 'item' && l.item === 'experiencePotion')) found++
    }
    expect(found).toBe(expected)
  }
  const world = new World()
  const id = world.addPlayer('물약기사', { ...starterProgress('keeper', balanced), tile: MERCHANT, inventory: { experiencePotion: 2 }, gold: 1000 })
  world.input(id, { type: 'shopOpen' })
  world.tick(100)
  expect(ITEMS.experiencePotion.buy).toBeNull()
  world.input(id, { type: 'buy', item: 'experiencePotion' })
  expect(world.progress(id)!.inventory.experiencePotion).toBe(2)
  world.input(id, { type: 'sell', item: 'experiencePotion' })
  expect(world.progress(id)!.gold).toBe(1025)
  world.input(id, { type: 'autoToggle' })
  world.tick(200)
  expect(world.progress(id)!.buffs.experience).toBeUndefined()
  world.input(id, { type: 'autoSettings', settings: { ...DEFAULT_AUTO, experience: true, haste: false } })
  world.tick(400)
  expect(world.progress(id)!.buffs.experience).toBe(600000)
  expect(world.state(id)!.players[0].hasted).toBe(false)
  expect(actionTimes({ experience: 600000 }, 0)).toEqual(actionTimes({}, 0))
})

const backup = process.env.ISORPG_ED10_BACKUP_DIR
it.skipIf(!backup)('운영 사본의 32레벨 기사 진행·소지품을 대조하고 새 저장을 왕복한다', async () => {
  await mkdir('.scratch', { recursive: true })
  const dir = await mkdtemp(resolve('.scratch/ed11-migration-'))
  try {
    const files = (await readdir(backup!)).filter(f => /^[a-f0-9]{64}\.json$/.test(f))
    expect(files).toHaveLength(1)
    const file = join(dir, files[0])
    await copyFile(join(backup!, files[0]), file)
    const old = JSON.parse(await readFile(file, 'utf8'))
    expect(old).toMatchObject({ job: 'keeper', level: 32 })
    const store = new ProgressStore(dir)
    const saved = store.read(old.name, old.owner)
    expect(saved).toMatchObject({ allocated: noAllocation(), creationPending: true, statNoticePending: true,
      xp: Math.floor(old.xp * xpNeeded(32) / (30 + 31 * 22)), level: 32, job: 'keeper', autoSettings: { ...old.autoSettings, priority: [], experience: false } })
    for (const key of ['map', 'tile', 'gold', 'inventory', 'equipped', 'gear', 'nextGearId',
      'wards', 'buffs', 'morph', 'lastMorph', 'morphRemainingMs', 'freeReset'] as const) {
      expect(saved[key]).toEqual(key === 'equipped' ? { ...old.equipped, shield: null, earringRight: null } : old[key])
    }
    expect(saved.skills).toEqual(['rattle', 'kilnHide'])
    expect(saved.quickbar).toEqual(old.quickbar.map((id: string | null) => id === 'splitCoal' || id === 'kilnRing' ? null : id))
    expect(saved.skillCooldowns).toEqual({ kilnHide: 2000 })
    expect(saved.hp).toBe(Math.min(old.hp, deriveStats(saved).maxHp))
    expect(saved.mp).toBe(Math.min(old.mp, deriveStats(saved).maxMp))
    expect(pointsLeft(saved.level, saved.allocated)).toBe(12)
    store.write(old, saved)
    expect(store.read(old.name, old.owner)).toEqual(saved)
    console.log('운영 사본', old.level, '레벨 · 종전 배분', spentPoints(old.allocated), '· EXP', old.xp, '→', saved.xp,
      '· HP', old.hp, '→', saved.hp, '· MP', old.mp, '→', saved.mp)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
