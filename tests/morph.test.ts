import { emptyEquipment } from '../shared/src/gear.js'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { DEFAULT_AUTO } from '../shared/src/auto.js'
import { ITEMS, SPEED_BUFFS, rollLoot } from '../shared/src/content.js'
import { MERCHANT } from '../shared/src/map.js'
import { MIN_ATTACK_MS, MIN_STEP_MS, MORPHS, MORPH_DURATION_MS } from '../shared/src/morph.js'
import type { MorphId } from '../shared/src/morph.js'
import { SKILLS } from '../shared/src/skills.js'
import { basicRange, deriveStats, movementMs } from '../shared/src/stats.js'
import { addToBag, bagSlots } from '../server/src/bag.js'
import { parseMessage } from '../server/src/messages.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { World } from '../server/src/world.js'

it('마법사는 옛 투지 물약을 보관·판매하고 가속은 같은 2단 시간만 갱신한다', () => {
  const world = new World()
  const mage = world.addPlayer('마력시험', { ...freshProgress('weaver'), level: 5, tile: MERCHANT,
    inventory: { flintPulse: 1, manaStone: 2 }, mp: 40, skills: ['haste'], quickbar: ['flintPulse', 'haste'],
    buffs: { spark: 5000, wind: 8888 } })
  const use = (slot: number) => world.input(mage, { type: 'quickUse', slot })
  expect(use(0)).toMatchObject({ text: '기사만 쓸 수 있다.' })
  world.input(mage, { type: 'shopOpen' })
  world.tick(100)
  expect(world.input(mage, { type: 'sell', item: 'flintPulse' })).toMatchObject({ type: 'notice' })
  expect(world.progress(mage)!.gold).toBe(ITEMS.flintPulse.sell)
  use(1)
  world.tick(499)
  expect(world.progress(mage)).toMatchObject({ mp: 40, inventory: { manaStone: 2 } })
  world.tick(500)
  expect(world.progress(mage)).toMatchObject({ mp: 40 - SKILLS.haste.mp, inventory: { manaStone: 1 },
    buffs: { spark: SPEED_BUFFS.spark.duration, wind: 8388 }, wards: {} })
  world.tick(2600)
  const before = world.progress(mage)!.mp
  use(1)
  world.tick(3000)
  const saved = world.progress(mage)!
  expect(saved.mp).toBe(before - SKILLS.haste.mp)
  expect(saved.inventory).toEqual({})
  expect(saved.buffs).toEqual({ spark: 300000, wind: 5888 })
  world.tick(5100)
  const dry = world.progress(mage)!
  expect(use(1)).toMatchObject({ text: expect.stringContaining('마력석') })
  expect(world.progress(mage)).toEqual(dry)
})

it('시전 도중 재료가 없어지거나 짐승으로 변신하면 MP·재사용을 보존한다', () => {
  for (const interruption of ['sell', 'morph']) {
    const world = new World()
    const id = world.addPlayer('시전시험', { ...freshProgress('weaver'), level: 10, tile: MERCHANT,
      skills: ['haste'], quickbar: ['haste'], inventory: { manaStone: 1, morphScroll: 1 } })
    world.input(id, { type: 'shopOpen' })
    world.tick(100)
    world.input(id, { type: 'quickUse', slot: 0 })
    if (interruption === 'sell') world.input(id, { type: 'sell', item: 'manaStone' })
    else world.input(id, { type: 'morph', form: 'boar' })
    world.tick(500)
    expect(world.state(id)!.self).toMatchObject({ mp: 54, buffs: {}, cooldowns: {} })
    if (interruption === 'morph') expect(world.progress(id)!.inventory.manaStone).toBe(1)
  }
})

