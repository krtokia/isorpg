import { ZONES } from '../shared/src/zones.js'
import type { FieldZoneId as ZoneId } from '../shared/src/zones.js'
import { MAP_COMBAT, MONSTERS, TICK_MS, xpNeeded } from '../shared/src/content.js'
import type { Binding, MonsterKind } from '../shared/src/content.js'
import { emptyEquipment, equipDestination } from '../shared/src/gear.js'
import type { GearId } from '../shared/src/gear.js'
import { distance, isWalkable } from '../shared/src/map.js'
import type { MapId, Point } from '../shared/src/map.js'
import { SKILLS, SKILL_IDS } from '../shared/src/skills.js'
import type { Job, SkillId } from '../shared/src/skills.js'
import { deriveStats, pointBudget } from '../shared/src/stats.js'
import type { Stat } from '../shared/src/stats.js'
import { freshProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'

const BUILDS: Record<Job, Stat[]> = {
  keeper: ['strength', 'vitality', 'strength', 'agility'],
  weaver: ['magic', 'mana', 'magic', 'agility'],
}

const ZONE_HUNT_SPOTS: Record<ZoneId, Point> = {
  farmland: { x: 47, y: 36 },
  forest: { x: 33, y: 60 },
  deadlands: { x: 48, y: 16 },
  outpost: { x: 74, y: 58 },
}

function bossApproachSpot(bossKind: MonsterKind): Point {
  const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === bossKind)!.at
  for (const offset of [[-3, 0], [0, -3], [3, 0], [0, 3], [-2, -2], [2, -2]]) {
    const p = { x: spawn.x + offset[0], y: spawn.y + offset[1] }
    if (isWalkable(p, 'field')) return p
  }
  return spawn
}

