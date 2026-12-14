import { emptyEquipment } from '../shared/src/gear.js'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  actionTimes, BAG_SLOTS, enhancementChance, ITEMS, PLAYER_ATTACK_MS, PLAYER_STEP_MS, POTION_COOLDOWN_MS,
  RETURN_CAST_MS, BUFFS, STACK_LIMIT,
} from '../shared/src/content.js'
import type { BuffId, BuffTimes, Gear } from '../shared/src/content.js'
import { MERCHANT, SPAWN } from '../shared/src/map.js'
import { parseMessage } from '../server/src/messages.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { World } from '../server/src/world.js'

const wild = { x: 37, y: 32 }
const blade: Gear = { id: 1, item: 'bronzeSplinter', level: 0 }
const armor: Gear = { id: 2, item: 'pineVest', level: 0 }

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

describe('가속과 퀵바', () => {
  const buffs = ['wind', 'spark', 'gleam'] as const
  const combinations = [
    [[], 1, 1],
    [['wind'], 1.33, 1.33],
    [['spark'], 1, 1.33],
    [['gleam'], 1.15, 1.15],
    [['wind', 'spark'], 1.33, 1.33 ** 2],
    [['wind', 'gleam'], 1.33 * 1.15, 1.33 * 1.15],
    [['spark', 'gleam'], 1.15, 1.33 * 1.15],
    [buffs, 1.33 * 1.15, 1.33 ** 2 * 1.15],
  ] as const
  it.each(combinations)('활성 단계 %j를 이동·공격에 곱하고 만료를 제외한다', (active, movement, attack) => {
    const remaining: BuffTimes = {}
    for (const buff of active) remaining[buff] = 200
    expect(actionTimes(remaining, 199).stepMs).toBeCloseTo(PLAYER_STEP_MS / movement)
    expect(actionTimes(remaining, 199).attackMs).toBeCloseTo(PLAYER_ATTACK_MS / attack)
    expect(actionTimes(remaining, 200)).toEqual({ stepMs: PLAYER_STEP_MS, attackMs: PLAYER_ATTACK_MS })
  })

  it.each([
    ['pinewind', 'wind'], ['flintPulse', 'spark'], ['moonGleam', 'gleam'], ['experiencePotion', 'experience'],
  ] as const)('%s 재사용은 해당 단계 시간만 갱신하고 빈 퀵바 배치를 보존한다', (item, buff: BuffId) => {
    const world = new World(() => .5)
    const player = world.addPlayer('솔잎길손', { ...freshProgress(), inventory: { [item]: 2 }, buffs: { spark: 120_000 } })
    world.input(player, { type: 'quickBind', slot: 9, item })
    world.input(player, { type: 'quickUse', slot: 9 })
    world.input(player, { type: 'quickUse', slot: 9 })
    expect(world.state(player)!.self).toMatchObject({ inventory: { [item]: 1 }, buffs: { [buff]: BUFFS[buff].duration },
      cooldowns: { [item]: POTION_COOLDOWN_MS } })
    world.tick(2_000)
    world.input(player, { type: 'quickUse', slot: 9 })
    const saved = world.progress(player)!
    expect(saved.inventory[item]).toBeUndefined()
    expect(saved.quickbar[9]).toBe(item)
    expect(saved.buffs[buff]).toBe(BUFFS[buff].duration)
    if (buff !== 'spark') expect(saved.buffs.spark).toBe(118_000)
    expect(actionTimes(saved.buffs, 0)).toEqual(actionTimes({ ...saved.buffs, [buff]: 1 }, 0))
    world.tick(2_100)
    expect(world.state(player)!.players[0].hasted).toBe(true)
  })

  it('공격에 2단을 적용해 다음 타격이 더 일찍 일어난다', () => {
    const hitTimes = (buffs: BuffTimes) => {
      const world = new World(() => .5)
      const player = world.addPlayer('타격꾼', { ...freshProgress(), tile: { x: 40, y: 32 }, buffs })
      world.tick(100)
      world.input(player, { type: 'attack', id: world.state(player)!.monsters[0].id })
      const times: number[] = []
      for (let now = 200; now <= 1100; now += 100) {
        world.clearEvents()
        world.tick(now)
        if (world.state(player)!.events.some(event => event.kind === 'hit' && event.attacker === player)) times.push(now)
      }
      return times
    }
    expect(hitTimes({})).toEqual([200, 1000])
    expect(hitTimes({ spark: 2000 })).toEqual([200, 800])
  })
})

