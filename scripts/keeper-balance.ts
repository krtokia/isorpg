// For a paired baseline copy this script into the 8cbca7a tree and pass --before.
import { World } from '../server/src/world.js'
import { freshProgress } from '../server/src/progress.js'
import { SPEED_BUFFS, TICK_MS } from '../shared/src/content.js'
import { equipDestination } from '../shared/src/gear.js'
import type { GearId } from '../shared/src/gear.js'
import { SKILLS, SKILL_IDS } from '../shared/src/skills.js'
import type { SkillId } from '../shared/src/skills.js'
import { deriveStats } from '../shared/src/stats.js'

const before = process.argv.includes('--before')
if (before && Object.hasOwn(SKILLS, 'blood_rush')) throw new Error('--before는 기준 커밋 8cbca7a에서 실행하세요.')
const seeds = [17, 37, 71, 97, 131, 163, 193, 229, 269, 307]
const kit: GearId[] = ['shortSword', 'pineVest', 'squareShield', 'leatherHelm', 'leatherGloves', 'leatherGreaves',
  'leatherBoots', 'strengthRing', 'strengthRing', 'redEarring', 'lifeNecklace', 'hideBelt']
function run(level: number, seed: number, boss: boolean, rush: boolean) {
  const world = new World(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  })
  const p = freshProgress('keeper')
  p.level = level
  p.map = level === 10 ? 'hollow' : 'vault'
  p.tile = boss ? { x: 34, y: 33 } : { x: 18, y: 15 }
  p.allocated = { strength: 6, vitality: 4, agility: 2, magic: 0, mana: 0 }
  for (const item of kit) {
    const id = p.nextGearId++
    p.gear.push({ id, item, level: item === 'shortSword' ? 6 : kit.indexOf(item) < 7 ? 4 : 0 })
    p.equipped[equipDestination(p.equipped, item)] = id
  }
  p.skills = SKILL_IDS.filter(id => SKILLS[id].job === 'keeper' && SKILLS[id].level <= level && (rush || id !== 'blood_rush'))
  for (const id of p.skills) {
    const effect = SKILLS[id].effect
    if (effect.kind === 'ward' || effect.kind === 'regen') p.wards[id] = effect.duration
  }
  const priority: SkillId[] = before ? ['fault', 'kilnRing', 'rattle', 'splitCoal'] : ['rattle']
  p.autoSettings = { ...p.autoSettings, priority: priority.filter(id => p.skills.includes(id)).slice(0, 3),
    radius: boss ? 3 : 12, boss, pickup: 'gold', healHp: 75, mpFloor: 0,
    keeperBuffs: rush ? ['ember_will', 'kilnHide', 'ash_breath', 'blood_rush'] : ['ember_will', 'kilnHide', 'ash_breath'] }
  p.buffs = { spark: SPEED_BUFFS.spark.duration, wind: SPEED_BUFFS.wind.duration }
  p.inventory = { royalTonic: boss ? 40 : 99, dewInk: 99, flintPulse: 10 }
  const initial = deriveStats(p)
  p.hp = initial.maxHp
  p.mp = initial.maxMp
  const id = world.addPlayer('시험기사', p)
  world.input(id, { type: 'autoToggle' })
  let kills = 0, incoming = 0, taken = 0, healed = 0, won = false, died = false, elapsed = 0
  const limit = boss ? 180000 : 60000
  for (let t = TICK_MS; t <= limit; t += TICK_MS) {
    world.tick(t)
    elapsed = t
    const state = world.state(id)!
    for (const ev of state.events) {
      if (ev.kind === 'hit' && ev.target === id) incoming += ev.damage
      if (ev.kind === 'rushHp' && ev.target === id) {
        if (ev.amount > 0) healed += ev.amount
        else taken -= ev.amount
      }
      if (ev.kind === 'death' && ev.target.startsWith('m')) kills++
    }
    died = state.events.some(e => e.kind === 'respawn' && e.target === id) || state.map !== p.map
    won = boss && !died && !state.monsters.some(m => m.kind === 'vaultKnight')
    world.clearEvents()
    if (died || won || state.players.find(player => player.id === id)!.level !== level) break
    if (state.self.maxMp - state.self.mp >= 30) world.input(id, { type: 'use', item: 'dewInk' })
  }
  const left = world.progress(id)!.inventory
  return { elapsed, kills, incoming, taken, healed, hpPots: p.inventory.royalTonic! - (left.royalTonic ?? 0),
    mpPots: p.inventory.dewInk! - (left.dewInk ?? 0), won, died }
}

function report(level: number, boss: boolean, rush: boolean) {
  const runs = seeds.map(s => run(level, s, boss, rush))
  const sum = (key: 'elapsed' | 'kills' | 'incoming' | 'hpPots' | 'mpPots' | 'healed' | 'taken') => runs.reduce((s, r) => s + r[key], 0)
  const minutes = sum('elapsed') / 60000
  const rate = (key: Parameters<typeof sum>[0]) => +(sum(key) / minutes).toFixed(1)
  const wins = runs.filter(r => r.won)
  console.log({ level, boss, rush, minutes: +minutes.toFixed(2), kills: rate('kills'), incoming: rate('incoming'),
    hpPots: rate('hpPots'), mpPots: rate('mpPots'), healed: rate('healed'), drained: rate('taken'),
    netHp: +((sum('healed') - sum('taken')) / minutes).toFixed(1), wins: wins.length, deaths: runs.filter(r => r.died).length,
    seconds: +(sum('elapsed') / runs.length / 1000).toFixed(1),
    winSeconds: wins.length ? +(wins.reduce((s, r) => s + r.elapsed, 0) / wins.length / 1000).toFixed(1) : null })
}
for (const level of before ? [10, 25, 40] : [10, 25, 30, 40]) {
  report(level, false, false)
  if (!before && level >= SKILLS.blood_rush.level) {
    report(level, false, true)
    report(level, true, false)
    report(level, true, true)
  }
}