function lcg(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function equipAll(data: ReturnType<typeof freshProgress>, pieces: { item: GearId; level: number }[]) {
  data.gear = []
  data.equipped = emptyEquipment()
  data.nextGearId = 1
  for (const piece of pieces) {
    const id = data.nextGearId++
    data.gear.push({ id, item: piece.item, level: piece.level })
    data.equipped[equipDestination(data.equipped, piece.item)] = id
  }
}

function buildChar(job: Job, level: number, map: MapId, tile: Point, forBoss = false) {
  const data = freshProgress(job)
  data.level = level
  data.map = map
  data.tile = tile
  data.skills = SKILL_IDS.filter(id => SKILLS[id].job === job && SKILLS[id].level <= level)

  if (level <= 4) {
    equipAll(data, [
      { item: job === 'keeper' ? 'bronzeSplinter' : 'woodStaff', level: 0 },
      { item: job === 'keeper' ? 'pineVest' : 'robe', level: 0 },
    ])
    data.inventory = { emberTonic: 60, fineTonic: 10 }
  } else if (level <= 8) {
    const pieces: { item: GearId; level: number }[] = [
      { item: job === 'keeper' ? 'shortSword' : 'woodStaff', level: 0 },
      { item: job === 'keeper' ? 'pineVest' : 'robe', level: 0 },
      { item: 'leatherHelm', level: 0 },
      { item: 'leatherBoots', level: 0 },
      { item: 'strengthRing', level: 0 },
    ]
    if (job === 'keeper') pieces.push({ item: 'buckler', level: 0 })
    equipAll(data, pieces)
    data.inventory = { fineTonic: 99, dewInk: 30 }
  } else if (level <= 12) {
    const pieces: { item: GearId; level: number }[] = [
      { item: job === 'keeper' ? (forBoss ? 'duskBrand' : 'briarEdge') : 'mageStaff', level: forBoss ? 4 : 2 },
      { item: job === 'keeper' ? 'ashMail' : 'robe', level: forBoss ? 3 : 2 },
      { item: job === 'keeper' ? 'leatherHelm' : 'clothHood', level: 1 },
      { item: job === 'keeper' ? 'leatherGloves' : 'clothGloves', level: 1 },
      { item: 'leatherGreaves', level: 1 },
      { item: 'leatherBoots', level: 1 },
      { item: 'hideBelt', level: 0 },
      { item: job === 'keeper' ? 'lifeNecklace' : 'copperNecklace', level: 0 },
      { item: 'redEarring', level: 0 },
      { item: job === 'keeper' ? 'strengthRing' : 'guardRing', level: 0 },
      { item: 'guardRing', level: 0 },
    ]
    if (job === 'keeper' && !forBoss) pieces.push({ item: 'squareShield', level: 1 })
    equipAll(data, pieces)
    data.inventory = { fineTonic: forBoss ? 18 : 99, dewInk: 40 }
  } else if (level <= 17) {
    const pieces: { item: GearId; level: number }[] = [
      { item: job === 'keeper' ? 'sootSaber' : 'mageStaff', level: forBoss ? 5 : 4 },
      { item: 'ashMail', level: forBoss ? 3 : 3 },
      { item: 'leatherHelm', level: 1 },
      { item: 'leatherGloves', level: 1 },
      { item: 'leatherGreaves', level: 1 },
      { item: 'leatherBoots', level: 1 },
      { item: 'hideBelt', level: 0 },
      { item: 'lifeNecklace', level: 0 },
      { item: 'redEarring', level: 0 },
      { item: 'guardRing', level: 0 },
      { item: job === 'keeper' ? 'strengthRing' : 'guardRing', level: 0 },
    ]
    if (job === 'keeper') pieces.push({ item: 'squareShield', level: 1 })
    equipAll(data, pieces)
    data.inventory = { fineTonic: forBoss ? 20 : 99, dewInk: 60 }
  } else if (level <= 22) {
    const pieces: { item: GearId; level: number }[] = [
      { item: job === 'keeper' ? 'sootSaber' : 'mageStaff', level: 6 },
      { item: 'shaleCoat', level: 4 },
      { item: 'chainHelm', level: 2 },
      { item: 'chainGloves', level: 2 },
      { item: 'chainGreaves', level: 2 },
      { item: 'chainBoots', level: 2 },
      { item: 'vitalBelt', level: 0 },
      { item: job === 'keeper' ? 'lifeNecklace' : 'manaNecklace', level: 0 },
      { item: 'redEarring', level: 0 },
      { item: 'guardRing', level: 0 },
      { item: job === 'keeper' ? 'agilityRing' : 'guardRing', level: 0 },
    ]
    if (job === 'keeper') pieces.push({ item: 'ironShield', level: 3 })
    equipAll(data, pieces)
    data.inventory = { fineTonic: forBoss ? 20 : 99, royalTonic: forBoss ? 24 : 0, dewInk: 80 }
  } else {
    const pieces: { item: GearId; level: number }[] = [
      { item: job === 'keeper' ? (map === 'vault' ? 'quarryBlade' : 'sootSaber') : 'crystalStaff', level: 6 },
      { item: 'shaleCoat', level: 4 },
      { item: 'chainHelm', level: 4 },
      { item: 'chainGloves', level: 4 },
      { item: 'chainGreaves', level: 4 },
      { item: 'chainBoots', level: 4 },
      { item: 'vitalBelt', level: 0 },
      { item: job === 'keeper' ? 'lifeNecklace' : 'manaNecklace', level: 0 },
      { item: 'redEarring', level: 0 },
      { item: 'guardRing', level: 0 },
      { item: job === 'keeper' ? 'agilityRing' : 'magicRing', level: 0 },
    ]
    if (job === 'keeper' && map !== 'vault') pieces.push({ item: 'ironShield', level: 4 })
    equipAll(data, pieces)
    data.inventory = { fineTonic: forBoss ? 20 : 99, royalTonic: forBoss ? 35 : 15, dewInk: 99 }
  }

  if (forBoss) {
    data.inventory.pinewind = 2
    if (job === 'keeper') data.inventory.flintPulse = 2
    else data.inventory.manaStone = 2
  }

  const build = BUILDS[job]
  for (let i = 0; i < pointBudget(level); i++) data.allocated[build[i % build.length]]++
  const stats = deriveStats(data)
  data.hp = stats.maxHp
  data.mp = stats.maxMp
  return data
}

function simulateHunt(job: Job, map: MapId, tile: Point, level: number, seed: number, radius = 10) {
  const world = new World(lcg(seed))
  const data = buildChar(job, level, map, tile, false)
  const priority: SkillId[] = job === 'keeper' ? ['rattle', 'splitCoal', 'kilnRing'] : ['snag', 'spindle']
  data.autoSettings = {
    ...data.autoSettings,
    radius,
    healHp: 75,
    pickup: 'gold',
    blink: true,
    mpFloor: 10,
    priority: priority.filter(id => data.skills.includes(id)),
    boss: false,
    haste: false,
  }
  const startPotions = (data.inventory.emberTonic ?? 0) + (data.inventory.fineTonic ?? 0) + (data.inventory.royalTonic ?? 0)
  const id = world.addPlayer(job, data)
  world.input(id, { type: 'autoToggle' })
  let kills = 0, deaths = 0, crossedXp = 0, curLevel = level
  const limit = 300_000
  let time = 0
  while (time < limit) {
    time += TICK_MS
    world.tick(time)
    const state = world.state(id)!
    for (const ev of state.events) {
      if (ev.kind === 'death' && ev.target.startsWith('m')) kills++
      if (ev.kind === 'respawn' && ev.target === id) deaths++
    }
    world.clearEvents()
    if (deaths > 0) break
    const nextLevel = state.players.find(p => p.id === id)!.level
    while (curLevel < nextLevel) {
      crossedXp += xpNeeded(curLevel++)
      if (pointBudget(curLevel) > pointBudget(curLevel - 1)) {
        world.input(id, { type: 'allocate', stat: BUILDS[job][(curLevel - 40) % BUILDS[job].length] })
      }
    }
  }
  const inv = world.progress(id)!.inventory
  const endPotions = (inv.emberTonic ?? 0) + (inv.fineTonic ?? 0) + (inv.royalTonic ?? 0)
  const xp = crossedXp + world.progress(id)!.xp
  return { xp, kills, deaths, seconds: time / 1000, potions: startPotions - endPotions }
}

function findSafeTile(from: Point, danger: (p: Point) => boolean, preferNear: Point, desiredDist: number, radius = 3): Point | null {
  let best: Point | null = null
  let bestScore = Infinity
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dy === 0) continue
      const candidate = { x: from.x + dx, y: from.y + dy }
      if (!isWalkable(candidate, 'field') || danger(candidate)) continue
      const moveDist = distance(from, candidate)
      const bossDist = distance(candidate, preferNear)
      const score = moveDist * 10 + Math.abs(bossDist - desiredDist) * 2
      if (score < bestScore) {
        bestScore = score
        best = candidate
      }
    }
  }
  return best
}

