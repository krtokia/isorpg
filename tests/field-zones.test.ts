import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isFieldBossGear, isRareGear } from '../shared/src/boss-gear.js'
import { applyFrontReduction, isFrontAttack, reflectedDamage } from '../shared/src/combat.js'
import { ITEMS, MAP_COMBAT, MONSTERS, isFieldBoss, rollLoot } from '../shared/src/content.js'
import { RULES } from '../shared/src/generated/tables.js'
import { FLOORS } from '../shared/src/floors.js'
import { emptyEquipment, equipDestination } from '../shared/src/gear.js'
import { CAVE_ENTRANCE, FIELD_MAP, HIDEOUT, MAPS, SPAWN, areaName, distance, fieldZone, isHideoutAt, isMonsterWalkable, isWalkable, samePoint } from '../shared/src/map.js'
import { neighbors } from '../shared/src/path.js'
import { deriveStats } from '../shared/src/stats.js'
import { FIELD_BOSSES, ZONES } from '../shared/src/zones.js'
import { bagCapacity } from '../server/src/bag.js'
import { ProgressStore, freshProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'

function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function strongProgress(job: 'keeper' | 'weaver', level: number, tile: { x: number; y: number }) {
  const p = freshProgress(job)
  p.level = level
  p.tile = tile
  p.gear = [
    { id: 1, item: job === 'keeper' ? 'sootSaber' : 'crystalStaff', level: 6 },
    { id: 2, item: 'shaleCoat', level: 4 },
  ]
  p.equipped = { ...emptyEquipment(), weapon: 1, armor: 2 }
  p.nextGearId = 3
  p.allocated = job === 'keeper'
    ? { strength: 8, vitality: 4, agility: 0, magic: 0, mana: 0 }
    : { strength: 0, vitality: 2, agility: 0, magic: 8, mana: 2 }
  const stats = deriveStats(p)
  p.hp = stats.maxHp
  p.mp = stats.maxMp
  return p
}

describe('14판 지상 4구역 · 구역 보스 4 · 재방문 보상', () => {
  it('지상 4구역 이름·경계·바위 동굴 입구·강도 소굴 안내·지상 출현 정리를 검증한다', () => {
    expect(MAPS.field.size).toBe(96)
    expect(ZONES.map(z => z.id)).toEqual(['farmland', 'forest', 'deadlands', 'outpost'])
    expect(areaName('field', SPAWN)).toBe('변방 마을')
    expect(areaName('field', { x: 45, y: 34 })).toBe('마을 앞 경작지')
    expect(areaName('field', { x: 33, y: 60 })).toBe('위험한 숲')
    expect(areaName('field', { x: 48, y: 16 })).toBe('죽음의 땅')
    expect(areaName('field', { x: 74, y: 58 })).toBe('반란군 주둔지')

    // Rock cave exit preserved and hideout placeholder in Zone 1
    expect(MAPS.field.exits.some(e => samePoint(e.at, CAVE_ENTRANCE) && e.to === 'hollow')).toBe(true)
    expect(fieldZone(HIDEOUT.at)).toBe('farmland')
    expect(isHideoutAt(HIDEOUT.at, 'field')).toBe(true)

    // Field spawn cleanup: caveBat & silkSpider absent on field, present in MONSTERS and dungeons
    const fieldKinds = new Set(MAP_COMBAT.field.spawns.map(s => s.kind))
    expect(fieldKinds.has('caveBat')).toBe(false)
    expect(fieldKinds.has('silkSpider')).toBe(false)
    expect(MONSTERS.caveBat.name).toBe('갈색 박쥐')
    expect(MONSTERS.silkSpider.name).toBe('실거미')
    for (const floor of FLOORS) {
      const floorKinds = new Set(MAP_COMBAT[floor.map].spawns.map(s => s.kind))
      expect(floorKinds.has('caveBat')).toBe(true)
      expect(floorKinds.has('silkSpider')).toBe(true)
    }

    // All 4 zone bosses have count 1 and every field spawn is walkable in its zone
    for (const zone of ZONES) {
      expect(MAP_COMBAT.field.spawns.filter(s => s.kind === zone.boss)).toHaveLength(1)
    }
    for (const spawn of MAP_COMBAT.field.spawns) {
      expect(isMonsterWalkable(spawn.at, 'field')).toBe(true)
      const spec = MONSTERS[spawn.kind]
      if ('zone' in spec && spec.zone) expect(fieldZone(spawn.at)).toBe(spec.zone)
    }

    // Walking onto Bandit Hideout shows "준비 중" notice and stays on field
    const world = new World(() => .5)
    const id = world.addPlayer('탐험가', strongProgress('keeper', 5, { x: HIDEOUT.at.x - 1, y: HIDEOUT.at.y }))
    world.input(id, { type: 'move', ...HIDEOUT.at })
    let sawNotice = false
    for (let t = 100; t <= 1500; t += 100) {
      world.tick(t)
      const s = world.state(id)!
      if (s.events.some(e => e.kind === 'notice' && e.text.includes('준비 중'))) sawNotice = true
      expect(s.map).toBe(FIELD_MAP)
      world.clearEvents()
    }
    expect(sawNotice).toBe(true)
  })

  it('허수아비는 이동하지 않고 인접 시 제자리에서 공격한다', () => {
    const world = new World(() => .5)
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'scarecrow')!.at
    const id = world.addPlayer('훈련생', strongProgress('keeper', 8, { x: spawn.x + 2, y: spawn.y }))
    world.tick(100)
    const scarecrowId = world.state(id)!.monsters.find(m => m.kind === 'scarecrow' && samePoint(m, spawn))!.id

    // At distance 2, scarecrow does not chase or leave its home tile even when hit
    world.input(id, { type: 'move', x: spawn.x + 2, y: spawn.y })
    for (let t = 200; t <= 2000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const sc = world.state(id)!.monsters.find(m => m.id === scarecrowId)!
      expect(samePoint(sc, spawn)).toBe(true)
      expect(world.state(id)!.events.some(e => e.kind === 'hit' && e.attacker === scarecrowId)).toBe(false)
    }

    // Move adjacent: scarecrow attacks in place without moving
    world.input(id, { type: 'move', x: spawn.x + 1, y: spawn.y })
    let attacked = false
    for (let t = 2100; t <= 5000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(id)!
      const sc = s.monsters.find(m => m.id === scarecrowId)!
      expect(samePoint(sc, spawn)).toBe(true)
      if (s.events.some(e => e.kind === 'hit' && e.attacker === scarecrowId && e.target === id)) attacked = true
    }
    expect(attacked).toBe(true)
  })

  it('늑대 무리는 한 마리가 어그로를 끌면 2~3마리 무리가 함께 달려든다', () => {
    const world = new World(() => .5)
    const wolves = MAP_COMBAT.field.spawns.filter(s => s.kind === 'forest_wolf').slice(0, 3)
    const targetSpawn = wolves[0].at
    const id = world.addPlayer('숲사냥꾼', strongProgress('keeper', 15, { x: targetSpawn.x - 1, y: targetSpawn.y }))
    world.tick(100)
    const packIds = new Set(world.state(id)!.monsters
      .filter(m => m.kind === 'forest_wolf' && distance(m, targetSpawn) <= 5)
      .map(m => m.id))
    expect(packIds.size).toBeGreaterThanOrEqual(2)

    const attackers = new Set<string>()
    for (let t = 200; t <= 4500; t += 100) {
      world.clearEvents()
      world.tick(t)
      for (const e of world.state(id)!.events) {
        if (e.kind === 'hit' && e.target === id && packIds.has(e.attacker)) attackers.add(e.attacker)
      }
    }
    expect(attackers.size).toBeGreaterThanOrEqual(2)
  })

  it('원거리 일반몹(돌팔매꾼·해골 궁수·반란군 궁수)은 인접해도 도망치지 않고 투사체를 쏜다', () => {
    for (const [kind, expectedProj] of [
      ['goblin_slinger', 'stone'],
      ['skeleton_archer', 'arrow'],
      ['rebel_archer', 'arrow'],
    ] as const) {
      const world = new World(() => .5)
      const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === kind)!.at
      const adjacent = { x: spawn.x - 1, y: spawn.y }
      expect(isWalkable(adjacent, 'field')).toBe(true)
      const id = world.addPlayer('근접검사', strongProgress('keeper', 28, adjacent))
      world.tick(100)
      const mob = world.state(id)!.monsters.find(m => m.kind === kind && samePoint(m, spawn))!
      let shot = false
      for (let t = 200; t <= 3500; t += 100) {
        world.clearEvents()
        world.tick(t)
        const s = world.state(id)!
        const current = s.monsters.find(m => m.id === mob.id)!
        // Must not step away from adjacent player
        expect(distance(current, adjacent)).toBeLessThanOrEqual(1)
        if (s.events.some(e => e.kind === 'skill' && e.caster === mob.id && e.skill === expectedProj)) shot = true
      }
      expect(shot).toBe(true)
    }
  })

  it('방패병은 바라보는 정면 3방향 피격 피해를 크게 줄이고 측면·후면은 정상 피해를 받는다', () => {
    // Pure rule checks
    expect(isFrontAttack({ x: 10, y: 11 }, { x: 10, y: 10 }, 2)).toBe(true) // facing south (dir 2)
    expect(isFrontAttack({ x: 11, y: 11 }, { x: 10, y: 10 }, 2)).toBe(true) // front-right diagonal
    expect(isFrontAttack({ x: 11, y: 10 }, { x: 10, y: 10 }, 2)).toBe(false) // side
    expect(isFrontAttack({ x: 10, y: 9 }, { x: 10, y: 10 }, 2)).toBe(false) // back
    expect(applyFrontReduction(100, 0.55)).toBe(45)

    // World test: face player (front) vs second player behind shield_trooper (back)
    const world = new World(() => .5)
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'shield_trooper')!.at
    const frontPlayer = world.addPlayer('정면기사', strongProgress('keeper', 25, { x: spawn.x, y: spawn.y + 1 }))
    const backPlayer = world.addPlayer('후면기사', strongProgress('keeper', 25, { x: spawn.x, y: spawn.y - 1 }))
    world.tick(100)
    const mob = world.state(frontPlayer)!.monsters.find(m => m.kind === 'shield_trooper' && samePoint(m, spawn))!

    // Let shield_trooper face frontPlayer (south) by letting it hit frontPlayer first, then both attack
    world.input(frontPlayer, { type: 'attack', id: mob.id })
    world.input(backPlayer, { type: 'attack', id: mob.id })
    let frontHit: { damage: number; reduced?: boolean } | undefined
    let backHit: { damage: number; reduced?: boolean } | undefined
    for (let t = 200; t <= 3000 && (!frontHit || !backHit); t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(frontPlayer)!
      const m = s.monsters.find(x => x.id === mob.id)
      if (!m) break
      for (const e of s.events) {
        if (e.kind === 'hit' && e.target === mob.id && e.damage > 0) {
          if (e.attacker === frontPlayer && !frontHit && isFrontAttack({ x: spawn.x, y: spawn.y + 1 }, m, m.direction)) {
            frontHit = { damage: e.damage, reduced: e.reduced }
          }
          if (e.attacker === backPlayer && !backHit && !isFrontAttack({ x: spawn.x, y: spawn.y - 1 }, m, m.direction)) {
            backHit = { damage: e.damage, reduced: e.reduced }
          }
        }
      }
    }
    expect(frontHit?.reduced).toBe(true)
    expect(backHit?.reduced).toBeUndefined()
    expect(frontHit!.damage).toBeLessThan(backHit!.damage * 0.6)
  })

  it('창병은 근접 사거리 2칸에서 공격한다', () => {
    const world = new World(() => .5)
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'spear_trooper')!.at
    expect(MONSTERS.spear_trooper.range).toBe(2)
    expect(MONSTERS.spear_trooper.attackKind).toBe('melee')
    const id = world.addPlayer('창시험', strongProgress('keeper', 25, { x: spawn.x - 2, y: spawn.y }))
    world.tick(100)
    const spear = world.state(id)!.monsters.find(m => m.kind === 'spear_trooper' && samePoint(m, spawn))!
    let hitAtDist2 = false
    for (let t = 200; t <= 2500; t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(id)!
      const cur = s.monsters.find(m => m.id === spear.id)!
      if (s.events.some(e => e.kind === 'hit' && e.attacker === spear.id && e.target === id) && distance(cur, { x: spawn.x - 2, y: spawn.y }) === 2) {
        hitAtDist2 = true
        break
      }
    }
    expect(hitAtDist2).toBe(true)
  })

  it('경작 기계는 정면 2칸 내려찍기를 예고하며 옆 한 걸음으로 회피되고 돌진하지 않는다', () => {
    // 1) Standing inside warning tiles takes heavy plow_slam hit
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'tiller_machine')!.at
    const worldHit = new World(() => .5)
    const p1 = worldHit.addPlayer('맞는기사', strongProgress('keeper', 18, { x: spawn.x - 1, y: spawn.y }))
    let warningTiles: { x: number; y: number }[] | undefined
    let bossTileAtWarn: { x: number; y: number } | undefined
    let slamHit = 0
    for (let t = 100; t <= 8000; t += 100) {
      worldHit.clearEvents()
      worldHit.tick(t)
      const s = worldHit.state(p1)!
      const boss = s.monsters.find(m => m.kind === 'tiller_machine')!
      if (boss.warning?.pattern === 'plow_slam' && !warningTiles) {
        warningTiles = boss.warning.tiles
        bossTileAtWarn = { x: boss.x, y: boss.y }
      }
      if (s.events.some(e => e.kind === 'bossCast' && e.pattern === 'plow_slam')) {
        // Boss stays in place (no dash)
        expect(samePoint(boss, bossTileAtWarn!)).toBe(true)
        const hit = s.events.find(e => e.kind === 'hit' && e.attacker === boss.id && e.target === p1)
        if (hit && hit.kind === 'hit') slamHit = hit.damage
        break
      }
    }
    expect(warningTiles).toHaveLength(2)
    expect(slamHit).toBeGreaterThan(80)

    // 2) Sidestepping 1 tile out of warning tiles avoids plow_slam completely
    const worldDodge = new World(() => .5)
    const p2 = worldDodge.addPlayer('피하는기사', strongProgress('keeper', 18, { x: spawn.x - 1, y: spawn.y }))
    let dodged = false
    let dodgeHit = 0
    for (let t = 100; t <= 8000; t += 100) {
      worldDodge.clearEvents()
      worldDodge.tick(t)
      const s = worldDodge.state(p2)!
      const boss = s.monsters.find(m => m.kind === 'tiller_machine')!
      if (boss.warning?.pattern === 'plow_slam' && !dodged) {
        worldDodge.input(p2, { type: 'move', x: spawn.x - 1, y: spawn.y - 1 })
        dodged = true
      }
      if (s.events.some(e => e.kind === 'bossCast' && e.pattern === 'plow_slam')) {
        const hit = s.events.find(e => e.kind === 'hit' && e.attacker === boss.id && e.target === p2)
        if (hit && hit.kind === 'hit') dodgeHit = hit.damage
        break
      }
    }
    expect(dodged).toBe(true)
    expect(dodgeHit).toBe(0)
  })

  it('나무정령은 HP 절반쯤 뿌리 자가치유를 1회 발동하고 뿌리 파괴 시 즉시 중단된다', () => {
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'treant')!.at
    const world = new World(() => .5)
    const p = strongProgress('keeper', 30, { x: spawn.x - 1, y: spawn.y })
    p.inventory = { royalTonic: 20 }
    const id = world.addPlayer('벌목꾼', p)
    world.tick(100)
    const bossId = world.state(id)!.monsters.find(m => m.kind === 'treant')!.id

    // Attack treant until root_heal spawns treant_root
    world.input(id, { type: 'attack', id: bossId })
    let rootId: string | undefined
    let sawHeal = false
    let prevHp = MONSTERS.treant.hp
    for (let t = 200; t <= 35000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(id)!
      const me = s.players[0]
      if (me.hp < me.maxHp * 0.7) world.input(id, { type: 'use', item: 'royalTonic' })
      const boss = s.monsters.find(m => m.id === bossId)!
      const root = s.monsters.find(m => m.kind === 'treant_root')
      if (root && !rootId) {
        rootId = root.id
        // Stop hitting boss briefly to observe at least 1 healing tick before breaking root
        world.input(id, { type: 'move', x: me.x, y: me.y })
      }
      if (rootId && boss.hp > prevHp) {
        sawHeal = true
        // Now break the root with basic attacks!
        world.input(id, { type: 'attack', id: rootId })
      }
      prevHp = boss.hp
      if (sawHeal && !s.monsters.some(m => m.kind === 'treant_root')) {
        // Healing must stop immediately once root is destroyed
        expect(boss.healing).toBeUndefined()
        break
      }
    }
    expect(rootId).toBeDefined()
    expect(sawHeal).toBe(true)

    // Continue fighting boss to death — root_heal must NOT trigger a second time in the same fight
    world.input(id, { type: 'attack', id: bossId })
    let secondRoot = false
    let bossDied = false
    for (let t = 35100; t <= 80000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(id)!
      const me = s.players[0]
      if (me.hp < me.maxHp * 0.7) world.input(id, { type: 'use', item: 'royalTonic' })
      if (s.monsters.some(m => m.kind === 'treant_root')) secondRoot = true
      if (s.events.some(e => e.kind === 'death' && e.target === bossId)) {
        bossDied = true
        break
      }
    }
    expect(secondRoot).toBe(false)
    expect(bossDied).toBe(true)
  })

  it('강령술사는 부하 2종과 등장해 쓰러진 부하를 되살리고 광역마법을 시전하며 사망 시 부하도 동반 사망·보상 없음', () => {
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'necromancer')!.at
    const world = new World(() => .5, () => .01)
    const p = strongProgress('keeper', 48, { x: spawn.x - 1, y: spawn.y })
    p.gear.push({ id: 3, item: 'deadlands_ring', level: 0 }, { id: 4, item: 'deadlands_ring', level: 0 })
    p.equipped.ringLeft = 3
    p.equipped.ringRight = 4
    p.inventory = { royalTonic: 80, pinewind: 2, flintPulse: 2 }
    const id = world.addPlayer('성기사', p)
    world.input(id, { type: 'use', item: 'pinewind' })
    world.input(id, { type: 'use', item: 'flintPulse' })
    world.tick(100)

    const initialState = world.state(id)!
    const boss = initialState.monsters.find(m => m.kind === 'necromancer')!
    const retinue = initialState.monsters.filter(m =>
      (m.kind === 'skeletonSoldier' || m.kind === 'skeleton_archer') && distance(m, spawn) <= 3)
    expect(retinue.map(m => m.kind).sort()).toEqual(['skeletonSoldier', 'skeleton_archer'])
    // Retinue uses normal-mob HP (not 18% boss summon HP)
    expect(retinue.find(m => m.kind === 'skeletonSoldier')!.maxHp).toBe(MONSTERS.skeletonSoldier.hp)

    // Kill one retinue minion -> 0 XP and 0 drops
    const soldier = retinue.find(m => m.kind === 'skeletonSoldier')!
    const xpBefore = world.progress(id)!.xp
    world.input(id, { type: 'attack', id: soldier.id })
    let soldierDied = false
    for (let t = 200; t <= 12000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(id)!
      if (s.players[0].hp < s.players[0].maxHp * 0.7) world.input(id, { type: 'use', item: 'royalTonic' })
      if (s.events.some(e => e.kind === 'death' && e.target === soldier.id)) {
        soldierDied = true
        expect(world.progress(id)!.xp).toBe(xpBefore)
        expect(s.drops).toHaveLength(0)
        break
      }
    }
    expect(soldierDied).toBe(true)

    // Wait for Necromancer to cast both necro_aoe and necro_ritual (revive fallen soldier)
    let sawAoe = false
    let sawRevive = false
    for (let t = 12100; t <= 35000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(id)!
      if (s.players[0].hp < s.players[0].maxHp * 0.7) world.input(id, { type: 'use', item: 'royalTonic' })
      if (s.events.some(e => e.kind === 'bossCast' && e.pattern === 'necro_aoe')) sawAoe = true
      if (s.events.some(e => e.kind === 'bossCast' && e.pattern === 'necro_ritual')) sawRevive = true
      if (sawAoe && sawRevive) break
    }
    expect(sawAoe).toBe(true)
    expect(sawRevive).toBe(true)
    expect(world.state(id)!.monsters.filter(m =>
      (m.kind === 'skeletonSoldier' || m.kind === 'skeleton_archer') && distance(m, boss) <= 8).length).toBeGreaterThanOrEqual(2)

    // Kill Necromancer -> all living retinue die simultaneously
    world.input(id, { type: 'attack', id: boss.id })
    let bossKilled = false
    for (let t = 35100; t <= 95000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(id)!
      if (s.players[0].hp < s.players[0].maxHp * 0.7) world.input(id, { type: 'use', item: 'royalTonic' })
      if (s.events.some(e => e.kind === 'death' && e.target === boss.id)) {
        bossKilled = true
        const remainingRetinue = s.monsters.filter(m =>
          (m.kind === 'skeletonSoldier' || m.kind === 'skeleton_archer') && distance(m, spawn) <= 12)
        expect(remainingRetinue).toHaveLength(0)
        break
      }
    }
    expect(bossKilled).toBe(true)
  })

  it('흑기사는 정면 강타 예고로 플레이어를 약 1초 기절시키고, 해제 후 다음 칼질 전 회복·이동 틈을 남긴다', () => {
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'cinderKnight')!.at
    const world = new World(() => .5)
    const p = strongProgress('keeper', 50, { x: spawn.x - 1, y: spawn.y })
    p.inventory = { royalTonic: 10 }
    const id = world.addPlayer('방패검사', p)

    let stunnedAt = 0
    let stunClearedAt = 0
    let nextBossHitAt = 0
    let potionBlockedNotice = false
    let bossId = ''

    for (let t = 100; t <= 12000; t += 100) {
      world.clearEvents()
      world.tick(t)
      const s = world.state(id)!
      const boss = s.monsters.find(m => m.kind === 'cinderKnight')!
      bossId = boss.id

      if (!stunnedAt && s.events.some(e => e.kind === 'hit' && e.target === id && e.stun)) {
        stunnedAt = t
        expect(s.self.stunnedMs).toBeGreaterThanOrEqual(RULES.knight_bash_stun_ms - 100)
        expect(s.players[0].stunned).toBe(true)
        // While stunned, potion and movement are rejected
        const reply = world.input(id, { type: 'use', item: 'royalTonic' })
        if (reply?.type === 'notice' && reply.text.includes('기절')) potionBlockedNotice = true
        world.input(id, { type: 'move', x: spawn.x - 2, y: spawn.y })
      } else if (stunnedAt && !stunClearedAt) {
        if (!s.self.stunnedMs) {
          stunClearedAt = t
          // Must have stayed on original tile during stun
          expect(samePoint(s.players[0], { x: spawn.x - 1, y: spawn.y })).toBe(true)
          // Immediately able to drink potion in the recovery window
          world.input(id, { type: 'use', item: 'royalTonic' })
        }
      } else if (stunClearedAt && !nextBossHitAt) {
        if (s.events.some(e => e.kind === 'hit' && e.attacker === bossId && e.target === id)) {
          nextBossHitAt = t
          break
        }
      }
    }

    expect(stunnedAt).toBeGreaterThan(0)
    expect(potionBlockedNotice).toBe(true)
    expect(stunClearedAt - stunnedAt).toBeGreaterThanOrEqual(RULES.knight_bash_stun_ms)
    // Guaranteed post-stun recovery window before next melee hit
    expect(nextBossHitAt - stunClearedAt).toBeGreaterThanOrEqual(RULES.knight_bash_post_delay_ms - 100)
    // Potion succeeded after stun cleared
    expect(world.progress(id)!.inventory.royalTonic).toBe(9)

    // Auto-hunt pauses gracefully while stunned and resumes after stun expires
    const autoWorld = new World(() => .5)
    const ap = strongProgress('keeper', 50, { x: spawn.x - 1, y: spawn.y })
    ap.inventory = { royalTonic: 20 }
    ap.autoSettings = { ...ap.autoSettings, boss: true, radius: 6 }
    const aid = autoWorld.addPlayer('자동기절', ap)
    autoWorld.input(aid, { type: 'autoToggle' })
    let sawAutoStun = false
    let hitAfterStun = false
    let autoStunEnded = false
    for (let t = 100; t <= 16000; t += 100) {
      autoWorld.clearEvents()
      autoWorld.tick(t)
      const s = autoWorld.state(aid)!
      if (s.self.stunnedMs) {
        sawAutoStun = true
        expect(s.self.auto.action).not.toBeNull()
        expect(s.events.some(e => e.kind === 'hit' && e.attacker === aid)).toBe(false)
      } else if (sawAutoStun) {
        autoStunEnded = true
        if (s.events.some(e => e.kind === 'hit' && e.attacker === aid)) { hitAfterStun = true; break }
      }
    }
    expect(sawAutoStun).toBe(true)
    expect(autoStunEnded).toBe(true)
    expect(hitAfterStun).toBe(true)
  })

  it('주먹밥 버프·갱신·자동사냥 미사용, 정령의 수액, 부활의 돌(1개 소모·연쇄 금지·사망 처리 순서)을 검증한다', () => {
    // 1) Rice ball food buff + refresh without stacking + HP clamp on expiry + not auto-eaten
    const world = new World(() => .5)
    const p = strongProgress('keeper', 10, SPAWN)
    p.inventory = { rice_ball: 3, tree_sap: 2 }
    const baseMaxHp = deriveStats(p).maxHp
    const id = world.addPlayer('미식가', p)
    world.tick(100)

    world.input(id, { type: 'use', item: 'rice_ball' })
    world.tick(200)
    const buffed = world.state(id)!
    expect(buffed.self.maxHp).toBe(baseMaxHp + RULES.food_hp_bonus)
    expect(buffed.self.buffs.food_hp).toBeGreaterThan(RULES.food_hp_duration_ms - 500)
    expect(buffed.self.inventory.rice_ball).toBe(2)

    // Eat second rice ball later: duration refreshes, bonus does NOT stack
    world.tick(5200)
    world.input(id, { type: 'use', item: 'rice_ball' })
    world.tick(5300)
    const refreshed = world.state(id)!
    expect(refreshed.self.maxHp).toBe(baseMaxHp + RULES.food_hp_bonus)
    expect(refreshed.self.buffs.food_hp).toBeGreaterThan(RULES.food_hp_duration_ms - 500)
    expect(refreshed.self.inventory.rice_ball).toBe(1)

    // Auto-hunt does NOT auto-consume rice_ball
    world.input(id, { type: 'autoToggle' })
    world.tick(6000)
    expect(world.progress(id)!.inventory.rice_ball).toBe(1)

    // Expiry clamps HP back to baseMaxHp
    world.tick(5300 + RULES.food_hp_duration_ms + 200)
    const expired = world.state(id)!
    expect(expired.self.maxHp).toBe(baseMaxHp)
    expect(expired.players[0].hp).toBeLessThanOrEqual(baseMaxHp)

    // 2) Tree sap heals more than shop royalTonic and Treant drops ~5
    expect(ITEMS.tree_sap.heal!).toBeGreaterThan(ITEMS.royalTonic.heal!)
    const treantDrops = rollLoot('treant', () => .5, 'field')
    expect(treantDrops).toContainEqual({ kind: 'item', item: 'tree_sap', amount: FIELD_BOSSES.treant.bonusCount })
    expect(FIELD_BOSSES.treant.bonusCount).toBe(5)

    // 3) Revive stone: triggers BEFORE death/XP loss/respawn, consumes 1, 50% HP in place, cooldown stops chain consumption
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'cinderKnight')!.at
    const worldRev = new World(() => .5)
    const rp = freshProgress('weaver')
    rp.level = 10
    rp.xp = 200
    rp.tile = { x: spawn.x - 1, y: spawn.y }
    rp.hp = 10
    rp.inventory = { revive_stone: 2 }
    const revId = worldRev.addPlayer('불사조', rp)
    const revMaxHp = deriveStats(rp).maxHp

    let revived = false
    let diedAfterCooldownBlock = false
    for (let t = 100; t <= 12000; t += 100) {
      worldRev.clearEvents()
      worldRev.tick(t)
      const s = worldRev.state(revId)!
      if (!revived && s.events.some(e => e.kind === 'revive' && e.target === revId)) {
        revived = true
        // Stayed in place, no death/respawn event, no XP loss, 1 stone consumed, 50% HP, revive_cd active
        expect(s.events.some(e => e.kind === 'death' && e.target === revId)).toBe(false)
        expect(s.events.some(e => e.kind === 'respawn' && e.target === revId)).toBe(false)
        expect(samePoint(s.players[0], { x: spawn.x - 1, y: spawn.y })).toBe(true)
        expect(s.players[0].hp).toBe(Math.round(revMaxHp * RULES.revive_stone_hp_fraction))
        expect(s.self.xp).toBe(200)
        expect(s.self.inventory.revive_stone).toBe(1)
        expect(s.self.buffs.revive_cd).toBeGreaterThan(0)
      } else if (revived && s.events.some(e => e.kind === 'respawn' && e.target === revId)) {
        diedAfterCooldownBlock = true
        // Second lethal hit during cooldown MUST NOT consume second stone -> normal death/respawn + XP loss
        expect(s.self.inventory.revive_stone).toBe(1)
        expect(samePoint(s.players[0], SPAWN)).toBe(true)
        expect(s.self.xp).toBeLessThan(200)
        break
      }
    }
    expect(revived).toBe(true)
    expect(diedAfterCooldownBlock).toBe(true)
  })

  it('반사 방패(막기 반사)와 마나 투구·허리띠·각반·반지 희귀 장비를 검증한다', () => {
    expect(reflectedDamage(100, 0.35)).toBe(35)
    expect(isFieldBossGear('reflect_shield')).toBe(true)
    expect(isFieldBossGear('mana_helm')).toBe(true)
    expect(isRareGear('farmland_belt')).toBe(true)
    expect(isFieldBoss('tiller_machine')).toBe(true)
    expect(isFieldBoss('cinderKnight')).toBe(true)

    // Rare gear stat effects
    const baseWeaver = freshProgress('weaver')
    const baseStats = deriveStats(baseWeaver)
    const gearedWeaver = freshProgress('weaver')
    gearedWeaver.gear.push(
      { id: 10, item: 'mana_helm', level: 0 },
      { id: 11, item: 'farmland_belt', level: 0 },
      { id: 12, item: 'forest_greaves', level: 0 },
      { id: 13, item: 'deadlands_ring', level: 0 },
    )
    gearedWeaver.equipped[equipDestination(gearedWeaver.equipped, 'mana_helm')] = 10
    gearedWeaver.equipped[equipDestination(gearedWeaver.equipped, 'farmland_belt')] = 11
    gearedWeaver.equipped[equipDestination(gearedWeaver.equipped, 'forest_greaves')] = 12
    gearedWeaver.equipped[equipDestination(gearedWeaver.equipped, 'deadlands_ring')] = 13
    const gStats = deriveStats(gearedWeaver)
    expect(gStats.mpRegen).toBeGreaterThanOrEqual(baseStats.mpRegen + 7) // mana_helm +5, forest_greaves +2
    expect(gStats.hpRegen).toBeGreaterThanOrEqual(baseStats.hpRegen + 2)
    expect(gStats.maxHp).toBeGreaterThanOrEqual(baseStats.maxHp + 12)
    expect(gStats.maxMp).toBeGreaterThanOrEqual(baseStats.maxMp + 30)
    expect(bagCapacity(gearedWeaver)).toBe(bagCapacity(baseWeaver) + 6)
    expect(gStats.mr).toBeCloseTo(0.22)

    // Job restriction: keeper cannot equip mana_helm, weaver cannot equip reflect_shield
    const world = new World(() => .5)
    const kp = strongProgress('keeper', 25, SPAWN)
    kp.gear.push({ id: 20, item: 'mana_helm', level: 0 }, { id: 21, item: 'reflect_shield', level: 0 })
    const kid = world.addPlayer('반사기사', kp)
    const wp = strongProgress('weaver', 25, SPAWN)
    wp.gear.push({ id: 20, item: 'reflect_shield', level: 0 })
    const wid = world.addPlayer('투구법사', wp)
    expect(world.input(kid, { type: 'equip', gearId: 20 })?.type).toBe('notice')
    expect(world.input(wid, { type: 'equip', gearId: 20 })?.type).toBe('notice')

    // Reflect shield reflects damage on melee block!
    const reflectWorld = new World(seeded(42))
    const bearSpawn = MAP_COMBAT.field.spawns.find(s => s.kind === 'stoneBear')!.at
    const stand = neighbors(bearSpawn, t => isMonsterWalkable(t, 'field'))[0]
    const rp = strongProgress('keeper', 25, stand)
    rp.gear.push({ id: 30, item: 'reflect_shield', level: 0 })
    rp.equipped.shield = 30
    const rid = reflectWorld.addPlayer('반사시험', rp)
    reflectWorld.tick(100)
    const bear = reflectWorld.state(rid)!.monsters.find(m => m.kind === 'stoneBear' && samePoint(m, bearSpawn))!
    const startHp = bear.hp
    let sawReflect = false
    for (let t = 200; t <= 25000; t += 100) {
      reflectWorld.clearEvents()
      reflectWorld.tick(t)
      const s = reflectWorld.state(rid)!
      const reflectEv = s.events.find(e => e.kind === 'hit' && e.attacker === rid && e.target === bear.id && e.reflect)
      if (reflectEv && reflectEv.kind === 'hit') {
        expect(reflectEv.damage).toBeGreaterThan(0)
        const updated = s.monsters.find(m => m.id === bear.id)!
        expect(updated.hp).toBeLessThan(startHp)
        sawReflect = true
        break
      }
    }
    expect(sawReflect).toBe(true)
  })

  it('13.6판 저장 이전 시 새 지형에서 못 서는 좌표는 마을 광장으로 옮기고 설 수 있는 좌표·버프는 보존한다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'isorpg-ed14-save-'))
    try {
      const store = new ProgressStore(dir)
      const identity = { owner: 'tester', slot: 0, name: '구판캐릭' }

      // Find an unwalkable tile in the new 96x96 field (e.g. a wall/water/tree tile)
      let blockedTile = { x: 0, y: 0 }
      outer: for (let y = 5; y < 60; y++) {
        for (let x = 5; x < 60; x++) {
          if (!isWalkable({ x, y }, 'field')) { blockedTile = { x, y }; break outer }
        }
      }

      // Simulate legacy 13.6 save JSON (missing new fields like food_hp, revive_cd, etc.)
      const legacy = freshProgress('keeper')
      legacy.level = 14
      legacy.gold = 321
      legacy.tile = blockedTile
      legacy.inventory = { fineTonic: 5, rice_ball: 2, revive_stone: 1 }
      legacy.buffs = { food_hp: 120000 }
      store.write(identity, legacy)

      const loaded = store.read(identity.name, identity.owner)
      expect(loaded.tile).toEqual(SPAWN)
      expect(loaded.level).toBe(14)
      expect(loaded.gold).toBe(321)
      expect(loaded.inventory.rice_ball).toBe(2)
      expect(loaded.inventory.revive_stone).toBe(1)
      expect(loaded.buffs.food_hp).toBe(120000)

      // Walkable legacy tile stays intact
      const safeTile = { x: 41, y: 32 }
      expect(isWalkable(safeTile, 'field')).toBe(true)
      store.write(identity, { ...loaded, tile: safeTile })
      expect(store.read(identity.name, identity.owner).tile).toEqual(safeTile)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
