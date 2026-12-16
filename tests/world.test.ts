import { emptyEquipment } from '../shared/src/gear.js'
import { describe, expect, it } from 'vitest'
import {
  deathXpLoss, DROP_LIFETIME_MS, gainXp, MONSTERS, rollDamage, rollLoot,
} from '../shared/src/content.js'
import { deriveStats, maxHp } from '../shared/src/stats.js'
import { isSafe, SPAWN } from '../shared/src/map.js'
import { freshProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'

describe('전투 수치', () => {
  it('빗나감과 공격력 ±2를 굴린다', () => {
    expect(rollDamage(10, () => .01)).toBe(0)
    const minimum = [.5, 0]
    const maximum = [.5, .999]
    expect(rollDamage(10, () => minimum.shift()!)).toBe(8)
    expect(rollDamage(10, () => maximum.shift()!)).toBe(12)
  })

  it('여러 레벨을 넘겨도 남은 경험치가 이어지고 최대 HP와 공격력이 증가한다', () => {
    expect(gainXp(1, 29, 1)).toEqual({ level: 2, xp: 0 })
    expect(gainXp(1, 14, 77)).toEqual({ level: 3, xp: 2 })
    expect(maxHp(2)).toBe(61)
    expect(deriveStats({ ...freshProgress(), level: 2,
      gear: [{ item: 'bronzeSplinter', level: 0, id: 1 }], equipped: { ...emptyEquipment(), weapon: 1, armor: null } }).attack).toBe(15)
    expect([deathXpLoss(0), deathXpLoss(1), deathXpLoss(25)]).toEqual([0, 1, 3])
  })

  it('금화는 확정이며 물약·무기·보스 전용 무기는 각 확률로 굴린다', () => {
    expect(rollLoot('mossling', () => .9)).toEqual([{ kind: 'gold', amount: 10 }])
    expect(rollLoot('mossling', () => .2)[1]).toEqual({ kind: 'item', item: 'emberTonic', amount: 1 })
    const rolls = [.9, .05, .9, .9]
    expect(rollLoot('mossling', () => rolls.shift()!)[1]).toMatchObject({ item: 'bronzeSplinter' })
    expect(rollLoot('cinderKnight', () => .1)[1]).toMatchObject({ item: 'basaltBrand' })
  })
})

function defeated() {
  const world = new World(() => .2)
  const first = world.addPlayer('사냥꾼', { ...freshProgress(), xp: 18, tile: { x: 40, y: 32 } })
  world.tick(100)
  const monster = world.state(first)!.monsters[0]
  world.input(first, { type: 'attack', id: monster.id })
  for (let tick = 200; tick <= 1800; tick += 100) world.tick(tick)
  return { world, first, monster }
}

describe('서버 게임 규칙', () => {
  it('몬스터를 죽이면 레벨을 올리고 리스폰 대기 동안 맵에서 제거한다', () => {
    const { world, first, monster } = defeated()
    expect(world.progress(first)).toMatchObject({ level: 2, xp: 6, hp: 61 })
    expect(world.state(first)!.monsters.some(candidate => candidate.id === monster.id)).toBe(false)
    expect(world.state(first)!.drops).toHaveLength(2)
    world.tick(1800 + MONSTERS.mossling.respawnMs)
    expect(world.state(first)!.monsters.find(candidate => candidate.id === monster.id)?.hp).toBe(MONSTERS.mossling.hp)
  })

  it('멀리서는 줍지 못하고 아이템은 첫 도달자에게 한 번만 지급된다', () => {
    const { world, first } = defeated()
    const remote = world.addPlayer('마을손님', freshProgress())
    const second = world.addPlayer('여행자', { ...freshProgress(), tile: { x: 40, y: 32 } })
    const item = world.state(first)!.drops.find(drop => drop.kind === 'item')!
    world.input(remote, { type: 'pickup', id: item.id })
    world.tick(1900)
    expect(world.progress(remote)!.inventory.emberTonic).toBe(2)
    world.input(second, { type: 'pickup', id: item.id })
    world.tick(2000)
    world.input(first, { type: 'pickup', id: item.id })
    world.tick(2100)
    expect(world.progress(second)!.inventory.emberTonic).toBe(3)
    expect(world.progress(first)!.inventory.emberTonic).toBe(2)
    expect(world.state(first)!.drops.map(drop => drop.kind)).toEqual(['gold'])
  })

  it('만료된 드랍을 제거하고 보상을 지급하지 않는다', () => {
    const { world, first } = defeated()
    const gold = world.state(first)!.drops.find(drop => drop.kind === 'gold')!
    world.input(first, { type: 'pickup', id: gold.id })
    world.tick(1800 + DROP_LIFETIME_MS)
    expect(world.progress(first)!.gold).toBe(0)
    expect(world.state(first)!.drops).toHaveLength(0)
  })

  it('보유 무기만 장착·해제하며 물약은 HP가 깎였을 때 쿨타임을 지켜 사용한다', () => {
    const world = new World(() => .5)
    const player = world.addPlayer('보급꾼', { ...freshProgress(), hp: 7, inventory: { emberTonic: 2, bronzeSplinter: 1 } })
    world.input(player, { type: 'equip', item: 'duskBrand' })
    expect(world.state(player)!.self.attack).toBe(10)
    world.input(player, { type: 'equip', item: 'bronzeSplinter' })
    expect(world.state(player)!.self.attack).toBe(14)
    world.input(player, { type: 'equip', item: 'bronzeSplinter' })
    expect(world.state(player)!.self.attack).toBe(10)
    world.input(player, { type: 'use', item: 'emberTonic' })
    world.input(player, { type: 'use', item: 'emberTonic' })
    expect(world.progress(player)).toMatchObject({ hp: 31, inventory: { emberTonic: 1 } })
    world.tick(1000)
    world.input(player, { type: 'use', item: 'emberTonic' })
    expect(world.progress(player)).toMatchObject({ hp: 52, inventory: {} })
    expect(world.progress(player)?.inventory.emberTonic).toBeUndefined()
  })

  it('시야 안의 플레이어를 추격하다 안전지대에 들어가면 복귀한다', () => {
    const world = new World(() => .5)
    const player = world.addPlayer('길잡이', { ...freshProgress(), tile: { x: 38, y: 32 } })
    world.tick(100)
    const monster = world.state(player)!.monsters[0]
    world.tick(400)
    expect(world.state(player)!.monsters[0].x).toBeLessThan(monster.x)
    world.input(player, { type: 'move', ...SPAWN })
    for (let tick = 500; tick <= 3000; tick += 100) {
      world.tick(tick)
      expect(world.state(player)!.monsters.every(actor => !isSafe({ x: Math.round(actor.x), y: Math.round(actor.y) }))).toBe(true)
    }
    expect(world.state(player)!.self.safe).toBe(true)
    expect(world.state(player)!.monsters[0]).toMatchObject({ x: 41, y: 32 })
  })

  it('죽으면 레벨을 유지하며 경험치 일부를 잃고 마을에서 부활한다', () => {
    const world = new World(() => .5)
    const player = world.addPlayer('검객', { ...freshProgress(), level: 2, xp: 25, hp: 1, tile: { x: 52, y: 27 } })
    world.tick(100)
    expect(world.progress(player)).toMatchObject({ level: 2, xp: 22, hp: 61, tile: SPAWN })
    expect(world.state(player)!.events).toContainEqual({ kind: 'respawn', target: player, at: SPAWN })
  })
})