function simulateFieldBoss(zoneId: ZoneId, job: Job, dodge: boolean, seed: number) {
  const zone = ZONES.find(z => z.id === zoneId)!
  const bossKind = zone.boss as MonsterKind
  const world = new World(lcg(seed))
  const data = buildChar(job, zone.maxLevel, 'field', bossApproachSpot(bossKind), true)

  // Bind all known skills into quickbar slots (up to 6 slots)
  const slotOf = new Map<Binding, number>()
  const wantedSkills: SkillId[] = job === 'keeper'
    ? ['splitCoal', 'kilnRing', 'rattle', 'kilnHide', 'bankCoals', 'fault']
    : ['spindle', 'snag', 'haste', 'ashLens', 'mend', 'scatter']
  data.quickbar = [null, null, null, null, null, null]
  let slotIdx = 0
  for (const s of wantedSkills) {
    if (data.skills.includes(s) && slotIdx < 6) {
      data.quickbar[slotIdx] = s
      slotOf.set(s, slotIdx)
      slotIdx++
    }
  }

  const startPotions = (data.inventory.fineTonic ?? 0) + (data.inventory.royalTonic ?? 0)
  const id = world.addPlayer(job, data)

  let won = false, died = false, damageTaken = 0, stuns = 0, telegraphHits = 0, rootKills = 0, revivesSeen = 0
  let healedEstimate = 0
  let lastBossHp: number = MONSTERS[bossKind].hp
  let lastRootId: string | null = null
  let currentTargetId: string | null = null
  let dodgeTarget: Point | null = null
  const limit = 180_000
  let time = 0

  const cast = (skill: SkillId, targetId?: string) => {
    const slot = slotOf.get(skill)
    if (slot === undefined) return false
    world.input(id, { type: 'quickUse', slot, id: targetId })
    return true
  }

  while (time < limit) {
    time += TICK_MS
    world.tick(time)
    const state = world.state(id)!
    const me = state.players.find(p => p.id === id)!
    const self = state.self
    const boss = state.monsters.find(m => m.kind === bossKind)
    const root = state.monsters.find(m => m.kind === 'treant_root')
    if (root) lastRootId = root.id

    const bossCastEv = state.events.find(e => e.kind === 'bossCast' && (!boss || e.target === boss.id))
    const bossCastPattern = bossCastEv?.kind === 'bossCast' ? bossCastEv.pattern : undefined
    for (const ev of state.events) {
      if (ev.kind === 'hit' && ev.target === id && ev.damage > 0) {
        damageTaken += ev.damage
        if (ev.stun) stuns++
        if (boss && ev.attacker === boss.id && bossCastPattern && (bossCastPattern === 'plow_slam' || bossCastPattern === 'necro_aoe' || bossCastPattern === 'shield_bash')) {
          telegraphHits++
        }
      }
      if (ev.kind === 'death' && lastRootId && ev.target === lastRootId) rootKills++
      if (ev.kind === 'respawn' && ev.target === id) died = true
      if (ev.kind === 'bossCast' && ev.pattern === 'necro_ritual') revivesSeen++
    }
    if (boss) {
      if (boss.hp > lastBossHp) healedEstimate += boss.hp - lastBossHp
      lastBossHp = boss.hp
    }
    world.clearEvents()

    if (died) break
    if (!boss) { won = true; break }

    if ((self.stunnedMs ?? 0) > 0) continue

    // Haste buffs
    if (!self.buffs.wind && (self.inventory.pinewind ?? 0) > 0 && !self.cooldowns.pinewind) {
      world.input(id, { type: 'use', item: 'pinewind' })
    }
    if (!self.buffs.spark) {
      if (job === 'keeper' && (self.inventory.flintPulse ?? 0) > 0 && !self.cooldowns.flintPulse) {
        world.input(id, { type: 'use', item: 'flintPulse' })
      }
      if (job === 'weaver' && slotOf.has('haste') && (self.inventory.manaStone ?? 0) > 0 && self.mp >= SKILLS.haste.mp && !self.cooldowns.haste) {
        cast('haste')
      }
    }

    // Potions (avoid overhealing away finite supplies)
    const hpRatio = me.hp / me.maxHp
    const missingHp = me.maxHp - me.hp
    const useRoyal = (self.inventory.royalTonic ?? 0) > 0 && !self.cooldowns.royalTonic && (missingHp >= 95 || hpRatio < 0.65)
    const useFine = (self.inventory.fineTonic ?? 0) > 0 && !self.cooldowns.fineTonic && (missingHp >= 50 || hpRatio < 0.65)
    if (useRoyal) world.input(id, { type: 'use', item: 'royalTonic' })
    else if (useFine) world.input(id, { type: 'use', item: 'fineTonic' })
    if (self.mp / self.maxMp < 0.35 && (self.inventory.dewInk ?? 0) > 0 && !self.cooldowns.dewInk) {
      world.input(id, { type: 'use', item: 'dewInk' })
    }

    const myTile = { x: Math.round(me.x), y: Math.round(me.y) }
    const bossTile = { x: Math.round(boss.x), y: Math.round(boss.y) }
    const desiredDist = job === 'weaver' ? 3 : 1

    // Telegraph dodging (click-move only!)
    let inDanger = false
    if (dodge && boss.warning) {
      if (boss.warning.tiles && boss.warning.tiles.length > 0) {
        const dangerSet = new Set(boss.warning.tiles.map(t => `${t.x},${t.y}`))
        if (dangerSet.has(`${myTile.x},${myTile.y}`)) {
          inDanger = true
          if (!dodgeTarget || dangerSet.has(`${dodgeTarget.x},${dodgeTarget.y}`)) {
            const safe = findSafeTile(myTile, p => dangerSet.has(`${p.x},${p.y}`), bossTile, desiredDist, 2)
            if (safe) {
              dodgeTarget = safe
              currentTargetId = null
              world.input(id, { type: 'move', ...safe })
            }
          }
        }
      } else if (boss.warning.pattern === 'necro_aoe') {
        const at = boss.warning.at
        const radius = boss.warning.radius
        if (distance(me, at) <= radius + 0.35) {
          inDanger = true
          if (!dodgeTarget || distance(dodgeTarget, at) <= radius + 0.3) {
            const safe = findSafeTile(myTile, p => distance(p, at) <= radius + 0.3, bossTile, desiredDist, 4)
            if (safe) {
              dodgeTarget = safe
              currentTargetId = null
              world.input(id, { type: 'move', ...safe })
            }
          }
        }
      }
    }
    if (inDanger) continue
    if (dodgeTarget && myTile.x === dodgeTarget.x && myTile.y === dodgeTarget.y) dodgeTarget = null
    if (dodgeTarget) continue

    // Target selection: dodge-bot destroys treant_root immediately!
    const target = dodge && root ? root : boss
    const dist = distance(me, target)

    // Weaver naturally keeps 3-tile spacing from slow melee Treant using click-move when slowed
    if (dodge && job === 'weaver' && boss.kind === 'treant' && !root && distance(me, boss) <= 2 && boss.slowed) {
      const kite = findSafeTile(myTile, p => distance(p, bossTile) <= 2, bossTile, 4, 4)
      if (kite) {
        dodgeTarget = kite
        currentTargetId = null
        world.input(id, { type: 'move', ...kite })
        continue
      }
    }

    // Defensive/heal skills
    if (job === 'keeper' && slotOf.has('kilnHide') && !self.wards.kilnHide && !self.cooldowns.kilnHide && self.mp >= SKILLS.kilnHide.mp) {
      cast('kilnHide')
    }
    if (job === 'keeper' && slotOf.has('bankCoals') && hpRatio < 0.65 && !self.cooldowns.bankCoals && self.mp >= SKILLS.bankCoals.mp) {
      cast('bankCoals')
    }
    if (job === 'weaver' && slotOf.has('ashLens') && !self.wards.ashLens && !self.cooldowns.ashLens && self.mp >= SKILLS.ashLens.mp) {
      cast('ashLens')
    }
    if (job === 'weaver' && slotOf.has('mend') && hpRatio < 0.72 && !self.cooldowns.mend && self.mp >= SKILLS.mend.mp) {
      cast('mend')
    }

    // Issue attack command only when target changes (so walking path isn't reset every tick!)
    if (currentTargetId !== target.id) {
      currentTargetId = target.id
      world.input(id, { type: 'attack', id: target.id })
    }

    // Offensive skills
    const castRange = job === 'keeper' ? 1.5 : 5
    if (dist <= castRange) {
      const skills: SkillId[] = job === 'keeper' ? ['fault', 'splitCoal', 'kilnRing'] : ['scatter', 'spindle', 'snag']
      for (const skill of skills) {
        if (slotOf.has(skill) && !self.cooldowns[skill] && self.mp >= SKILLS[skill].mp) {
          cast(skill, target.id)
          break
        }
      }
    }
  }

  const inv = world.progress(id)!.inventory
  const endPotions = (inv.fineTonic ?? 0) + (inv.royalTonic ?? 0)
  return {
    won, died, seconds: time / 1000,
    potions: startPotions - endPotions,
    damageTaken, stuns, telegraphHits, rootKills, healedEstimate, revivesSeen,
  }
}

