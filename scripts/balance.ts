import { compareHunts, meleeTrials } from './melee-balance.js'
import { FLOORS } from '../shared/src/floors.js'
import type { Floor } from '../shared/src/floors.js'
import { floorPoint } from '../shared/src/map.js'
import { emptyEquipment, equipDestination } from '../shared/src/gear.js'
// Run the production world at its normal 100 ms tick, without wall-clock waits.
import type { GearId } from '../shared/src/gear.js'
import type { MorphId } from '../shared/src/morph.js'
import { World } from '../server/src/world.js'
import { freshProgress } from '../server/src/progress.js'
import { xpNeeded, TICK_MS } from '../shared/src/content.js'
import { pointBudget, deriveStats } from '../shared/src/stats.js'
import type { Stat, Stats } from '../shared/src/stats.js'
import { SKILLS, SKILL_IDS, isSkill } from '../shared/src/skills.js'
import type { Job, SkillId } from '../shared/src/skills.js'

const builds: Record<Job, Stat[]> = {
  keeper: ['strength', 'vitality', 'strength', 'agility'],
  weaver: ['magic', 'mana', 'magic', 'agility'],
}
type Scenario = 'pace' | 'field' | 'hollow' | 'deep' | 'boss'

function simulate(job: Job, scenario: Scenario, seed: number, form?: MorphId, dungeon?: Floor, allocation?: Stats, kit?: { weapon: GearId; shield?: GearId; unprovisioned?: boolean }) {
  const approach = [[32,33], [34,32], [33,30], [32,35]][Math.floor(seed / 4) % 4]
  const world = new World(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  })
  const floor = dungeon ?? FLOORS[1]
  const boss = scenario === 'boss'
  const data = freshProgress(job)
  const field = scenario === 'field'
  const floorRun = boss || scenario === 'pace'
  data.level = floorRun ? floor.level : field ? 5 : scenario === 'deep' ? 37 : 12
  data.skills = SKILL_IDS.filter(id => SKILLS[id].job === job && SKILLS[id].level <= data.level)
  const priority: SkillId[] = job === 'keeper' ? ['rattle', 'splitCoal', 'kilnRing'] : ['snag', 'spindle']
  data.map = field ? 'field' : scenario === 'hollow' ? 'hollow' : floorRun ? floor.map : 'vault'
  data.tile = field ? { x: 41, y: 35 } : scenario === 'deep' ? { x: 15, y: 8 } : { x: 18, y: 15 }
  if (scenario === 'pace') data.tile = floorPoint(floor, 15, 8)
  if (boss) data.tile = floor.depth < 3 ? floorPoint(floor, 34, 29) : floorPoint(floor, approach[0], approach[1])
  data.gear = field ? [
    { id: 1, item: job === 'keeper' ? 'bronzeSplinter' : 'woodStaff', level: 0 },
    { id: 2, item: job === 'keeper' ? 'pineVest' : 'robe', level: 0 },
  ] : [{ id: 1, item: job === 'keeper' ? 'sootSaber' : 'mageStaff', level: 6 }, { id: 2, item: 'shaleCoat', level: 4 }]
  data.equipped = { ...emptyEquipment(), weapon: 1, armor: 2 }
  data.nextGearId = 3
  const early = field || scenario === 'hollow' || (!!dungeon && floor.depth === 1)
  const armor: GearId[] = field ? ['leatherHelm', 'leatherBoots'] : early ? ['leatherHelm', 'leatherGloves', 'leatherGreaves', 'leatherBoots']
    : [scenario === 'deep' ? 'plateHelm' : 'chainHelm', 'chainGloves', 'chainGreaves', 'chainBoots']
  const accessories: GearId[] = field ? ['strengthRing'] : early ? ['hideBelt', 'copperNecklace', 'copperEarring', 'strengthRing', 'strengthRing']
    : ['vitalBelt', 'manaNecklace', 'guardEarring', 'agilityRing',
      scenario === 'deep' ? (job === 'keeper' ? 'mightRing' : 'magicRing') : 'strengthRing']
  for (const item of [...armor, ...accessories]) {
    const id = data.nextGearId++
    data.equipped[equipDestination(data.equipped, item)] = id
    data.gear.push({ id, item, level: armor.includes(item) && !early ? 2 : 0 })
  }
  if (dungeon && floor.depth === 1) {
    data.gear[0] = { id: 1, item: job === 'keeper' ? 'duskBrand' : 'mageStaff', level: 4 }
    data.gear[1] = { id: 2, item: 'ashMail', level: 2 }
    for (const piece of data.gear.slice(2)) piece.level = 0
  } else if (dungeon && floor.depth >= 3) {
    data.gear[0].item = job === 'keeper' ? 'basaltBrand' : 'crystalStaff'
    data.gear[1].item = 'basaltMantle'
    const accessories: GearId[] = ['recoveryBelt', 'springNecklace', 'sageEarring', 'agilityRing',
      job === 'weaver' ? 'magicRing' : 'mightRing']
    data.gear.slice(6).forEach((piece, index) => { piece.item = accessories[index] })
    const plate: GearId[] = ['plateHelm', 'plateGloves', 'plateGreaves', 'plateBoots']
    for (const [index, piece] of data.gear.slice(2, 6).entries()) {
      piece.item = plate[index]
      piece.level = floor.depth < 6 ? 1 : 3
    }
  }
  if (kit) {
    data.gear[0].item = kit.weapon
    if (kit.shield) {
      const id = data.nextGearId++
      data.gear.push({ id, item: kit.shield, level: 4 })
      data.equipped.shield = id
    }
  }
  data.inventory = { fineTonic: 99 }
  if (dungeon && job === 'weaver' && floor.depth >= 2) data.inventory.royalTonic = floor.depth === 2 ? 6 : floor.depth >= 9 ? 60 : 30
  if (boss && floor.depth >= 3 && job === 'keeper') data.inventory.royalTonic = 45 + 4 * floor.depth
  if (kit?.unprovisioned) delete data.inventory.fineTonic
  if (boss) {
    if (floor.depth >= 9) data.inventory.moonGleam = 1
    data.inventory.pinewind = 1
    data.inventory[job === 'keeper' ? 'flintPulse' : 'manaStone'] = 1
  }
  if (form) data.inventory.morphScroll = 1
  data.autoSettings = { ...data.autoSettings, radius: boss ? 6 : 14, healHp: 85, pickup: 'gold', blink: true,
    mpFloor: 10, priority: priority.filter(id => data.skills.includes(id)), boss }
  const build = builds[job]
  if (boss && floor.depth >= 3 && job === 'weaver') {
    data.allocated = { strength: 0, agility: 0, magic: pointBudget(data.level) - 6, mana: 0, vitality: 6 }
  } else if (allocation) {
    data.allocated = { ...allocation }
  } else {
    for (let i = 0; i < pointBudget(data.level); i++) data.allocated[build[i % build.length]]++
  }
  const stats = deriveStats(data)
  data.hp = stats.maxHp
  data.mp = stats.maxMp
  const id = world.addPlayer(job, data)
  if (form) world.input(id, { type: 'morph', form })
  world.input(id, { type: 'autoToggle' })
  let damage = 0, hits = 0
  let kills = 0, won = false, died = false, firstThree = 0
  let level = data.level, crossedXp = 0
  const firstHit = new Map<string, number>()
  const fights: number[] = []
  const casts = new Set<SkillId>()
  const limit = boss ? 180_000 : 300_000
  let time = 0
  while (time < limit) {
    time += TICK_MS
    world.tick(time)
    const state = world.state(id)!
    for (const event of state.events) {
      if (event.kind === 'hit' && event.attacker === id && !firstHit.has(event.target)) firstHit.set(event.target, time)
      if (event.kind === 'hit' && event.target === id && event.damage > 0) {
        damage += event.damage
        hits++
      }
      if (event.kind === 'death' && event.target.startsWith('m')) {
        kills++
        fights.push((time - firstHit.get(event.target)!) / 1000)
        firstHit.delete(event.target)
        if (kills === 3) firstThree = time / 1000
      }
      if (event.kind === 'respawn' && event.target === id) died = true
      if (event.kind === 'skill' && isSkill(event.skill)) casts.add(event.skill)
    }
    won = boss && state.map === floor.map && !state.monsters.some(m => m.kind === floor.boss)
    world.clearEvents()
    if (died || won || (scenario === 'deep' && kills >= 3)) break
    const nextLevel = state.players.find(p => p.id === id)!.level
    while (level < nextLevel) {
      crossedXp += xpNeeded(level++)
      if (pointBudget(level) > pointBudget(level - 1)) world.input(id, { type: 'allocate', stat: build[(level - 40) % build.length] })
    }
  }
  return { xp: crossedXp + world.progress(id)!.xp, hp: stats.maxHp, attack: stats.attack, damage, hits, kills, seconds: time / 1000, firstThree, fights, won, died, casts: [...casts],
    potions: 99 - (world.progress(id)!.inventory.fineTonic ?? 0) }
}