describe('귀환', () => {
  it('이동 명령으로 취소하고, 재시전이 완료돼야 귀환 및 소모한다', () => {
    const world = new World(() => .99)
    const player = world.addPlayer('귀향객', { ...freshProgress(), inventory: { homeSeal: 2 }, tile: wild })
    world.input(player, { type: 'use', item: 'homeSeal' })
    world.tick(RETURN_CAST_MS - 1)
    expect(world.state(player)!.players[0].casting).toBe(true)
    world.input(player, { type: 'move', ...wild })
    world.tick(RETURN_CAST_MS)
    expect(world.state(player)!.players[0]).toMatchObject({ ...wild, casting: false })
    expect(world.progress(player)!.inventory.homeSeal).toBe(2)
    world.input(player, { type: 'use', item: 'homeSeal' })
    world.tick(RETURN_CAST_MS * 2)
    expect(world.state(player)!.players[0]).toMatchObject({ ...SPAWN, casting: false })
    expect(world.progress(player)!.inventory.homeSeal).toBe(1)
    expect(world.state(player)!.events).toContainEqual({ kind: 'return', at: SPAWN, target: player })
    world.tick(RETURN_CAST_MS * 4)
    expect(world.input(player, { type: 'use', item: 'homeSeal' })?.type).toBe('notice')
    expect(world.progress(player)!.inventory.homeSeal).toBe(1)
  })

  it('죽은 상태에는 시전하지 않고 시전 중 죽어도 소모하지 않는다', () => {
    const world = new World(() => .5)
    const helpless = world.addPlayer('빈사객', { ...freshProgress(), hp: 0, tile: wild, inventory: { homeSeal: 1 } })
    world.input(helpless, { type: 'use', item: 'homeSeal' })
    world.tick(800)
    expect(world.state(helpless)!.players[0]).toMatchObject({ ...wild, hp: 0, casting: false })
    const player = world.addPlayer('폐허손님',
      { ...freshProgress(), hp: 1, tile: { x: 52, y: 27 }, inventory: { homeSeal: 1 } })
    world.input(player, { type: 'use', item: 'homeSeal' })
    world.tick(900)
    expect(world.state(player)!.players.find(actor => actor.id === player)).toMatchObject({ ...SPAWN, casting: false })
    expect(world.progress(player)!.inventory.homeSeal).toBe(1)
    expect(world.state(player)!.events).toContainEqual({ kind: 'respawn', at: SPAWN, target: player })
  })
})

