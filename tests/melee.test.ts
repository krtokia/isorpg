import { describe, expect, it } from 'vitest'
import { addToBag, bagSlots } from '../server/src/bag.js'
import { freshProgress, restoreBag, starterProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'
import { BAG_SLOTS, gearPower, MAP_COMBAT, MONSTERS, monsterStats, PLAYER_ATTACK_MS } from '../shared/src/content.js'
import { GEAR_ITEMS, gearSpec, isTwoHanded } from '../shared/src/gear.js'
import type { GearId } from '../shared/src/gear.js'
import { MIN_ATTACK_MS } from '../shared/src/morph.js'
import { deriveStats, movementMs, shieldBlockChance } from '../shared/src/stats.js'
import { isMonsterWalkable } from '../shared/src/map.js'
import { neighbors } from '../shared/src/path.js'
import { SKILLS } from '../shared/src/skills.js'
import { FLOORS } from '../shared/src/floors.js'

describe('크기별 무기와 방패', () => {
  it('근접 무기 전체가 계열과 피해 두 개를 가지고 +1마다 양쪽에 2씩 더한다', () => {
    for (const item of Object.keys(GEAR_ITEMS) as GearId[]) {
      const spec = gearSpec(item)
      if (spec.slot !== 'weapon' || spec.icon === 'staff') continue
      expect(spec.melee).toBeDefined()
      for (const size of ['small', 'large'] as const) {
        expect(gearPower({ id: 1, item, level: 3 }, size)).toBe(spec.melee![size] + 6)
      }
      expect(isTwoHanded(item)).toBe(['greatsword', 'mace', 'axe'].includes(spec.melee!.family))
    }
  })

  it('무기·민첩·가속·무기 사용 변신의 공속을 곱하고 마지막에 330ms로 제한한다', () => {
    const p = starterProgress('keeper')
    const stats = deriveStats({ ...p, buffUntil: { wind: 1000 }, morph: 'skeleton' }, 100)
    expect(stats.attackMs).toBeCloseTo(PLAYER_ATTACK_MS / 1.18 / 1.024 / 1.33 / 1.18)
    expect(deriveStats({ ...p, morph: 'skeleton', buffUntil: { wind: 1, spark: 1, gleam: 1 } }).attackMs).toBe(MIN_ATTACK_MS)
    const plain = freshProgress()
    expect(deriveStats({ ...p, morph: 'wolf' }).attackBySize).toEqual(deriveStats({ ...plain, morph: 'wolf' }).attackBySize)
    expect(deriveStats({ ...p, morph: 'wolf' }).attackMs).toBe(deriveStats({ ...plain, morph: 'wolf' }).attackMs)
    for (const item of ['woodStaff', 'duskBrand'] as const) {
      const mage = starterProgress('weaver')
      mage.gear[0].item = item
      const d = deriveStats(mage)
      expect(d.attackBySize).toEqual({ small: d.attack, large: d.attack })
      expect(d.attackMs).toBeCloseTo(PLAYER_ATTACK_MS / 1.03)
    }
  })

  it('대검은 방패를 가방에 보관하고, 양손 사용 중 방패 및 가방이 찬 교체를 원자적으로 거절한다', () => {
    const p = starterProgress('keeper')
    addToBag(p, 'ironShield')
    addToBag(p, 'duskBrand')
    p.equipped.shield = 3
    const world = new World()
    const id = world.addPlayer('교체', p)
    const equip = (gearId: number) => world.input(id, { type: 'equip', gearId })
    expect(equip(4)).toMatchObject({ text: expect.stringContaining('방패를 가방') })
    expect(world.state(id)!.self).toMatchObject({ block: 0, equipped: { weapon: 4, shield: null } })
    expect(equip(3)).toMatchObject({ text: expect.stringContaining('먼저 해제') })
    equip(1)
    equip(3)
    expect(world.progress(id)!.equipped).toEqual(p.equipped)
    while (bagSlots(p) < BAG_SLOTS) addToBag(p, 'robe')
    const full = world.addPlayer('가득', p)
    expect(world.input(full, { type: 'equip', gearId: 4 })).toMatchObject({ text: expect.stringContaining('가득') })
    expect(world.progress(full)).toMatchObject({ gear: p.gear, equipped: p.equipped })
  })

  it('11판 착용 ID와 강화를 보존하고, 충돌 저장은 가방이 가득 찼어도 방패 사본을 잃지 않는다', () => {
    const p = starterProgress('keeper')
    p.gear[0] = { id: 1, item: 'nightBlade', level: 7 }
    const { shield, ...old } = p.equipped
    expect(restoreBag({ ...p, equipped: old })).toMatchObject({ equipped: { ...old, shield: null }, gear: p.gear })
    addToBag(p, 'towerShield')
    p.gear[2].level = 4
    p.equipped.shield = 3
    while (bagSlots(p) < BAG_SLOTS) addToBag(p, 'robe')
    const fixed = restoreBag(p)
    expect(fixed.equipped).toEqual({ ...old, shield: null })
    expect(fixed.gear).toEqual(p.gear)
    expect(bagSlots(fixed)).toBe(BAG_SLOTS + 1)
    expect(addToBag(fixed, 'robe')).toBe(false)
    expect(restoreBag(fixed)).toEqual(fixed)
  })

  it('마법사는 지팡이와 가벼운 방패를 함께 들고 낮은 막기 확률을 얻는다', () => {
    const p = starterProgress('weaver')
    addToBag(p, 'buckler')
    addToBag(p, 'towerShield')
    const world = new World(), id = world.addPlayer('방패술사', p)
    world.input(id, { type: 'equip', gearId: 3 })
    expect(world.state(id)!.self).toMatchObject({ block: .04, equipped: { weapon: 1, shield: 3 } })
    expect(world.input(id, { type: 'equip', gearId: 4 })).toMatchObject({ text: expect.stringContaining('기사 전용') })
    expect(shieldBlockChance(.9, 'keeper')).toBe(.25)
    expect(shieldBlockChance(.9, 'weaver')).toBe(.25)
  })

  it('시드가 같은 근접 평타는 막기 확률만큼 무효가 되고 보스 광역기는 방패를 통과한다', () => {
    let seed = 171
    const world = new World(() => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32))
    const p = starterProgress('keeper')
    p.gear[1].level = 90
    addToBag(p, 'towerShield')
    p.equipped.shield = 3
    const id = world.addPlayer('막기시험', { ...p, map: 'hollow', level: 40, hp: 400, tile: { x: 34, y: 33 } })
    let blocks = 0, hits = 0, slams = 0
    for (let t = 100; t <= 600000; t += 100) {
      world.tick(t)
      const state = world.state(id)!
      const boss = state.monsters.find(m => m.kind === 'poolCrown')!
      const slam = state.events.some(e => e.kind === 'bossCast' && e.target === boss.id)
      for (const e of state.events) {
        if (e.kind !== 'hit' || e.attacker !== boss.id || e.target !== id) continue
        if (slam) {
          expect(e.blocked).toBeFalsy()
          if (e.damage) slams++
        } else if (e.blocked) {
          expect(e.damage).toBe(0)
          blocks++
        } else if (e.damage) hits++
      }
      world.clearEvents()
    }
    expect(slams).toBeGreaterThan(25)
    expect(Math.abs(blocks / (hits + blocks) - .24)).toBeLessThan(.05)
  })

  it('층 배율·새 몹의 이동·방어·감속을 적용하고 모든 보스를 큰 몹으로 분류한다', () => {
    for (const f of FLOORS) {
      expect(MONSTERS[f.boss].size).toBe('large')
      const pack = MAP_COMBAT[f.map].spawns.map(s => s.kind)
      for (const kind of ['caveBat', 'silkSpider', 'stoneBear']) expect(pack).toContain(kind)
      const bear = monsterStats('stoneBear', f.map)
      const boar = monsterStats(f.depth === 1 ? 'shaleTusk' : 'basaltTusk', f.map)
      expect(bear.defense).toBe(Math.round((boar.defense / f.stats + 3) * f.stats))
      expect(bear.hp).toBe(boar.hp)
      expect(bear.gold).toBe(boar.gold)
    }
    expect(MONSTERS.cinderKnight.size).toBe('large')
    expect(MONSTERS.caveBat.stepMs).toBeLessThan(MONSTERS.mossling.stepMs)
    const p = starterProgress('keeper')
    const world = new World(() => .5)
    const spiderSpawn = MAP_COMBAT.hollow.spawns.find(s => s.kind === 'silkSpider')!.at
    const start = { x: spiderSpawn.x - 1, y: spiderSpawn.y }
    const id = world.addPlayer('거미줄', { ...p, map: 'hollow', tile: start })
    world.tick(100)
    const spider = world.state(id)!.monsters.find(m => m.kind === 'silkSpider')!
    expect(world.state(id)!.events).toContainEqual(expect.objectContaining({ kind: 'hit', attacker: spider.id, target: id, damage: 8 }))
    world.input(id, { type: 'move', x: start.x - 1, y: start.y })
    world.tick(200)
    world.tick(450)
    expect(world.state(id)!.players[0].x).toBeCloseTo(start.x - 250 / 375)
    expect(movementMs({ ...p, slowedUntil: 1300 }, 1300)).toBe(250)
  })

  it.each(['caveBat', 'silkSpider', 'stoneBear'] as const)('자동사냥이 %s를 선택해 처치하고 현지 보상을 받는다', kind => {
    const p = starterProgress('keeper')
    p.level = 25
    const home = MAP_COMBAT.vault.spawns.find(s => s.kind === kind)!.at
    const tile = neighbors(home, t => isMonsterWalkable(t, 'vault'))[0]
    p.gear[0] = { id: 1, item: kind === 'stoneBear' ? 'quarryBlade' : 'steelKnife', level: 6 }
    p.gear[1].level = 25
    const world = new World(() => .5, () => .01)
    const id = world.addPlayer('자동기사', { ...p, map: 'vault', tile, hp: deriveStats(p).maxHp,
      inventory: { fineTonic: 50 }, autoSettings: { ...p.autoSettings, radius: 2, haste: false } })
    world.tick(100)
    const target = world.state(id)!.monsters.find(m => m.kind === kind)!
    world.input(id, { type: 'autoToggle' })
    let selected = false, killed = false
    for (let now = 200; now <= 45000 && !killed; now += 100) {
      world.clearEvents()
      world.tick(now)
      const state = world.state(id)!
      selected ||= state.self.auto.target === target.id
      killed = state.events.some(e => e.kind === 'death' && e.target === target.id)
      if (killed) {
        expect(state.self.xp).toBeGreaterThanOrEqual(monsterStats(kind, 'vault').xp)
        expect(state.drops.some(d => d.kind === 'gold' && d.amount === monsterStats(kind, 'vault').gold)).toBe(true)
      }
    }
    expect({ selected, killed }).toEqual({ selected: true, killed: true })
  })

  it.each(['splitCoal', 'kilnRing'] as const)('%s가 실제 피격 대상마다 해당 크기의 강화 무기 피해를 사용한다', skill => {
    const world = new World(() => .5)
    const p = starterProgress('keeper')
    p.gear[0] = { id: 1, item: 'quarryBlade', level: 3 }
    const id = world.addPlayer('스킬검사', { ...p, tile: { x: 46, y: 33 }, level: 25, skills: [skill], quickbar: [skill] })
    const seen = new Set<string>()
    const species = new Map<string, keyof typeof MONSTERS>()
    for (let t = 100; t < 18000; t += 100) {
      world.tick(t)
      const state = world.state(id)!
      for (const mob of state.monsters) species.set(mob.id, mob.kind)
      const candidates = state.monsters.filter(m => Math.max(Math.abs(m.x-46), Math.abs(m.y-33)) <= 1 && !seen.has(m.size))
      if (state.events.some(e => e.kind === 'skill' && e.caster === id)) {
        for (const e of state.events) if (e.kind === 'hit' && e.attacker === id) {
          const spec = monsterStats(species.get(e.target)!, 'field')
          expect(e.damage).toBe(Math.round(state.self.attackBySize[spec.size] * SKILLS[skill].effect.power) - spec.defense)
          seen.add(spec.size)
        }
      }
      if (seen.size === 2) break
      const ready = skill === 'kilnRing' ? new Set(candidates.map(m => m.size)).size === 2 : candidates.length > 0
      if (ready) world.input(id, { type: 'quickUse', slot: 0, id: candidates[0].id })
      world.clearEvents()
    }
    expect(seen).toEqual(new Set(['small', 'large']))
  })
})