it('서버가 선택·등급을 검사하고 가방과 퀵바 사용, 교체·재사용·만료·해제를 구분한다', () => {
  for (const form of ['unknown', 'constructor', null, 3]) expect(parseMessage(JSON.stringify({ type: 'morph', form }))).toBeUndefined()
  const world = new World()
  const id = world.addPlayer('모습시험', { ...freshProgress(), level: 15, inventory: { morphScroll: 4 }, quickbar: ['morphScroll'] })
  const pick = (form: MorphId) => world.input(id, { type: 'morph', form })
  const quick = () => world.input(id, { type: 'quickUse', slot: 0 })
  expect(quick()).toEqual({ type: 'chooseMorph' })
  expect(pick('wolf')).toMatchObject({ text: expect.stringContaining('20') })
  expect(world.progress(id)!.inventory.morphScroll).toBe(4)
  pick('slime')
  world.tick(1000)
  expect(world.input(id, { type: 'use', item: 'morphScroll' })).toEqual({ type: 'chooseMorph' })
  pick('skeleton')
  world.tick(5000)
  expect(world.progress(id)).toMatchObject({ morph: 'skeleton', morphRemainingMs: MORPH_DURATION_MS - 4000, inventory: { morphScroll: 2 } })
  quick()
  world.tick(5000 + MORPH_DURATION_MS)
  expect(world.progress(id)).toMatchObject({ morph: null, lastMorph: 'skeleton', morphRemainingMs: 0 })
  quick()
  world.input(id, { type: 'cancelMorph' })
  expect(pick('boar')).toMatchObject({ text: '변신 주문서가 없습니다.' })
  expect(world.progress(id)).toMatchObject({ morph: null, lastMorph: 'skeleton', inventory: {} })
})

it('짐승의 무기·강화·지팡이 보너스를 대체하고 속도·명중·회피 상한을 적용한다', () => {
  const p = { ...freshProgress('weaver'), level: 45, gear: [{ id: 7, item: 'crystalStaff' as const, level: 9 }],
    equipped: { ...emptyEquipment(), weapon: 7, armor: null }, inventory: { morphScroll: 2 } }
  const normal = deriveStats(p), wolf = { ...p, morph: 'wolf' as const }
  const beast = deriveStats(wolf)
  expect(beast.stats.magic).toBe(6)
  expect(normal.stats.magic).toBe(15)
  expect(beast.attack).toBe(deriveStats({ ...p, gear: [] }).attack + MORPHS.wolf.naturalWeapon)
  expect(beast.defense).toBe(normal.defense - 4)
  expect(movementMs(wolf, 0)).toBeCloseTo(250 / 1.4)
  expect(basicRange(wolf)).toBe(1)
  const withWind = { ...wolf, buffUntil: { wind: 1000 } }
  expect(deriveStats(withWind).attackMs).toBeCloseTo(normal.attackMs / 1.25 / 1.33)
  expect(movementMs(withWind, 0)).toBeCloseTo(250 / 1.4 / 1.33)
  const capped = { ...wolf, allocated: { ...wolf.allocated, agility: 300 }, buffUntil: { wind: 1, spark: 1, gleam: 1 } }
  expect(deriveStats(capped)).toMatchObject({ attackMs: MIN_ATTACK_MS, hit: .97, evade: .3 })
  expect(movementMs(capped, 0)).toBe(MIN_STEP_MS)
  const world = new World()
  const id = world.addPlayer('장비시험', p)
  world.input(id, { type: 'morph', form: 'wolf' })
  world.tick(100)
  expect(world.state(id)!.players[0]).toMatchObject({ weapon: null, glow: 0 })
  world.input(id, { type: 'cancelMorph' })
  expect(world.state(id)!.self.attack).toBe(normal.attack)
  world.input(id, { type: 'equip', gearId: 7 })
  world.input(id, { type: 'morph', form: 'boar' })
  expect(world.input(id, { type: 'equip', gearId: 7 })).toMatchObject({ type: 'notice' })
})

it('그림자 궁수는 기사도 4칸에서 활을 쏘고 5칸에서는 걸어서 접근한다', () => {
  for (const x of [36, 37]) {
    const world = new World(() => .5)
    const id = world.addPlayer('궁수시험', { ...freshProgress(), level: 30,
      tile: { x, y: 32 }, inventory: { morphScroll: 1 } })
    world.input(id, { type: 'morph', form: 'archer' })
    world.tick(100)
    const mob = world.state(id)!.monsters[0]
    world.input(id, { type: 'attack', id: mob.id })
    world.tick(200)
    expect(world.state(id)!.events.some(e => e.kind === 'skill' && e.skill === 'arrow')).toBe(x === 37)
  }
})

it('화염 술사의 마력과 주문 배율을 실제 마법 피해에 적용한다', () => {
  const world = new World(() => .5)
  const id = world.addPlayer('불꽃시험', { ...freshProgress('weaver'), level: 35, map: 'vault', tile: { x: 8, y: 8 },
    inventory: { morphScroll: 1 }, skills: ['spindle'], quickbar: ['spindle'] })
  world.input(id, { type: 'morph', form: 'fireMage' })
  world.tick(100)
  const state = world.state(id)!
  expect(state.self.stats.magic).toBe(14)
  const mob = state.monsters[0]
  world.input(id, { type: 'quickUse', slot: 0, id: mob.id })
  world.tick(400)
  expect(world.state(id)!.events).toContainEqual(expect.objectContaining({ kind: 'hit', attacker: id,
    damage: Math.round(state.self.attack * SKILLS.spindle.effect.power * MORPHS.fireMage.spellPower) - 5 }))
})

