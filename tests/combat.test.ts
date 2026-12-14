import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { digest } from '../server/src/files.js'
import { addToBag, bagCapacity, bagSlots } from '../server/src/bag.js'
import { ProgressStore, restoreBag, starterProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'
import { attackDamage, COMBAT, criticalChances, magicDamage, poisonChance, poisonDamage, RACE_NAMES } from '../shared/src/combat.js'
import { GEAR_SLOTS, MAP_COMBAT, MONSTERS, monsterStats, rollLoot } from '../shared/src/content.js'
import { equipDestination, enhancementChance, GEAR_ITEMS, gearSpec, isTwoHanded } from '../shared/src/gear.js'
import type { GearId } from '../shared/src/gear.js'
import { deriveStats } from '../shared/src/stats.js'
import { neighbors } from '../shared/src/path.js'
import { isMonsterWalkable } from '../shared/src/map.js'
import { FLOORS } from '../shared/src/floors.js'

it('물리·주문 치명 확률과 상한, 고정 추가 타격과 언데드 배율을 판정한다', () => {
  const stats = { ...criticalChances(8, 10, .04, .02), extraHit: 3, undeadBonus: .2 }
  expect(stats.crit).toBeCloseTo(.064)
  expect(stats.spellCrit).toBeCloseTo(.04)
  expect(criticalChances(1000, 1000, 1, 1)).toEqual({ crit: .25, spellCrit: .20 })
  let seed = 12345
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  let physical = 0, magic = 0
  for (let i = 0; i < 30000; i++) {
    if (attackDamage(100, 'melee', 'undead', stats, random).critical) physical++
    if (attackDamage(100, 'magic', 'undead', stats, random).critical) magic++
  }
  expect(physical / 30000).toBeCloseTo(stats.crit, 2)
  expect(magic / 30000).toBeCloseTo(stats.spellCrit, 2)
  for (const base of [10, 100]) {
    expect(attackDamage(base, 'melee', 'beast', stats, () => 1).damage).toBe(base + 3)
    expect(attackDamage(base, 'melee', 'undead', stats, () => 0).damage).toBe(Math.round((base + 3) * 1.2 * 1.5))
    expect(attackDamage(base, 'magic', 'undead', stats, () => 0).damage).toBe(base * 1.5)
    expect(attackDamage(base, 'ranged', 'undead', stats, () => 1).damage).toBe(base)
  }
  expect(attackDamage(0, 'melee', 'undead', stats, () => 0)).toEqual({ damage: 0, critical: false })
})

it('12판 JSON의 귀걸이와 강화·가방·퀵바를 보존하고 13칸 저장을 다시 읽는다', async () => {
  await mkdir('.scratch', { recursive: true })
  const dir = await mkdtemp('.scratch/ed12-save-')
  try {
    const p = starterProgress('keeper')
    addToBag(p, 'guardEarring')
    addToBag(p, 'hideBelt')
    p.equipped.earring = 3
    p.equipped.belt = 4
    p.gear[0].level = 7
    p.inventory.experiencePotion = 2
    p.quickbar[2] = 'experiencePotion'
    p.level = 25
    p.gold = 247
    const { earringRight, ...oldSlots } = p.equipped
    const owner = { name: '저장검사', owner: '저장검사', slot: 0 }
    await writeFile(join(dir, digest(owner.name) + '.json'), JSON.stringify({ ...owner, ...p, equipped: oldSlots }))
    const store = new ProgressStore(dir)
    const saved = store.read(owner.name, owner.owner)
    expect(saved).toEqual(p)
    expect(bagCapacity(saved)).toBe(44)
    store.write(owner, saved)
    expect(store.read(owner.name, owner.owner)).toEqual(saved)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

it('좌우 귀걸이 사본을 빈 칸부터 착용하고 HP 물약 효과를 합산한다', () => {
  const p = starterProgress('keeper')
  addToBag(p, 'redEarring', 2)
  const world = new World(), id = world.addPlayer('귀걸이', { ...p, hp: 5 })
  world.input(id, { type: 'equip', gearId: 3 })
  world.input(id, { type: 'equip', gearId: 4 })
  world.input(id, { type: 'use', item: 'emberTonic' })
  expect(world.progress(id)).toMatchObject({ hp: 34, equipped: { earring: 3, earringRight: 4 } })
  expect(restoreBag(world.progress(id)!)).toMatchObject({ gear: p.gear, equipped: { earring: 3, earringRight: 4 } })
})

it('40·44·48칸과 벨트 교체·해제 후 용량을 검사하고 자동사냥에 같은 한도를 적용한다', () => {
  const p = starterProgress('keeper')
  expect(bagCapacity(p)).toBe(40)
  addToBag(p, 'recoveryBelt')
  addToBag(p, 'hideBelt')
  p.equipped.belt = 3
  expect(bagCapacity(p)).toBe(48)
  while (bagSlots(p) < 45) expect(addToBag(p, 'robe')).toBe(true)
  const world = new World(), id = world.addPlayer('가방', p)
  world.input(id, { type: 'autoToggle' })
  world.tick(100)
  expect(world.state(id)!.self.auto.action).not.toBeNull()
  for (const gearId of [3, 4]) {
    expect(world.input(id, { type: 'equip', gearId })).toMatchObject({ type: 'notice' })
    expect(world.state(id)!.self).toMatchObject({ bagCapacity: 48, bagSlots: 45, equipped: { belt: 3 } })
  }
  p.gear.pop()
  const fits = world.addPlayer('작은벨트', p)
  world.input(fits, { type: 'equip', gearId: 4 })
  expect(world.state(fits)!.self).toMatchObject({ bagCapacity: 44, bagSlots: 44, equipped: { belt: 4 } })
  world.input(fits, { type: 'autoToggle' })
  world.tick(200)
  expect(world.state(fits)!.self.auto.action).toBeNull()
  expect(addToBag(world.progress(fits)!, 'robe')).toBe(false)
})

it('독 피해 4틱·재접속 위상·마지막 틱을 보존하고 자동 물약은 HP 문턱에서 동작한다', () => {
  const p = starterProgress('keeper')
  const world = new World(() => .5)
  let id = world.addPlayer('독', { ...p, buffs: { poison: 6000 }, hp: 26 })
  world.input(id, { type: 'autoToggle' })
  world.tick(1400)
  expect(world.progress(id)!.inventory.emberTonic).toBe(2)
  const saved = world.progress(id)!
  world.removePlayer(id)
  world.tick(15000)
  id = world.addPlayer('독', saved)
  world.input(id, { type: 'autoToggle' })
  world.tick(15099)
  expect(world.state(id)!.self.buffs.poison).toBe(4501)
  world.tick(15100)
  expect(world.progress(id)!.inventory.emberTonic).toBe(1)
  world.tick(19600)
  const ticks = world.state(id)!.events.filter(e => e.kind === 'hit' && e.poison)
  expect(ticks).toHaveLength(4)
  expect(ticks[0]).toMatchObject({ damage: poisonDamage(52) })
  expect(world.state(id)!.self.buffs.poison).toBeUndefined()
  world.tick(25600)
  expect(world.state(id)!.events.filter(e => e.kind === 'hit' && e.poison)).toHaveLength(4)
  expect(poisonChance(.5)).toBe(poisonChance(0) / 2)
  expect(poisonChance(1)).toBe(0)
})

it('다마스커스 +7 안전 강화와 마법사 전용 장비·MR 상한을 적용한다', () => {
  const p = starterProgress('keeper')
  p.gear[0] = { id: 1, item: 'damascus', level: 6 }
  p.inventory.bladeScript = 2
  addToBag(p, 'crystalOrb')
  const world = new World(() => .99), id = world.addPlayer('제련', p)
  const enhance = (level: number) => world.input(id, { type: 'enhance', gearId: 1, scroll: 'bladeScript', level, confirmRisk: false })
  enhance(6)
  expect(enhance(7)).toMatchObject({ type: 'notice' })
  expect(world.progress(id)).toMatchObject({ inventory: { bladeScript: 1 }, gear: [{ level: 7 }, {}, {}] })
  expect(enhancementChance('weapon', 7, 'gladius')).toBe(.5)
  expect(enhancementChance('weapon', 8, 'damascus')).toBe(.5)
  expect(world.input(id, { type: 'equip', gearId: 3 })).toMatchObject({ type: 'notice' })
  const mage = starterProgress('weaver')
  for (const piece of ['manaRobe', 'crystalOrb', 'guardRing', 'guardRing'] as const) {
    addToBag(mage, piece)
    mage.equipped[equipDestination(mage.equipped, piece)] = mage.gear.at(-1)!.id
  }
  expect(deriveStats(mage)).toMatchObject({ block: 0, mr: .6, mpRegen: 4, stats: { magic: 10 } })
  expect(magicDamage(100, .20)).toBe(80)
  expect(magicDamage(100, 1)).toBe(40)
  expect(magicDamage(0, 1)).toBe(0)
})

it('새 종족을 기존 출현점과 같은 크기의 현지 보상 표에 배치한다', () => {
  for (const spec of Object.values(MONSTERS)) expect(RACE_NAMES[spec.race]).toBeTruthy()
  for (const floor of FLOORS) expect(MAP_COMBAT[floor.map].spawns).toHaveLength(12)
  for (const [depth, kind, race] of [[2,'poisonToad','poison'], [3,'skeletonSoldier','undead'], [4,'darkCaster','caster'],
    [6,'skeletonKnight','undead'], [8,'darkCaster','caster']] as const) {
    const map = FLOORS[depth - 1].map
    expect(MAP_COMBAT[map].spawns.some(m => m.kind === kind)).toBe(true)
    const spec = monsterStats(kind, map)
    const local = monsterStats(depth === 6 ? 'basaltTusk' : 'flintMoss', map)
    expect(spec).toMatchObject({ race, hp: local.hp, xp: local.xp, gold: local.gold, size: local.size })
  }
})

it.each(['skeletonKnight', 'vaultKnight'] as const)('모닝스타 평타의 짧은 기절과 보스 면역 · %s', kind => {
  let roll = .5, draw = 0
  const world = new World(() => draw > 0 && --draw === 0 ? .01 : roll)
  const p = starterProgress('keeper')
  p.map = kind === 'skeletonKnight' ? 'grotto6' : 'vault'
  const at = MAP_COMBAT[p.map].spawns.find(s => s.kind === kind)!.at
  p.tile = neighbors(at, t => isMonsterWalkable(t, p.map))[0]
  p.gear[0].item = 'morningStar'
  p.level = 40
  p.hp = deriveStats(p).maxHp
  const id = world.addPlayer('철퇴', p)
  world.tick(100)
  const target = world.state(id)!.monsters.find(m => m.kind === kind)!
  world.input(id, { type: 'attack', id: target.id })
  // Accuracy, damage spread, critical, then the weapon's stun roll.
  draw = 4
  world.tick(200)
  expect(world.state(id)!.events).toContainEqual(expect.objectContaining({ kind: 'hit', attacker: id, target: target.id }))
  const stunned = () => world.state(id)!.monsters.find(m => m.id === target.id)!.stunned
  expect(stunned()).toBe(kind === 'skeletonKnight')
  roll = .9
  world.tick(200 + COMBAT.stunMs)
  expect(stunned()).toBe(false)
})

it('추가된 근접 무기 여덟 종을 포함해 총 25종과 양손 도끼·철퇴를 검증한다', () => {
  expect((Object.keys(GEAR_ITEMS) as GearId[]).filter(id => gearSpec(id).melee)).toHaveLength(25)
  expect(GEAR_SLOTS).toHaveLength(13)
  for (const item of ['silverAxe','morningStar','zweihander'] as const) expect(isTwoHanded(item)).toBe(true)
})

it('층별 새 장비는 기존 무기 추첨의 위쪽 절반만 나누고 추가 추첨을 만들지 않는다', () => {
  const shallow = ['mithrilKnife', 'gladius', 'rapier', 'manaRobe', 'crystalOrb']
  const deep = ['damascus', 'zweihander', 'morningStar', 'silverAxe', 'abyssKnife']
  for (const floor of FLOORS) {
    const kind = floor.depth === 1 ? 'sootMoss' : 'flintMoss'
    const original = floor.depth === 1 ? 'sootSaber' : 'basaltBrand'
    const rows = monsterStats(kind, floor.map).loot
    const index = rows.findIndex(([item]) => item === original)
    const chance = rows[index][1]
    const found = new Set<string>()
    for (let sample = 0; sample <= 200; sample++) {
      let draw = 0
      const fraction = sample / 200
      const drops = rollLoot(kind, () => draw++ === index ? chance * fraction : .9999, floor.map)
        .flatMap(d => d.kind === 'item' ? [d.item] : [])
      expect(drops).toHaveLength(fraction < 1 ? 1 : 0)
      if (fraction < .5) expect(drops[0]).toBe(original)
      else if (fraction < 1) found.add(drops[0])
    }
    expect([...found].filter(item => [...shallow, ...deep].includes(item)).sort())
      .toEqual([...(floor.depth <= 4 ? shallow : deep)].sort())
  }
})

it.each([['keeper', 'splitCoal'], ['weaver', 'spindle']] as const)('%s의 스킬은 서버에서 직업별 치명 확률과 근접 보너스를 사용한다', (job, skill) => {
  const p = starterProgress(job)
  p.gear[0].item = 'gladius'
  p.level = 25
  p.map = 'vault'
  const at = MAP_COMBAT.vault.spawns.find(s => s.kind === 'flintMoss')!.at
  p.tile = neighbors(at, t => isMonsterWalkable(t, p.map))[0]
  p.skills = [skill]
  p.quickbar[0] = skill
  p.hp = deriveStats(p).maxHp
  // 1.7% is below this knight's physical chance and above this mage's spell chance.
  const world = new World(() => .017), id = world.addPlayer('스킬측정', p)
  world.tick(100)
  const target = world.state(id)!.monsters.find(m => m.kind === 'flintMoss')!
  world.input(id, { type: 'quickUse', slot: 0, id: target.id })
  world.clearEvents()
  world.tick(500)
  const stats = deriveStats(p)
  const base = Math.round(stats.attackBySize.small * (job === 'keeper' ? 1.9 : 2.25)) - monsterStats('flintMoss', p.map).defense
  expect(world.state(id)!.events).toContainEqual(expect.objectContaining({ kind: 'hit', target: target.id,
    damage: job === 'keeper' ? Math.round((base + 1) * 1.5) : base, critical: job === 'keeper' || undefined }))
})

it.each([FLOORS[0], FLOORS[5]])('$name 패턴과 평타에서 마법성 탄착에만 MR이 적용된다', floor => {
  function incoming(item: 'guardRing' | 'guardEarring') {
    const p = starterProgress('keeper')
    p.level = 55
    p.allocated.vitality = 10
    p.map = floor.map
    const bossAt = MAP_COMBAT[p.map].spawns.find(s => s.kind === floor.boss)!.at
    p.tile = neighbors(bossAt, t => isMonsterWalkable(t, p.map))[0]
    addToBag(p, item)
    p.equipped[equipDestination(p.equipped, item)] = p.gear.at(-1)!.id
    p.hp = deriveStats(p).maxHp
    p.inventory.royalTonic = 50
    const world = new World(() => .5), id = world.addPlayer('패턴', p)
    let basic = 0
    for (let t = 100; t <= 6000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const state = world.state(id)!
      const boss = state.monsters.find(m => m.kind === floor.boss)!
      const hit = state.events.find(e => e.kind === 'hit' && e.attacker === boss.id && e.target === id)
      if (hit?.kind === 'hit') {
        if (state.events.some(e => e.kind === 'bossCast' && e.target === boss.id)) return { basic, pattern: hit.damage }
        basic = hit.damage
      }
      world.input(id, { type: 'use', item: 'royalTonic' })
    }
    throw new Error('패턴 미발동')
  }
  const base = incoming('guardEarring'), mr = incoming('guardRing')
  expect(base.basic).toBeGreaterThan(0)
  expect(mr.basic).toBe(base.basic)
  expect(mr.pattern).toBe(floor.pattern === 'volley' ? Math.round(base.pattern * .85) : base.pattern)
})