describe('강화', () => {
  it('안전선을 기준으로 단계마다 성공률을 내리고 10% 하한을 적용한다', () => {
    expect(Array.from({ length: 14 }, (_, index) => enhancementChance('weapon', index + 1)))
      .toEqual([1, 1, 1, 1, 1, 1, .50, .40, .33, .25, .20, .15, .10, .10])
    expect(Array.from({ length: 12 }, (_, index) => enhancementChance('armor', index + 1)))
      .toEqual([1, 1, 1, 1, .50, .40, .33, .25, .20, .15, .10, .10])
  })

  it('고정 시드에서 안전 강화는 전부 성공하고 위험 강화는 성공과 증발이 모두 나온다', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const world = new World(seededRandom(4507))
      let success = 0
      let lost = 0
      for (let copy = 0; copy < 24; copy++) {
        const player = world.addPlayer(`새김꾼${copy}`, { ...freshProgress(),
          gear: [blade, armor, { ...blade, id: 3 }], equipped: { ...emptyEquipment(), weapon: 1, armor: 2 },
          inventory: { bladeScript: 7, coatScript: 4 },
        })
        const weaponAt = (level: number, confirmRisk = false) =>
          world.input(player, { type: 'enhance', gearId: 1, scroll: 'bladeScript', level, confirmRisk })
        for (let level = 0; level < 6; level++) weaponAt(level)
        for (let level = 0; level < 4; level++) {
          world.input(player, { type: 'enhance', gearId: 2, scroll: 'coatScript', level, confirmRisk: false })
        }
        expect(world.state(player)!.self).toMatchObject({ attack: 26, defense: 6, gear: [
          { ...blade, level: 6 }, { ...armor, level: 4 }, { ...blade, id: 3 },
        ] })
        expect(weaponAt(5, true)?.type).toBe('notice') // stale selection
        expect(weaponAt(6)?.type).toBe('notice')
        expect(world.progress(player)!.inventory.bladeScript).toBe(1)
        world.clearEvents()
        weaponAt(6, true)
        const state = world.state(player)!
        const result = state.events.find(event => event.kind === 'enhance')!
        expect(result).toMatchObject({ announce: true, target: player })
        if (state.self.equipped.weapon === null) {
          lost++
          expect(state.self.attack).toBe(10)
          expect(state.self.gear.find(entry => entry.id === 1)).toBeUndefined()
          expect(result).toMatchObject({ success: false })
        } else {
          success++
          expect(state.self.gear.find(entry => entry.id === 1)?.level).toBe(7)
          expect(result).toMatchObject({ success: true })
        }
        expect(state.self.gear.find(entry => entry.id === 3)?.level).toBe(0)
        expect(state.self.inventory.bladeScript).toBeUndefined()
        world.removePlayer(player)
      }
      expect(success).toBeGreaterThan(0)
      expect(lost).toBeGreaterThan(0)
      expect(log).toHaveBeenCalledTimes(24 * 11)
      expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({
        event: 'enhance', player: '새김꾼23', item: '단검', before: 6, success: expect.any(Boolean),
      })
    } finally {
      log.mockRestore()
    }
  })

  it('강화한 방어구가 실제 받는 피해를 줄이고 증발하면 즉시 장착 해제한다', () => {
    const world = new World(() => .99)
    const player = world.addPlayer('겹옷객', { ...freshProgress(), tile: { x: 40, y: 32 },
      gear: [{ ...armor, level: 4 }], equipped: { ...emptyEquipment(), weapon: null, armor: 2 }, inventory: { coatScript: 1 },
    })
    world.tick(100)
    expect(world.state(player)!.players[0].hp).toBe(51)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      world.input(player, { type: 'enhance', gearId: 2, scroll: 'coatScript', level: 4, confirmRisk: true })
    } finally {
      log.mockRestore()
    }
    world.tick(1200)
    expect(world.state(player)!.self).toMatchObject({ defense: 0, equipped: { armor: null }, gear: [] })
    expect(world.state(player)!.players[0]).toMatchObject({ hp: 45, armored: false })
  })
})

