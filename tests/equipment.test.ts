import { FLOORS } from '../shared/src/floors.js'
import { describe, expect, it } from 'vitest'
import { addToBag, bagSlots } from '../server/src/bag.js'
import { parseMessage } from '../server/src/messages.js'
import { freshProgress, restoreBag } from '../server/src/progress.js'
import { World } from '../server/src/world.js'
import { emptyEquipment, equipDestination, GEAR_ITEMS, GEAR_SLOTS } from '../shared/src/gear.js'
import type { GearId, GearSlot } from '../shared/src/gear.js'
import { ITEM_IDS, MONSTERS, rollLoot } from '../shared/src/content.js'
import type { MonsterKind } from '../shared/src/content.js'
import { deriveStats, effective } from '../shared/src/stats.js'

const kit: GearId[] = ['woodStaff', 'clothHood', 'robe', 'clothGloves', 'chainGreaves', 'chainBoots',
  'recoveryBelt', 'springNecklace', 'sageEarring', 'mightRing', 'mightRing', 'buckler', 'redEarring']

function equippedKit() {
  const p = freshProgress()
  for (const item of kit) {
    addToBag(p, item)
    p.equipped[equipDestination(p.equipped, item)] = p.gear.at(-1)!.id
  }
  return p
}

describe('8판 장비', () => {
  it('각 부위의 사본을 장착·교체·해제하고 잘못 지정한 부위를 거절한다', () => {
    const p = equippedKit()
    p.inventory = {} // All equipment copies fit after the last unequip.
    const old = { ...p.equipped }
    for (const item of kit) addToBag(p, item)
    const world = new World()
    const id = world.addPlayer('교체시험', p)
    const equip = (gearId: number, slot: GearSlot) => world.input(id, { type: 'equip', gearId, slot })
    for (const slot of GEAR_SLOTS) {
      const original = old[slot]!
      const spare = p.gear[kit.length + original - 1].id
      expect(equip(spare, slot === 'weapon' ? 'boots' : 'weapon')).toMatchObject({ type: 'notice' })
      expect(world.progress(id)!.equipped[slot]).toBe(original)
      equip(spare, slot)
      expect(world.progress(id)!.equipped[slot]).toBe(spare)
      equip(spare, slot)
      expect(world.progress(id)!.equipped[slot]).toBeNull()
    }
    expect(parseMessage(JSON.stringify({ type: 'equip', gearId: 1, slot: 'bag' }))).toBeUndefined()
    expect(world.progress(id)!.equipped).toEqual(emptyEquipment())
  })

  it('같은 반지 두 개를 빈 손부터 끼고 세 번째 반지로 왼손만 교체한다', () => {
    const p = freshProgress()
    addToBag(p, 'strengthRing', 2)
    addToBag(p, 'magicRing')
    const world = new World(), id = world.addPlayer('양손시험', p)
    const equip = (gearId: number) => world.input(id, { type: 'equip', gearId })
    equip(1)
    equip(2)
    expect(world.state(id)!.self).toMatchObject({ equipped: { ringLeft: 1, ringRight: 2 }, stats: { strength: 8 } })
    equip(3)
    expect(world.state(id)!.self).toMatchObject({ equipped: { ringLeft: 3, ringRight: 2 }, stats: { strength: 7, magic: 5 } })
    equip(2)
    equip(1)
    expect(world.progress(id)!.equipped).toMatchObject({ ringLeft: 3, ringRight: 1 })
  })

  it('양손과 천 장비를 포함한 모든 보너스를 소프트 상한 적용 전에 합산한다', () => {
    const p = equippedKit()
    p.level = 12
    p.allocated.strength = 9
    const base = deriveStats({ ...p, equipped: emptyEquipment() })
    const stats = deriveStats(p)
    expect(stats.stats).toEqual({ strength: 21, agility: 4, vitality: 11, magic: 7, mana: 12 })
    expect(stats.attack).toBe(Math.floor(effective(21) * 1.7 + 11 * .9) + 1)
    expect(stats.defense).toBe(base.defense + 6)
    expect(stats.maxHp).toBe(base.maxHp + 12 + 11)
    expect(stats.maxMp).toBe(base.maxMp + 36 + 3 * 11)
    expect(stats).toMatchObject({ hpRegen: 4, mpRegen: 4 })
    const bare = deriveStats({ ...p, morph: 'wolf' })
    expect(bare.stats).toEqual({ ...stats.stats, magic: 5 })
    expect(bare.defense - deriveStats({ ...p, morph: 'wolf', equipped: emptyEquipment() }).defense).toBe(6)
  })

  it('HP·MP 장신구를 벗으면 현재 수치도 새 최대치에서 멈춘다', () => {
    const p = freshProgress()
    for (const item of ['hideBelt', 'copperNecklace'] as const) {
      addToBag(p, item)
      p.equipped[equipDestination(p.equipped, item)] = p.gear.at(-1)!.id
    }
    const stats = deriveStats(p)
    const world = new World(), id = world.addPlayer('해제시험', { ...p, hp: stats.maxHp, mp: stats.maxMp })
    expect(world.progress(id)).toMatchObject({ hp: 56, mp: 32 })
    world.input(id, { type: 'equip', gearId: 1 })
    world.input(id, { type: 'equip', gearId: 2 })
    expect(world.progress(id)).toMatchObject({ hp: 52, mp: 28 })
    world.input(id, { type: 'equip', gearId: 1 })
    expect(world.progress(id)!.hp).toBe(52)
  })

  it('방어구 6종만 방어구 주문서를 소모하고 증발한 투구 칸을 비운다', () => {
    const p = equippedKit()
    p.inventory.coatScript = 7
    const world = new World(() => .99), id = world.addPlayer('강화시험', p)
    for (const slot of GEAR_SLOTS) {
      const gearId = p.equipped[slot]!
      const valid = ['helm', 'armor', 'gloves', 'greaves', 'boots', 'shield'].includes(slot)
      world.input(id, { type: 'enhance', gearId, scroll: 'coatScript', level: 0, confirmRisk: false })
      expect(world.progress(id)!.gear.find(piece => piece.id === gearId)!.level).toBe(valid ? 1 : 0)
    }
    expect(world.progress(id)!.inventory.coatScript).toBe(1)
    const helm = p.gear.find(entry => entry.id === p.equipped.helm)!
    helm.level = 4
    const second = world.addPlayer('위험강화', p)
    world.input(second, { type: 'enhance', gearId: helm.id, scroll: 'coatScript', level: 4, confirmRisk: true })
    expect(world.progress(second)!.equipped.helm).toBeNull()
    expect(world.progress(second)!.gear.some(entry => entry.id === helm.id)).toBe(false)
  })

  it('7판 두 칸은 유지하고 잘못된 부위·중복 반지 참조는 빈 칸으로 복구한다', () => {
    const p = equippedKit()
    const old = { weapon: p.equipped.weapon, armor: p.equipped.armor }
    expect(restoreBag({ gear: p.gear, equipped: old }).equipped).toEqual({ ...emptyEquipment(), ...old })
    const damaged = { ...p.equipped, helm: p.equipped.boots, ringRight: p.equipped.ringLeft }
    expect(restoreBag({ ...p, equipped: damaged }).equipped).toEqual({ ...p.equipped, helm: null, ringRight: null })
    expect(restoreBag(p)).toMatchObject({ equipped: p.equipped, gear: p.gear, nextGearId: p.nextGearId })
  })

  it('고정 시드에서 등급별 장비가 나오고 슬라임 30마리당 약 4.1칸을 사용한다', () => {
    let seed = 79013
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
    let slots = 0
    for (let hunt = 0; hunt < 1000; hunt++) {
      const p = freshProgress()
      const initial = bagSlots(p)
      for (let kill = 0; kill < 30; kill++) {
        for (const loot of rollLoot('mossling', random)) if (loot.kind === 'item') addToBag(p, loot.item)
      }
      slots += bagSlots(p) - initial
    }
    expect(Math.abs(slots / 1000 - 4.1)).toBeLessThan(.15)
    const early = new Set<string>(), late = new Set<string>(), knight = new Set<string>()
    for (const kind of Object.keys(MONSTERS) as MonsterKind[]) {
      const map = FLOORS.find(f => f.boss === kind)?.map ?? 'field'
      const found = kind === 'cinderKnight' ? knight : MONSTERS[kind].tone === 'crypt' ? late : early
      for (let i = 0; i < 10000; i++) {
        for (const loot of rollLoot(kind, random, map)) if (loot.kind === 'item') found.add(loot.item)
      }
    }
    for (const item of Object.keys(GEAR_ITEMS) as GearId[]) {
      expect(ITEM_IDS).toContain(item)
      if (GEAR_ITEMS[item].buy === null) expect(early.has(item) || late.has(item) || knight.has(item)).toBe(true)
    }
    for (const item of ['plateHelm', 'plateGloves', 'plateGreaves', 'plateBoots']) expect(knight.has(item)).toBe(true)
    for (const item of ['plateHelm', 'plateGloves', 'plateGreaves', 'plateBoots', 'mightRing', 'magicRing', 'recoveryBelt', 'springNecklace', 'sageEarring']) {
      expect(early.has(item)).toBe(false)
      expect(late.has(item)).toBe(true)
    }
  })
})

it('착용한 장비는 가방 칸을 차지하지 않는다', async () => {
  const { bagSlots } = await import('../server/src/bag.js')
  const bag = { inventory: { emberTonic: 1 }, nextGearId: 3,
    gear: [{ id: 1, item: 'bronzeSplinter' as const, level: 0 }, { id: 2, item: 'pineVest' as const, level: 0 }],
    equipped: { weapon: 1, armor: null } as any }
  expect(bagSlots(bag)).toBe(2)
  bag.equipped.armor = 2
  expect(bagSlots(bag)).toBe(1)
})