if (process.argv.includes('--melee')) {
  compareHunts()
  const kits = [{ weapon: 'quarryBlade' }, { weapon: 'sootSaber', shield: 'ironShield' }] as const
  for (const kit of kits) {
    const runs = meleeTrials.map(seed => simulate('keeper', 'boss', seed, undefined, FLOORS[1], undefined, kit))
    const wins = runs.filter(run => run.won)
    const survival = meleeTrials.map(seed => simulate('keeper', 'boss', seed, undefined, FLOORS[1], undefined, { ...kit, unprovisioned: true }))
    if (survival.some(r => !r.died)) throw new Error('물약 없는 생존 시간 측정 미완료')
    const time = runs.reduce((sum, run) => sum + run.seconds, 0)
    console.log(kit, '승리', wins.length, '/', runs.length,
      '승리 평균 초', (wins.reduce((sum, r) => sum + r.seconds, 0) / wins.length).toFixed(1),
      '받은 피해/초', (runs.reduce((sum, r) => sum + r.damage, 0) / time).toFixed(1),
      '물약 없이 생존한 초', (survival.reduce((sum, r) => sum + r.seconds, 0) / survival.length).toFixed(1))
  }
} else if (process.argv.includes('--growth')) {
  const seeds = [17, 37, 71, 97, 131]
  for (const floor of [undefined, ...FLOORS]) {
    const runs = seeds.map(seed => simulate('keeper', floor ? 'pace' : 'field', seed, undefined, floor))
    const minutes = runs.reduce((sum, r) => sum + r.seconds / 60, 0)
    console.log('사냥터', floor?.depth ?? 0, '처치/분', (runs.reduce((sum, r) => sum + r.kills, 0) / minutes).toFixed(1),
      'EXP/분', (runs.reduce((sum, r) => sum + r.xp, 0) / minutes).toFixed(1))
  }
  for (const strength of [10, 6, 2]) {
    const allocation = { strength, vitality: 12 - strength, magic: 0, mana: 0, agility: 0 }
    const runs = seeds.map(seed => simulate('keeper', 'boss', seed, undefined, FLOORS[1], allocation))
    const wins = runs.filter(r => r.won)
    console.log('기사', allocation, 'HP', runs[0].hp, '공격', runs[0].attack, '승리', wins.length,
      '평균(초)', (wins.reduce((sum, r) => sum + r.seconds, 0) / wins.length).toFixed(1))
  }
} else if (process.argv.includes('--floors')) {
  const seeds = [17, 37, 71, 97, 131, 163, 193, 229, 269, 307, 347, 383, 419, 463, 503, 547, 587, 631, 677, 719]
  for (const floor of FLOORS) {
    for (const job of ['keeper', 'weaver'] as const) {
      const runs = seeds.map(seed => simulate(job, 'boss', seed, undefined, floor))
      const wins = runs.filter(r => r.won)
      const seconds = wins.map(w => w.seconds)
      const mean = seconds.reduce((sum, t) => sum + t, 0) / wins.length
      console.log(JSON.stringify({ floor: floor.depth, job, wins: wins.length, trials: seeds.length,
        mean: +mean.toFixed(1), min: Math.min(...seconds), max: Math.max(...seconds),
        deaths: runs.filter(r => r.died).length, timeouts: runs.filter(r => !r.won && !r.died).length }))
      if (wins.length < seeds.length / 2 || mean < 60 || mean > 120) process.exitCode = 1
    }
  }
} else for (const job of ['keeper', 'weaver'] as const) {
  const seeds = [17, 37, 71, 97, 131]
  const hunts = seeds.map(seed => simulate(job, 'hollow', seed))
  const field = seeds.map(seed => simulate(job, 'field', seed))
  const deep = seeds.map(seed => simulate(job, 'deep', seed))
  const pairedSeeds = [...seeds, 163, 193, 229, 269, 307]
  const forms: MorphId[] = job === 'keeper' ? ['skeleton', 'guardian', 'archer'] : ['wolf', 'archer', 'fireMage']
  for (const form of [undefined, ...forms]) {
    const runs = pairedSeeds.map(seed => simulate(job, 'deep', seed, form))
    if (runs.some(run => run.kills !== 3)) throw new Error('변신 사냥 비교 중 처치 목표 미달')
    console.log('morph', job, form ?? 'base', 'average seconds for 3 kills',
      (runs.reduce((total, run) => total + run.seconds, 0) / runs.length).toFixed(2))
  }
  const bosses = pairedSeeds.map(seed => simulate(job, 'boss', seed))
  console.log(job, JSON.stringify({ hunt: hunts.map(r => r.kills), firstThree: hunts.map(r => r.firstThree),
    deepFights: deep.flatMap(r => r.fights), boss: bosses.map(({ won, died, seconds, potions, casts }) => ({ won, died, seconds, potions, casts })) }))
  for (const [scenario, runs] of Object.entries({ field, hollow: hunts, deep, boss: bosses })) {
    const damage = runs.reduce((sum, run) => sum + run.damage, 0)
    const hits = runs.reduce((sum, run) => sum + run.hits, 0)
    console.log(job, scenario, 'landed hit mean', (damage / hits).toFixed(2), 'mean kills',
      (runs.reduce((sum, run) => sum + run.kills, 0) / runs.length).toFixed(1))
  }
  const wins = bosses.filter(r => r.won)
  if (hunts.some(r => r.died) || deep.some(r => r.kills < 3) || wins.length === 0) process.exitCode = 1
  if (job === 'keeper' && (wins.length < 6 || wins.length === bosses.length || wins.some(r => r.seconds < 60 || r.seconds > 120))) process.exitCode = 1
  if (job === 'weaver' && wins.some(r => !r.casts.includes('snag') || !r.casts.includes('hemStep'))) process.exitCode = 1
}