it('죽으면 변신을 풀고 마지막 선택을 보존한다', () => {
  const world = new World(() => .99)
  const id = world.addPlayer('부활시험', { ...freshProgress(), level: 10, hp: 1, tile: { x: 53, y: 27 },
    inventory: { morphScroll: 1 } })
  world.input(id, { type: 'morph', form: 'boar' })
  world.tick(100)
  expect(world.state(id)!.events.some(e => e.kind === 'death' && e.target === id)).toBe(true)
  expect(world.progress(id)).toMatchObject({ morph: null, morphRemainingMs: 0, lastMorph: 'boar' })
})

it('자동 유지가 만료된 모습과 가속을 갱신하고 부족한 마력석 안내를 한 번만 띄운다', () => {
  const world = new World()
  const id = world.addPlayer('자동시험', { ...freshProgress('weaver'), level: 15, mp: 60,
    skills: ['haste'], lastMorph: 'skeleton', morph: 'skeleton', morphRemainingMs: 50, buffs: { spark: 50 },
    autoSettings: { ...DEFAULT_AUTO, maintainMorph: true }, inventory: { morphScroll: 1, manaStone: 1 } })
  world.input(id, { type: 'autoToggle' })
  world.tick(100)
  world.tick(500)
  expect(world.progress(id)).toMatchObject({ morph: 'skeleton', inventory: {}, buffs: { spark: 300000 }, mp: 48 })
  world.tick(300501)
  expect(world.state(id)!.self.auto.hint).toContain('마력석')
  world.tick(304501)
  world.tick(308501)
  expect(world.state(id)!.self.auto.hint).toBeUndefined()
  expect(world.state(id)!.self.auto.action).not.toBeNull()
  expect(world.state(id)!.events.filter(e => e.kind === 'notice')).toHaveLength(0)
})

it('마력석과 변신 주문서가 드랍되고 각각 한 칸에 99개까지 쌓인다', () => {
  const bag = { ...freshProgress(), inventory: {} }
  for (const [id, mob] of [['manaStone', 'mossling'], ['morphScroll', 'thornback']] as const) {
    expect(rollLoot(mob, () => 0)).toContainEqual({ kind: 'item', item: id, amount: 1 })
    expect(addToBag(bag, id, 98)).toBe(true)
    expect(addToBag(bag, id)).toBe(true)
    expect(addToBag(bag, id)).toBe(false)
  }
  expect(bagSlots(bag)).toBe(2)
})

it('5판 JSON의 기존 가방·퀵바·버프를 유지하고 잘못된 변신 저장을 복원하지 않는다', async () => {
  await mkdir('.scratch', { recursive: true })
  const dir = await mkdtemp(resolve('.scratch/morph-'))
  try {
    const store = new ProgressStore(dir)
    const data = { ...freshProgress('weaver'), level: 10, inventory: { flintPulse: 2 }, buffs: { spark: 700 },
      quickbar: ['flintPulse' as const, ...Array(9).fill(null)] }
    store.write({ name: '이전시험', owner: '이전시험', slot: 0 }, data)
    const { morph, morphRemainingMs, lastMorph, autoSettings, ...old } = data
    const { maintainMorph, ...oldSettings } = autoSettings
    const file = join(dir, (await readdir(dir))[0])
    await writeFile(file, JSON.stringify({ ...old, autoSettings: oldSettings }))
    expect(store.read('이전시험')).toEqual(data)
    for (const form of ['constructor', 'blackKnight']) {
      await writeFile(file, JSON.stringify({ ...data, morph: form, lastMorph: form, morphRemainingMs: 60000 }))
      expect(store.read('이전시험')).toEqual(data)
    }
    store.write({ name: '이전시험', owner: '이전시험', slot: 0 }, { ...data, morph: 'boar', lastMorph: 'boar', morphRemainingMs: MORPH_DURATION_MS + 10 })
    expect(store.read('이전시험').morphRemainingMs).toBe(MORPH_DURATION_MS)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
