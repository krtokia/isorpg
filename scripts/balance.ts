// Accelerate the normal 100 ms world tick. Both jobs share the same spawns, gear and seed.
import { World } from '../server/src/world.js'
import { freshProgress } from '../server/src/progress.js'
import { maxHp, maxMp, TICK_MS } from '../shared/src/content.js'
import { SKILLS, SKILL_IDS } from '../shared/src/skills.js'
import type { Job, SkillId } from '../shared/src/skills.js'

function simulate(job: Job, boss: boolean, seed: number, killLimit = Infinity) {
  const world = new World(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  })
  const level = boss ? 20 : 12
  const skills = SKILL_IDS.filter(id => SKILLS[id].job === job && SKILLS[id].level <= level)
  const priority: SkillId[] = job === 'keeper' ? ['rattle', 'splitCoal', 'kilnRing'] : ['snag', 'spindle']
  const data = freshProgress(job)
  const id = world.addPlayer(job, { ...data, level, mp: maxMp(level, job), hp: maxHp(level, job), skills,
    tile: boss ? { x: 34, y: 29 } : { x: 18, y: 15 }, map: boss ? 'vault' : 'hollow',
    inventory: boss ? { emberTonic: 99, pinewind: 1, flintPulse: 1 } : { emberTonic: 99 },
    gear: [{ id: 1, item: 'sootSaber', level: 6 }, { id: 2, item: 'shaleCoat', level: 4 }],
    equipped: { weapon: 1, armor: 2 }, nextGearId: 3,
    autoSettings: { ...data.autoSettings, radius: boss ? 6 : 14, healHp: 85, pickup: 'gold', blink: true,
      mpFloor: 10, priority: priority.filter(id => skills.includes(id)), boss },
  })
  world.input(id, { type: 'autoToggle' })
  let kills = 0, time = 0, won = false, died = false
  const casts = new Set<SkillId>()
  for (time = TICK_MS; time <= (boss ? 60_000 : 300_000); time += TICK_MS) {
    world.tick(time)
    const state = world.state(id)!
    if (state.events.some(e => e.kind === 'respawn' && e.target === id)) died = true
    const keeper = state.monsters.find(monster => monster.kind === 'vaultKnight')
    for (const event of state.events) {
      if (event.kind === 'death' && event.target.startsWith('m')) kills++
      if (event.kind === 'death' && event.target === id) died = true
      if (event.kind === 'skill' && event.skill !== 'bolt') casts.add(event.skill)
    }
    world.clearEvents()
    if (boss && !keeper && state.map === 'vault') won = true
    if (died || won || kills >= killLimit) break
  }
  return { kills, time: Math.min(time, boss ? 60_000 : 300_000) / 1000, won, died, casts: [...casts], potions: 99 - (world.progress(id)!.inventory.emberTonic ?? 0) }
}

for (const job of ['keeper', 'weaver'] as const) {
  const seeds = [17, 37, 71, 97, 131]
  const hunts = seeds.map(seed => simulate(job, false, seed))
  const firstThree = seeds.map(seed => simulate(job, false, seed, 3))
  const bosses = seeds.map(seed => simulate(job, true, seed))
  console.log(job, JSON.stringify({ secondsForThreeAtLevel12: firstThree.map(run => run.time), killsPerFiveMinutes: hunts.map(run => run.kills), boss: bosses }))
  if (hunts.some(run => run.died) || bosses.some(run => !run.won)) process.exitCode = 1
}