const huntSeeds = [17, 37, 71, 97, 131]
const bossSeeds = [17, 37, 71, 97, 131, 163, 193, 229, 269, 307]
const onlyBoss = process.argv.includes('--boss')
const onlyHunt = process.argv.includes('--hunt')

if (!onlyBoss) {
  console.log('=== 1. 구역별 일반 사냥 (권장 중간 Lv vs 중간-5 Lv, 5시드 × 5분) ===')
  for (const zone of ZONES) {
    const mid = Math.floor((zone.minLevel + zone.maxLevel) / 2)
    const low = Math.max(1, mid - 5)
    for (const [label, lv] of [['권장중간', mid], ['권장-5  ', low]] as const) {
      for (const job of ['keeper', 'weaver'] as const) {
        const runs = huntSeeds.map(s => simulateHunt(job, 'field', ZONE_HUNT_SPOTS[zone.id], lv, s, zone.id === 'farmland' ? 8 : 10))
        const hrs = runs.reduce((a, r) => a + r.seconds / 3600, 0)
        const mins = hrs * 60
        const xpHr = Math.round(runs.reduce((a, r) => a + r.xp, 0) / hrs)
        const killsMin = (runs.reduce((a, r) => a + r.kills, 0) / mins).toFixed(1)
        const deaths = runs.reduce((a, r) => a + r.deaths, 0)
        const potMin = (runs.reduce((a, r) => a + r.potions, 0) / mins).toFixed(1)
        console.log(
          `${zone.name.padEnd(10)} ${label} Lv.${String(lv).padStart(2)} ${job.padEnd(6)} | EXP/시 ${String(xpHr).padStart(6)} | 처치/분 ${killsMin.padStart(4)} | 사망 ${deaths}/5 | 물약/분 ${potMin}`,
        )
      }
    }
  }

  console.log('\n=== 2. 동굴 겹침 구간 대조 (바위 동굴 1층 Lv.10 / 2층 Lv.20·25) ===')
  for (const [label, map, lv] of [
    ['동굴 1층', 'hollow', 10],
    ['동굴 2층', 'vault', 20],
    ['동굴 2층', 'vault', 25],
  ] as const) {
    for (const job of ['keeper', 'weaver'] as const) {
      const runs = huntSeeds.map(s => simulateHunt(job, map, { x: 18, y: 15 }, lv, s))
      const hrs = runs.reduce((a, r) => a + r.seconds / 3600, 0)
      const mins = hrs * 60
      const xpHr = Math.round(runs.reduce((a, r) => a + r.xp, 0) / hrs)
      const killsMin = (runs.reduce((a, r) => a + r.kills, 0) / mins).toFixed(1)
      const deaths = runs.reduce((a, r) => a + r.deaths, 0)
      const potMin = (runs.reduce((a, r) => a + r.potions, 0) / mins).toFixed(1)
      console.log(
        `${label.padEnd(10)} Lv.${String(lv).padStart(2)} ${job.padEnd(6)} | EXP/시 ${String(xpHr).padStart(6)} | 처치/분 ${killsMin.padStart(4)} | 사망 ${deaths}/5 | 물약/분 ${potMin}`,
      )
    }
  }
}

