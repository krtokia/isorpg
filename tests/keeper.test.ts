import { mkdtempSync, rmSync } from 'node:fs'
import { expect, it } from 'vitest'
import { DEFAULT_AUTO, maintainsBuff } from '../shared/src/auto.js'
import { ITEMS, MAP_COMBAT, rollLoot, SHOP_IDS } from '../shared/src/content.js'
import { MERCHANT } from '../shared/src/map.js'
import type { MapId } from '../shared/src/map.js'
import { availability, SKILLS, SKILL_IDS } from '../shared/src/skills.js'
import type { SkillId } from '../shared/src/skills.js'
import { deriveStats } from '../shared/src/stats.js'
import { freshProgress, ProgressStore, starterProgress } from '../server/src/progress.js'
import type { Progress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'

const retired = ['splitCoal', 'kilnRing', 'bankCoals', 'fault'] as const
const buffs = ['ember_will', 'kilnHide', 'ash_breath', 'blood_rush'] as const
function keeper(skills: SkillId[], overrides: Partial<Progress> = {}) {
  const world = new World(() => .5)
  const p = { ...starterProgress('keeper'), level: 30, mp: 100, hp: 1, skills, quickbar: skills, tile: MERCHANT, ...overrides }
  const id = world.addPlayer('기사', p)
  const state = () => world.state(id)!
  const use = (slot: number) => world.input(id, { type: 'quickUse', slot })
  const hp = () => world.progress(id)!.hp
  return { world, id, state, use, hp }
}

it('일반 기사 기술은 순서대로 네 개이며 마법사 일곱 기술의 순서와 습득 레벨을 보존한다', () => {
  expect(SKILL_IDS.filter(id => SKILLS[id].job === 'keeper' && availability(id) === 'regular')
    .map(id => [id, SKILLS[id].level])).toEqual([['rattle', 1], ['ember_will', 5], ['kilnHide', 10], ['ash_breath', 18]])
  expect(SKILL_IDS.filter(id => SKILLS[id].job === 'weaver').map(id => [id, SKILLS[id].level]))
    .toEqual([['spindle', 1], ['snag', 5], ['haste', 5], ['hemStep', 9], ['ashLens', 13], ['mend', 18], ['scatter', 24]])
  expect(freshProgress('keeper').skills).toEqual(['rattle'])
  expect(freshProgress('weaver').skills).toEqual([])
})

it('14판 기사의 저장을 정리하고 철벽·옛 기술서·기타 자동 설정을 보존한다', () => {
  const dir = mkdtempSync('.scratch/ed15-save-')
  try {
    const store = new ProgressStore(dir), slot = { name: '옛기사', owner: '시험', slot: 0 }
    store.write(slot, { ...starterProgress('keeper'), level: 40, skills: [...retired, 'kilnHide'],
      quickbar: ['splitCoal', 'kilnRing', 'bankCoals', 'fault', 'kilnHide', 'book_fault', 'emberTonic'],
      wards: { kilnHide: 23300 }, skillCooldowns: { fault: 8200, kilnHide: 700 },
      autoSettings: { ...DEFAULT_AUTO, radius: 12, maintainWard: false, priority: ['fault', 'kilnRing', 'rattle'] },
      inventory: { book_fault: 2 } })
    const p = store.read(slot.name, slot.owner)
    expect(p.skills).toEqual(['rattle', 'kilnHide'])
    expect(p.quickbar.slice(0, 7)).toEqual([null, null, null, null, 'kilnHide', 'book_fault', 'emberTonic'])
    expect(p).toMatchObject({ inventory: { book_fault: 2 }, wards: { kilnHide: 23300 },
      skillCooldowns: { kilnHide: 700 }, autoSettings: { priority: ['rattle'], radius: 12 } })
    expect(p.skillCooldowns.fault).toBeUndefined()
    expect(maintainsBuff(p.autoSettings, 'kilnHide')).toBe(false)
    store.write(slot, p)
    expect(store.read(slot.name)).toEqual(p)
    store.write(slot, { ...p, skills: [] })
    expect(store.read(slot.name).skills).toEqual(['rattle'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

it.each(retired)('%s 기술은 사용·구매·습득을 거절하고 보관한 책을 상인이 사들인다', skill => {
  const book = `book_${skill}` as const
  const { world, id, state } = keeper([skill], { inventory: { [book]: 1 } })
  expect(state().self.quickbar[0]).toBeNull()
  expect(world.input(id, { type: 'quickBind', item: skill, slot: 0 })).toMatchObject({ text: expect.stringContaining('더 이상') })
  expect(world.input(id, { type: 'use', item: book })).toMatchObject({ text: expect.stringContaining('더 이상 배울 수 없는 기술') })
  world.input(id, { type: 'shopOpen' })
  world.tick(100)
  expect(world.input(id, { type: 'buy', item: book })).toMatchObject({ text: expect.stringContaining('판매하지 않는') })
  world.input(id, { type: 'sell', item: book })
  expect(state().self.inventory[book]).toBeUndefined()
  expect(state().self.gold).toBeGreaterThan(0)
})

it('투혼은 실제 힘과 파생 능력치를 올리고 철벽과 함께 정확히 5분 유지된다', () => {
  const { world, state, use } = keeper(['ember_will', 'kilnHide'])
  const base = state().self
  use(0)
  world.tick(300)
  expect(state().self.stats.strength).toBe(base.stats.strength + 3)
  const reference = deriveStats({ ...starterProgress('keeper'), level: 30,
    allocated: { ...base.allocated, strength: base.allocated.strength + 3 } })
  expect(state().self).toMatchObject({ attack: reference.attack, hit: reference.hit })
  expect(reference.attack).toBeGreaterThan(base.attack)
  expect(reference.hit).toBeGreaterThan(base.hit)
  use(1)
  world.tick(1900)
  expect(state().self).toMatchObject({ defense: base.defense + 22, wards: { kilnHide: 300000 } })
  world.tick(300299)
  expect(state().self.attack).toBe(reference.attack)
  world.tick(300300)
  expect(state().self.attack).toBe(base.attack)
  world.tick(301900)
  expect(state().self.defense).toBe(base.defense)
})

it('숨결은 재시전 때 틱을 다시 시작하고 재접속 뒤 마지막 틱까지 총 54%를 회복한다', () => {
  const { world, state, use, id } = keeper(['ash_breath'])
  use(0)
  world.tick(500)
  world.tick(9499)
  expect(state().events.some(e => e.kind === 'heal')).toBe(false)
  use(0)
  world.tick(9999)
  world.tick(10500)
  expect(state().events.some(e => e.kind === 'heal')).toBe(false)
  const saved = world.progress(id)!
  const resumed = keeper(saved.skills, saved)
  resumed.world.tick(9498)
  expect(resumed.state().events.some(e => e.kind === 'heal')).toBe(false)
  resumed.world.tick(9499)
  const hp = resumed.state().self.maxHp
  expect(resumed.state().events).toContainEqual(expect.objectContaining({ source: 'ash_breath', amount: Math.round(hp * .03) }))
  resumed.world.tick(179499)
  expect(resumed.state().self.wards.ash_breath).toBeUndefined()
  resumed.world.tick(189499)
  const pulses = resumed.state().events.flatMap(e => e.kind === 'heal' && e.source === 'ash_breath' ? [e.amount] : [])
  expect(pulses).toHaveLength(18)
  expect(pulses.reduce((sum, n) => sum + n, 0)).toBe(Math.round(hp * .54))
})

it('피의 질주 책은 두 흑기사만 독립적으로 3%에 드랍하며 30레벨부터 기사가 배우거나 판다', () => {
  for (const [map, area] of Object.entries(MAP_COMBAT)) {
    for (const kind of new Set(area.spawns.map(s => s.kind))) {
      const drops = (r: number) => rollLoot(kind, () => r, map as MapId).flatMap(d => d.kind === 'item' ? [d.item] : [])
      expect(drops(0).some(id => retired.some(skill => id === 'book_' + skill))).toBe(false)
      expect(drops(.029999).includes('book_blood_rush')).toBe(kind === 'cinderKnight' || kind === 'vaultKnight')
      expect(drops(.03)).not.toContain('book_blood_rush')
    }
  }
  expect(SHOP_IDS).not.toContain('book_blood_rush')
  expect(ITEMS.book_blood_rush.sell).toBeGreaterThan(0)
  const book = { type: 'use', item: 'book_blood_rush' } as const
  for (const [job, level] of [['weaver', 30], ['keeper', 29], ['keeper', 30]] as const) {
    const { world, id, state } = keeper([], { job, level, inventory: { book_blood_rush: 1 } })
    world.input(id, book)
    const learned = job === 'keeper' && level >= 30
    expect(state().self.skills.includes('blood_rush')).toBe(learned)
    expect(state().self.inventory.book_blood_rush ?? 0).toBe(learned ? 0 : 1)
  }
})

it('피의 질주는 물약과 교대하고 사용마다 하나를 소비하며 MP와 재사용 대기가 없다', () => {
  const { world, state, use } = keeper(['blood_rush'], { mp: 0, inventory: { flintPulse: 2 }, buffs: { spark: 300000 } })
  const normal = state().self.attackMs
  use(0)
  world.tick(200)
  expect(state().self).toMatchObject({ inventory: { flintPulse: 1 }, mp: 0, wards: { blood_rush: 60000 } })
  expect(state().self.cooldowns.blood_rush).toBeUndefined()
  expect(state().self.attackMs).toBeCloseTo(normal * 1.33 / 1.5)
  use(0)
  world.tick(1600)
  expect(state().self.inventory.flintPulse).toBeUndefined()
  expect(state().self.wards.blood_rush).toBe(60000)
  expect(use(0)).toMatchObject({ text: expect.stringContaining('투지 물약') })
  world.tick(61600)
  expect(state().self.wards.blood_rush).toBeUndefined()
  expect(state().self.buffs.spark).toBe(238400)
  expect(state().self.attackMs).toBe(normal)
})

it('피의 질주는 매초 2%를 소모하고 최대 HP의 10%에서 멈추며 이미 그 아래면 HP를 보존한다', () => {
  const { world, hp, state } = keeper(['blood_rush'], { hp: 999, wards: { blood_rush: 60000 } })
  world.tick(0)
  const max = hp()
  world.tick(999)
  expect(hp()).toBe(max)
  world.tick(1000)
  expect(hp()).toBe(max - Math.round(max * .02))
  world.tick(59999)
  world.tick(60000)
  expect(hp()).toBe(Math.ceil(max * .1))
  expect(state().self.wards.blood_rush).toBeUndefined()
  const low = keeper(['blood_rush'], { hp: 2, wards: { blood_rush: 60000 } })
  low.world.tick(1000)
  expect(low.hp()).toBe(2)
})

it('평타와 충격타의 실제 피해(초과 피해 제외)에서 8%를 회복한다', () => {
  for (const spell of [false, true]) {
    const { world, id, state } = keeper(['rattle', 'blood_rush'], { hp: 150, map: 'vault', tile: { x: 34, y: 33 },
      wards: { blood_rush: 60000 } })
    world.tick(100)
    const mob = state().monsters.find(m => m.kind === 'vaultKnight')!
    if (spell) world.input(id, { type: 'quickUse', slot: 0, id: mob.id })
    else world.input(id, { type: 'attack', id: mob.id })
    world.clearEvents()
    world.tick(400)
    const damage = state().events.flatMap(e => e.kind === 'hit' && e.target === mob.id ? [e.damage] : [])[0]
    expect(damage).toBeGreaterThan(0)
    expect(state().events).toContainEqual(expect.objectContaining({ kind: 'rushHp', target: id, amount: Math.round(Math.min(mob.hp, damage) * .08) }))
  }
})

it('자동사냥은 선택한 버프만 만료 뒤 재시전하고 피의 질주 기본값은 꺼져 있다', () => {
  expect(maintainsBuff(DEFAULT_AUTO, 'blood_rush')).toBe(false)
  for (const skill of buffs) {
    const { world, state, id } = keeper([...buffs], { hp: 300, inventory: { flintPulse: 1 },
      autoSettings: { ...DEFAULT_AUTO, keeperBuffs: [skill], haste: skill === 'blood_rush' },
      wards: { [skill]: 500 } })
    world.input(id, { type: 'autoToggle' })
    for (let t = 100; t <= 4500; t += 100) world.tick(t)
    expect(state().events.filter(e => e.kind === 'skill').map(e => e.skill)).toEqual([skill])
    expect(state().self.wards[skill]).toBeGreaterThan(50000)
  }
})

it('자동 유지에 MP가 부족하면 기다렸다가 회복된 MP로 배운 버프만 사용한다', () => {
  const { world, id, state } = keeper(['ember_will'], { mp: 0, hp: 300, inventory: { dewInk: 1 },
    autoSettings: { ...DEFAULT_AUTO, mpFloor: 0, keeperBuffs: ['ember_will', 'ash_breath'] } })
  world.input(id, { type: 'autoToggle' })
  for (let t = 100; t <= 1000; t += 100) world.tick(t)
  expect(state().self.wards).toEqual({})
  world.input(id, { type: 'use', item: 'dewInk' })
  for (let t = 1100; t <= 4000; t += 100) world.tick(t)
  expect(state().events.filter(e => e.kind === 'skill').map(e => e.skill)).toEqual(['ember_will'])
})

it('치명적인 초과 피해도 남은 적 HP만 흡수한다', () => {
  const p = starterProgress('keeper')
  p.gear[0].level = 8000
  const { world, id, state } = keeper(['rattle', 'blood_rush'], { ...p, level: 30, hp: 30, mp: 40,
    tile: { x: 40, y: 32 }, skills: ['rattle', 'blood_rush'], quickbar: ['rattle'], wards: { blood_rush: 60000 } })
  world.tick(100)
  const mob = state().monsters[0]
  world.input(id, { type: 'quickUse', slot: 0, id: mob.id })
  world.clearEvents()
  world.tick(300)
  expect(state().events).toContainEqual(expect.objectContaining({ kind: 'death', target: mob.id }))
  expect(state().events).toContainEqual(expect.objectContaining({ kind: 'rushHp', amount: Math.round(mob.hp * .08) }))
})
