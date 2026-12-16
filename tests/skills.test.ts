import { emptyEquipment } from '../shared/src/gear.js'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { rollLoot } from '../shared/src/content.js'
import { maxHp, maxMp, REGEN_MS } from '../shared/src/stats.js'
import { DEFAULT_AUTO } from '../shared/src/auto.js'
import { MERCHANT } from '../shared/src/map.js'
import { lineClear } from '../shared/src/path.js'
import { SKILLS } from '../shared/src/skills.js'
import type { Job, SkillId } from '../shared/src/skills.js'
import { parseMessage } from '../server/src/messages.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import type { Progress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'

function setup(job: Job, skills: SkillId[], overrides: Partial<Progress> = {}) {
  const world = new World(() => .5)
  const level = 20
  const id = world.addPlayer('불씨객', { ...freshProgress(job), job, level, skills,
    tile: { x: 40, y: 32 }, mp: maxMp(level, job), hp: maxHp(level, job), quickbar: [...skills], ...overrides })
  world.tick(100)
  const state = () => world.state(id)!
  const cast = (slot: number, target?: string) => world.input(id, { type: 'quickUse', slot, id: target })
  return { world, id, state, cast }
}

describe('스킬 판정과 성장', () => {
  it('완료 틱에 MP를 한 번 쓰며 시전·공유 지연 및 개별 재사용을 적용한다', () => {
    const { world, id, state, cast } = setup('weaver', ['spindle', 'snag'], { level: 5, map: 'hollow', tile: { x: 8, y: 8 }, mp: 20 })
    const mob = state().monsters[0].id
    cast(0, mob)
    expect(cast(1, mob)).toMatchObject({ text: '시전 중입니다.' })
    world.tick(399)
    expect(state().self.mp).toBe(20)
    world.tick(400)
    expect(state().self.mp).toBe(15)
    expect(cast(0, mob)).toMatchObject({ text: '스킬을 다시 준비하고 있습니다.' })
    expect(cast(1, mob)).toBeUndefined()
    world.tick(949)
    expect(state().self.mp).toBe(15)
    world.tick(950)
    expect(state().self.mp).toBe(8)
    expect(state().self.cooldowns.spindle).toBe(1750)
    world.tick(2700.25)
    expect(world.progress(id)!.skillCooldowns.snag).toBe(4750)
    expect(cast(0, mob)).toBeUndefined()
    world.input(id, { type: 'move', x: 8, y: 8 })
    world.tick(3100)
    expect(state().self.cooldowns.spindle).toBeUndefined()
  })

  it('MP 부족, 타 직업·미습득 등록, 플레이어·다른 층·시야·사거리 밖 대상을 거부한다', () => {
    const { world, id, state, cast } = setup('weaver', ['spindle'], { map: 'vault', tile: { x: 11, y: 10 } })
    const targets = state().monsters
    expect(cast(0, targets.find(m => m.x === 8 && m.y === 9)!.id)).toMatchObject({ text: '사거리 또는 시야 밖입니다.' })
    expect(cast(0, targets.at(-1)!.id)).toMatchObject({ text: '사거리 또는 시야 밖입니다.' })
    for (const target of [id, 'm1']) expect(cast(0, target)).toMatchObject({ type: 'notice' })
    world.input(id, { type: 'quickBind', item: 'splitCoal', slot: 0 })
    expect(state().self.quickbar[0]).toBe('spindle')
    expect(lineClear({ x: 1, y: 1 }, { x: 3, y: 3 }, p => !(p.x === 2 && p.y === 1))).toBe(false)
    const dry = setup('weaver', ['spindle'], { mp: 4 })
    expect(dry.cast(0, dry.state().monsters[0].id)).toMatchObject({ text: 'MP가 부족합니다.' })
    expect(dry.state().self.cooldowns).toEqual({})
  })

  it('시전 중 대상이 죽으면 MP와 재사용을 보존한다', () => {
    const { world, state, cast } = setup('weaver', ['spindle'], { mp: 20 })
    const killer = world.addPlayer('근접객', { ...freshProgress(), level: 30, tile: { x: 40, y: 32 } })
    const mob = state().monsters[0].id
    cast(0, mob)
    world.input(killer, { type: 'attack', id: mob })
    world.tick(200)
    world.tick(400)
    expect(state().self).toMatchObject({ mp: 20, cooldowns: {} })
    expect(state().events.some(e => e.kind === 'skill')).toBe(false)
  })

  it('범위 안의 여러 몬스터만 맞히고 안전지대에서는 발동하지 않는다', () => {
    const { world, state, cast } = setup('weaver', ['scatter'], { level: 24, tile: { x: 43, y: 32 } })
    const ids = [state().monsters[0].id, state().monsters[2].id]
    cast(0, ids[0])
    world.tick(800)
    expect(state().events.filter(e => e.kind === 'hit' && e.attacker.startsWith('p')).map(e => e.target)).toEqual(ids)
    const town = setup('weaver', ['scatter'], { level: 24, tile: MERCHANT })
    expect(town.cast(0)).toMatchObject({ type: 'notice' })
  })

  it('기절 중 행동이 멈추고 기절과 감속이 지정한 틱에 풀린다', () => {
    for (const [job, skill, status] of [['keeper', 'rattle', 'stunned'], ['weaver', 'snag', 'slowed']] as const) {
      const { world, state, cast } = setup(job, [skill], { map: 'vault', tile: { x: 34, y: 33 },
        gear: [{ id: 1, item: 'basaltMantle', level: 80 }], equipped: { ...emptyEquipment(), weapon: null, armor: 1 } })
      const mob = state().monsters.find(m => m.kind === 'vaultKnight')!.id
      cast(0, mob)
      world.tick(300)
      const until = 300 + SKILLS[skill].effect.duration
      if (skill === 'rattle') {
        world.clearEvents()
        world.tick(1600)
        expect(state().events.some(e => e.kind === 'hit' && e.attacker === mob)).toBe(false)
      } else {
        world.input(state().players[0].id, { type: 'move', x: 31, y: 33 })
        for (let t = 400; t <= 1000; t += 100) world.tick(t)
        const moving = state().monsters.find(m => m.id === mob)!
        // It has started pursuing, but has not completed even one slowed step.
        expect(moving.x).toBeGreaterThan(34)
        expect(moving.x).toBeLessThan(35)
      }
      world.tick(until - 1)
      expect(state().monsters.find(m => m.id === mob)![status]).toBe(true)
      world.tick(until)
      expect(state().monsters.find(m => m.id === mob)![status]).toBe(false)
    }
  })

  it('스킬 버프는 가속과 공존하고 같은 스킬을 시전하면 시간만 갱신한다', () => {
    const { world, state, cast } = setup('keeper', ['kilnHide'], { tile: MERCHANT, buffs: { wind: 90000 } })
    const base = state().self.defense
    cast(0)
    world.tick(500)
    expect(state().self.defense).toBe(base + 22)
    world.tick(14500)
    cast(0)
    world.tick(14900)
    expect(state().self).toMatchObject({ defense: base + 22, wards: { kilnHide: 300000 } })
    expect(state().self.buffs.wind).toBeGreaterThan(0)
    world.tick(314900)
    expect(state().self.defense).toBe(base)
  })

  it('자동 MP 하한과 우선순위, 바닥·순간이동 점유 및 취소를 검증한다', () => {
    const { world, state, id } = setup('weaver', ['spindle', 'snag', 'hemStep'], { mp: 12 })
    world.input(id, { type: 'autoSettings', settings: { ...DEFAULT_AUTO, priority: ['snag', 'spindle'], mpFloor: 90 } })
    world.input(id, { type: 'autoToggle' })
    world.tick(200)
    world.tick(500)
    expect(state().events.some(e => e.kind === 'skill' && e.skill === 'bolt')).toBe(true)
    expect(state().self.mp).toBe(12)
    const town = setup('weaver', ['hemStep'], { tile: MERCHANT, mp: 20 })
    const jump = (x: number, y: number) => town.world.input(town.id, { type: 'quickUse', slot: 0, point: { x, y } })
    for (const [x, y] of [[36, 31], [37, 31], [39, 32]]) expect(jump(x, y)).toMatchObject({ type: 'notice' })
    jump(34, 33)
    town.world.addPlayer('자리손님', { ...freshProgress(), tile: { x: 34, y: 33 } })
    town.world.tick(300)
    expect(town.state().self.mp).toBe(20)
    jump(34, 32)
    town.world.tick(500)
    expect(town.world.progress(town.id)).toMatchObject({ tile: { x: 34, y: 32 }, mp: 9 })
  })

  it('자동 회복 HP 기준과 버프 유지, 공격 스킬 차순위를 실제 발동에 반영한다', () => {
    const support = setup('weaver', ['mend', 'ashLens'], { hp: 50, tile: MERCHANT,
      autoSettings: { ...DEFAULT_AUTO, healHp: 1, skillHealHp: 75, maintainWard: true } })
    support.world.input(support.id, { type: 'autoToggle' })
    for (let t = 200; t <= 1700; t += 100) support.world.tick(t)
    expect(support.state().events.filter(e => e.kind === 'skill').map(e => e.skill)).toEqual(['mend', 'ashLens'])
    expect(support.world.progress(support.id)!.hp).toBe(50 + Math.ceil(maxHp(20, 'weaver') * .4) + 9)

    const attack = setup('weaver', ['snag', 'spindle'], { level: 5, map: 'hollow', tile: { x: 8, y: 8 },
      skillCooldowns: { snag: 5000 }, autoSettings: { ...DEFAULT_AUTO, priority: ['snag', 'spindle'] } })
    attack.world.input(attack.id, { type: 'autoToggle' })
    for (let t = 200; t <= 600; t += 100) attack.world.tick(t)
    expect(attack.state().events.filter(e => e.kind === 'skill').map(e => e.skill)).toEqual(['spindle'])
  })

  it('책 구매와 습득에 레벨·직업·중복 조건을 적용하고 거부한 책을 보존한다', () => {
    const { world, state, id } = setup('weaver', [], { level: 1, tile: MERCHANT, gold: 500,
      inventory: { book_splitCoal: 1, book_snag: 1, book_spindle: 2 } })
    const use = (item: 'book_splitCoal' | 'book_snag' | 'book_spindle') => world.input(id, { type: 'use', item })
    world.input(id, { type: 'shopOpen' })
    world.tick(200)
    expect(world.input(id, { type: 'buy', item: 'book_snag' })).toMatchObject({ text: '레벨 5에 익힐 수 있습니다.' })
    expect(world.input(id, { type: 'buy', item: 'book_fault' })).toMatchObject({ text: '상점에서 판매하지 않는 물건입니다.' })
    expect(use('book_splitCoal')).toMatchObject({ text: '기사 전용입니다.' })
    expect(use('book_snag')).toMatchObject({ text: '레벨 5에 익힐 수 있습니다.' })
    use('book_spindle')
    expect(use('book_spindle')).toMatchObject({ text: '이미 익힌 스킬입니다.' })
    expect(state().self).toMatchObject({ skills: ['spindle'], gold: 500, inventory: { book_splitCoal: 1, book_snag: 1, book_spindle: 1 } })
    expect(rollLoot('vaultKnight', () => 0, 'vault')).toContainEqual({ kind: 'item', item: 'book_scatter', amount: 1 })
  })

  it('MP 물약과 자연 회복을 최대치까지 적용한다', () => {
    const { world, id, state } = setup('weaver', [], { tile: MERCHANT, mp: 0, inventory: { dewInk: 2 } })
    world.input(id, { type: 'use', item: 'dewInk' })
    world.input(id, { type: 'use', item: 'dewInk' })
    expect(state().self.mp).toBe(30)
    world.tick(REGEN_MS)
    expect(state().self.mp).toBe(37)
    for (let tick = 2; tick <= 40; tick++) world.tick(tick * REGEN_MS)
    expect(state().self.mp).toBe(state().self.maxMp)
    world.input(id, { type: 'use', item: 'dewInk' })
    expect(state().self.inventory.dewInk).toBe(1)
    expect(parseMessage('{"type":"quickUse","slot":0,"point":{"x":1.5,"y":0}}')).toBeUndefined()
  })
})

