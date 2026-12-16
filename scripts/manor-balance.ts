import { pathToFileURL } from 'node:url'
import { World } from '../server/src/world.js'
import { isBlessed, isScroll, isWard, rollLoot, TICK_MS, xpNeeded } from '../shared/src/content.js'
import { FLOORS } from '../shared/src/floors.js'
import type { GearId } from '../shared/src/gear.js'
import { distance, floorPoint } from '../shared/src/map.js'
import type { MapId, Point } from '../shared/src/map.js'
import { SKILLS } from '../shared/src/skills.js'
import type { Job } from '../shared/src/skills.js'
import { deriveStats } from '../shared/src/stats.js'
import { hunter, seeded } from './hideout-balance.js'

export function manorHunter(job: Job, level: number, map: MapId, tile: Point) {
  const p = hunter(job,level,map,tile)
  const kit: Partial<Record<keyof typeof p.equipped, GearId>> = {
    weapon:job === 'keeper' ? 'huntSword' : 'crystalStaff', armor:'basaltMantle', helm:'plateHelm',
    gloves:'plateGloves', greaves:'plateGreaves', boots:'plateBoots', shield:job === 'keeper' ? 'towerShield' : 'crystalOrb',
  }
  for (const [slot,item] of Object.entries(kit)) {
    const gear = p.gear.find(g => g.id === p.equipped[slot as keyof typeof kit])!
    gear.item = item
  }
  p.hp = deriveStats(p).maxHp
  p.mp = deriveStats(p).maxMp
  return p
}

export function manorHunt(job: Job, level: number, map: MapId, tile: Point, seed: number, lootSamples = 256) {
  const world = new World(seeded(seed),seeded(seed + 438))
  const p = manorHunter(job,level,map,tile)
  const id = world.addPlayer('사냥꾼',p)
  world.input(id,{ type:'autoToggle' })
  const r = { kills:0, xp:0, gold:0, deaths:0, ordinary:0, blessed:0, gear:0, elapsed:0 }
  const dropRng = seeded(seed + 2417)
  const monsters = world['area'](map).monsters
  for (let t = TICK_MS; t <= 120000; t += TICK_MS) {
    world.tick(t)
    const s = world.state(id)!
    for (const event of s.events) {
      if (event.kind === 'death' && monsters.has(event.target)) {
        r.kills++
        // Replay each observed kill with independent server loot rolls to measure rare items.
        const mob = monsters.get(event.target)!
        for (let sample = 0; sample < lootSamples; sample++) {
          for (const drop of rollLoot(mob.kind,dropRng,map)) {
            if (drop.kind !== 'item') continue
            const item = drop.item
            if (isScroll(item)) {
              if (isBlessed(item)) r.blessed += drop.amount
              else if (!isWard(item)) r.ordinary += drop.amount
            } else if (item.startsWith('manor_')) r.gear += drop.amount
          }
        }
      }
      if (event.kind === 'respawn' && event.target === id) r.deaths++
    }
    const changed = s.players.find(me => me.id === id)!.level !== level
    r.xp = s.self.xp + (changed ? xpNeeded(level) : 0)
    r.gold = s.self.gold - p.gold
    r.elapsed = t
    world.clearEvents()
    if (changed || r.deaths) break
    if (s.self.maxMp - s.self.mp >= 30) world.input(id,{ type:'use',item:'dewInk' })
  }
  r.ordinary /= lootSamples
  r.blessed /= lootSamples
  r.gear /= lootSamples
  return r
}

export function witchFight(job: Job, respond: boolean, seed: number) {
  const world = new World(seeded(seed))
  const p = manorHunter(job,40,'manor',{ x:33, y:8 })
  const id = world.addPlayer('마녀전',p)
  let attacking: string | undefined
  let splits = 0, lastSplit = ''
  const skill = job === 'keeper' ? 'rattle' : 'spindle'
  for (let t = TICK_MS; t <= 240000; t += TICK_MS) {
    world.tick(t)
    const s = world.state(id)!
    world.clearEvents()
    const me = s.players.find(m => m.id === id)!
    const figures = s.monsters.filter(m => m.kind === 'manor_witch')
    if (s.map !== 'manor' || !figures.length) return { won:s.map === 'manor', seconds:t / 1000, splits }
    const split = figures.some(m => m.warning)
    if (split && figures[0].id !== lastSplit) { lastSplit = figures[0].id; splits++ }
    if (me.hp < me.maxHp * .75) world.input(id,{ type:'use',item:'royalTonic' })
    if (s.self.maxMp - s.self.mp >= 30) world.input(id,{ type:'use',item:'dewInk' })
    if (split && !respond) continue
    const target = figures.find(m => !m.shadowless)!
    if (attacking !== target.id) {
      world.input(id,{ type:'attack',id:target.id })
      attacking = target.id
    }
    if (!s.self.cooldowns[skill] && distance(me,target) <= SKILLS[skill].range)
      world.input(id,{ type:'quickUse',slot:0,id:target.id })
  }
  return { won:false, seconds:240, splits }
}

export const hunts: [number,MapId,Point][] = [
  [32,'manor',{x:16,y:32}], [35,'manor',{x:16,y:19}], [39,'manor',{x:14,y:8}],
  ...FLOORS.slice(4,8).map((f,i): [number,MapId,Point] =>
    [[32,35,35,39][i],f.map,floorPoint(f,18,14)]),
]
const seeds = [17,37,71,97,131,163,193,229,269,307]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const job of ['keeper','weaver'] as const) {
    for (const [level,map,tile] of hunts) {
      const runs = seeds.map(seed => manorHunt(job,level,map,tile,seed))
      const sum = (k: keyof typeof runs[number]) => runs.reduce((s,r) => s + r[k],0)
      const minutes = sum('elapsed') / 60000
      console.log(job,level,map,...(['kills','xp','gold'] as const).map(k => (sum(k)/minutes).toFixed(1)),(sum('deaths')/minutes).toFixed(2),sum('deaths'),
        ...(['ordinary','blessed','gear'] as const).map(k => (sum(k)*60/minutes).toFixed(2)))
    }
    for (const respond of [true,false]) {
      const runs = seeds.map(seed => witchFight(job,respond,seed))
      console.log(job,respond ? '대응' : '무시',runs.filter(r => r.won).length,'/10', (runs.reduce((s,r) => s+r.seconds,0)/runs.length).toFixed(1),'초')
    }
  }
}