describe('상점·저장 호환', () => {
  it('상점 권한, 판매 목록·보유량·장착 상태, 거래 금화를 검증한다', () => {
    const world = new World(() => .5)
    const player = world.addPlayer('손님', { ...freshProgress(), tile: MERCHANT, gold: ITEMS.bronzeSplinter.buy })
    expect(world.input(player, { type: 'buy', item: 'bronzeSplinter' })?.type).toBe('notice')
    expect(world.progress(player)!.gear).toHaveLength(0)
    world.input(player, { type: 'shopOpen' })
    world.tick(100)
    expect(world.state(player)!.self.shop).toBe(true)
    world.input(player, { type: 'buy', item: 'moonGleam' })
    expect(world.progress(player)!.gold).toBe(22)
    world.input(player, { type: 'buy', item: 'bronzeSplinter' })
    expect(world.progress(player)).toMatchObject({ gold: 0, gear: [blade] })
    world.input(player, { type: 'buy', item: 'pinewind' })
    expect(world.progress(player)!.inventory.pinewind).toBeUndefined()
    world.input(player, { type: 'equip', gearId: 1 })
    world.input(player, { type: 'sell', gearId: 1 })
    expect(world.progress(player)!.gear).toEqual([blade])
    world.input(player, { type: 'equip', gearId: 1 })
    world.input(player, { type: 'sell', gearId: 1 })
    expect(world.progress(player)).toMatchObject({ gold: 7, gear: [] })
    world.input(player, { type: 'sell', item: 'emberTonic' })
    expect(world.progress(player)).toMatchObject({ gold: 8, inventory: { emberTonic: 1 } })
    world.input(player, { type: 'move', ...SPAWN })
    world.input(player, { type: 'buy', item: 'pinewind' })
    expect(world.state(player)!.self.shop).toBe(false)
    expect(world.progress(player)!.gold).toBe(8)
  })

  it('가득 찬 가방에는 새 묶음·장비를 넣지 않고 기존 묶음 한도까지 거래한다', () => {
    const world = new World(() => .5)
    const player = world.addPlayer('짐꾼', { ...freshProgress(), tile: MERCHANT, gold: 100,
      inventory: { emberTonic: STACK_LIMIT - 1 }, gear: Array.from({ length: BAG_SLOTS - 1 }, (_, index) =>
        ({ ...blade, id: index + 1 })),
    })
    world.input(player, { type: 'shopOpen' })
    world.tick(100)
    world.input(player, { type: 'buy', item: 'pinewind' })
    world.input(player, { type: 'buy', item: 'bronzeSplinter' })
    expect(world.progress(player)!.gold).toBe(100)
    world.input(player, { type: 'buy', item: 'emberTonic' })
    world.input(player, { type: 'buy', item: 'emberTonic' })
    expect(world.progress(player)).toMatchObject({ gold: 97, inventory: { emberTonic: STACK_LIMIT } })
  })

  it('범위를 벗어난 슬롯과 장비 등록, 잘못된 강화·판매 입력을 거부한다', () => {
    for (const message of [
      { type: 'quickUse', slot: 10 }, { type: 'quickBind', slot: 0, item: 'bronzeSplinter' },
      { type: 'quickBind', slot: -1, item: 'emberTonic' }, { type: 'sell', item: 'bronzeSplinter' },
      { type: 'enhance', scroll: 'pinewind', gearId: 1, level: 0, confirmRisk: false },
      { type: 'enhance', scroll: 'bladeScript', gearId: 1, level: 0, confirmRisk: 'false' },
    ]) expect(parseMessage(JSON.stringify(message))).toBeUndefined()
  })

  it('1판 저장의 동종 무기를 개별 장비로 변환하며 장착과 기존 진행은 유지한다', async () => {
    await mkdir('.scratch', { recursive: true })
    const folder = await mkdtemp(resolve('.scratch/legacy-'))
    const name = '잿빛객'
    const file = createHash('sha256').update(name).digest('hex') + '.json'
    try {
      await writeFile(join(folder, file), JSON.stringify({
        level: 2, xp: 5, hp: 47, gold: 19, inventory: { bronzeSplinter: 2, emberTonic: 3 },
        weapon: 'bronzeSplinter', tile: wild,
      }))
      const store = new ProgressStore(folder)
      const progress = store.read(name)
      expect(progress).toMatchObject({
        level: 2, xp: 5, hp: 47, gold: 19, tile: wild, inventory: { emberTonic: 3 },
        gear: [blade, { ...blade, id: 2 }], nextGearId: 3, equipped: { ...emptyEquipment(), weapon: 1, armor: null },
      })
      expect(progress.inventory.bronzeSplinter).toBeUndefined()
      expect(progress.quickbar).toEqual(freshProgress().quickbar)
      store.write({ name, owner: name.toLowerCase(), slot: 0 }, progress)
      expect(store.read(name)).toEqual(progress)
    } finally {
      await rm(folder, { force: true, recursive: true })
    }
  })
})