it('3판의 실제 파일 형식에서 직업과 MP를 보충하고 장비·단축칸·자동 설정을 왕복 저장한다', async () => {
  await mkdir('.scratch', { recursive: true })
  const dir = await mkdtemp(resolve('.scratch/ed3-'))
  try {
    const store = new ProgressStore(dir)
    const name = '옛불객'
    const old = { level: 13, xp: 93, hp: 64, gold: 75, map: 'hollow', tile: { x: 9, y: 8 },
      gear: [{ id: 7, item: 'briarEdge', level: 6 }], equipped: { ...emptyEquipment(), weapon: 7, armor: null }, nextGearId: 8,
      inventory: { emberTonic: 3 }, quickbar: ['emberTonic', null, 'homeSeal', ...Array(7).fill(null)],
      buffs: { wind: 10000 }, autoSettings: { radius: 9, healHp: 51, returnHp: 20, pickupRadius: 3, pickup: 'gold', boss: false, haste: true },
    }
    await writeFile(join(dir, createHash('sha256').update(name).digest('hex') + '.json'), JSON.stringify(old))
    const migrated = store.read(name)
    expect(migrated).toMatchObject({ ...old, xp: Math.floor(93 * 1038 / 294), job: 'keeper', mp: maxMp(13, 'keeper'), skills: ['rattle'] })
    store.write({ name, owner: name.toLowerCase(), slot: 0 }, migrated)
    expect(store.read(name)).toEqual(migrated)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