if (!onlyHunt) {
  console.log('\n=== 3. 구역 보스 4종 (권장 상한 Lv, 대응 봇 vs 무시 봇, 10시드) ===')
  for (const zone of ZONES) {
    const bossName = MONSTERS[zone.boss].name
    for (const job of ['keeper', 'weaver'] as const) {
      for (const dodge of [true, false]) {
        const runs = bossSeeds.map(s => simulateFieldBoss(zone.id, job, dodge, s))
        const wins = runs.filter(r => r.won)
        const deaths = runs.filter(r => r.died).length
        const avgSec = wins.length ? (wins.reduce((a, r) => a + r.seconds, 0) / wins.length).toFixed(1) : '-'
        const avgPot = (runs.reduce((a, r) => a + r.potions, 0) / runs.length).toFixed(1)
        const avgDmg = Math.round(runs.reduce((a, r) => a + r.damageTaken, 0) / runs.length)
        const extra = zone.boss === 'treant'
          ? `치유량 ${Math.round(runs.reduce((a, r) => a + r.healedEstimate, 0) / runs.length)} / 뿌리파괴 ${runs.reduce((a, r) => a + r.rootKills, 0)}/10`
          : zone.boss === 'cinderKnight'
            ? `기절 ${(runs.reduce((a, r) => a + r.stuns, 0) / runs.length).toFixed(1)}회`
            : zone.boss === 'necromancer'
              ? `특수피격 ${(runs.reduce((a, r) => a + r.telegraphHits, 0) / runs.length).toFixed(1)}회 / 부활 ${(runs.reduce((a, r) => a + r.revivesSeen, 0) / runs.length).toFixed(1)}회`
              : `특수피격 ${(runs.reduce((a, r) => a + r.telegraphHits, 0) / runs.length).toFixed(1)}회`
        console.log(
          `${bossName.padEnd(6)} Lv.${zone.maxLevel} ${job.padEnd(6)} ${dodge ? '대응' : '무시'} | 승 ${String(wins.length).padStart(2)}/10 사망 ${deaths} | 평균 ${String(avgSec).padStart(5)}초 | 피해 ${String(avgDmg).padStart(4)} | 물약 ${avgPot.padStart(4)} | ${extra}`,
        )
      }
    }
  }
}
