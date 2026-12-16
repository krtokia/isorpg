import { pathToFileURL } from 'node:url'
import { World } from '../server/src/world.js'
import { freshProgress } from '../server/src/progress.js'
import { wearsGoldEarring } from '../server/src/bag.js'
import { MONSTERS, rollLoot, TICK_MS, xpNeeded } from '../shared/src/content.js'
import { equipDestination, gearSpec } from '../shared/src/gear.js'
import type { GearId } from '../shared/src/gear.js'
import { distance, inChiefRoom, isWalkable } from '../shared/src/map.js'
import type { MapId, Point } from '../shared/src/map.js'
import { SKILLS, SKILL_IDS } from '../shared/src/skills.js'
import type { Job } from '../shared/src/skills.js'
import { deriveStats } from '../shared/src/stats.js'

const seeds = [17,37,71,97,131,163,193,229,269,307]
const jobs: Job[] = ['keeper','weaver']
export function seeded(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
}

export function hunter(job: Job, level: number, map: MapId, tile: Point) {
  if (!isWalkable(tile, map)) throw Error('봇 시작 칸이 막혀 있습니다.')
  const p = freshProgress(job)
  Object.assign(p, { level, map, tile })
  const keeper = job === 'keeper'
  p.allocated = { strength: keeper ? 6 : 0, vitality: 4, agility: keeper ? 2 : 0, magic: keeper ? 0 : 6, mana: keeper ? 0 : 2 }
  const kit: GearId[] = [keeper ? 'shortSword' : 'woodStaff', keeper ? 'pineVest' : 'robe',
    keeper ? 'leatherHelm' : 'clothHood', keeper ? 'leatherGloves' : 'clothGloves',
    'leatherGreaves','leatherBoots','squareShield','hideBelt','redEarring','lifeNecklace',keeper ? 'strengthRing' : 'guardRing']
  for (const item of kit) {
    const id = p.nextGearId++
    const slot = equipDestination(p.equipped, item)
    p.gear.push({ item, id, level: slot === 'weapon' ? 6 : ['helm','armor','gloves','greaves','boots','shield'].includes(gearSpec(item).slot) ? 4 : 0 })
    p.equipped[slot] = id
  }
  p.skills = SKILL_IDS.filter(id => SKILLS[id].job === job && SKILLS[id].level <= level && SKILLS[id].price !== null && !('availability' in SKILLS[id]))
  for (const id of p.skills) {
    const e = SKILLS[id].effect
    if (e.kind === 'ward' || e.kind === 'regen') p.wards[id] = e.duration
  }
  p.quickbar[0] = keeper ? 'rattle' : 'spindle'
  p.autoSettings = { ...p.autoSettings, radius: 6, pickupRadius: 6, priority: [p.quickbar[0]], pickup: 'gold', mpFloor: 0, healHp: 75 }
  p.inventory = { royalTonic: 15, dewInk: 60, pinewind: 2, ...(keeper ? { flintPulse: 2 } : { manaStone: 2 }) }
  const stats = deriveStats(p)
  p.hp = stats.maxHp
  p.mp = stats.maxMp
  return p
}

export function hunt(job: Job, level: number, map: MapId, tile: Point, seed: number) {
  const world = new World(seeded(seed))
  const p = hunter(job, level, map, tile)
  const id = world.addPlayer('사냥꾼', p)
  world.input(id, { type: 'autoToggle' })
  let kills = 0, deaths = 0, xp = 0, elapsed = 0
  for (let t = TICK_MS; t <= 120000; t += TICK_MS) {
    world.tick(t)
    const s = world.state(id)!
    elapsed = t
    kills += s.events.filter(e => e.kind === 'death' && e.target.startsWith('m')).length
    deaths += s.events.filter(e => e.kind === 'respawn' && e.target === id).length
    const me = s.players.find(other => other.id === id)!
    xp = s.self.xp + (me.level > level ? xpNeeded(level) : 0)
    world.clearEvents()
    if (deaths || me.level !== level) break
    if (s.self.maxMp - s.self.mp >= 30) world.input(id, { type: 'use', item: 'dewInk' })
  }
  const end = world.progress(id)!
  return { kills, gold: end.gold - p.gold, xp, deaths, elapsed }
}

export function chiefFight(job: Job, dodge: boolean, seed: number) {
  const world = new World(seeded(seed))
  const p = hunter(job, 25, 'hideout', { x: 32, y: 7 })
  const id = world.addPlayer('두목전', p)
  let attacking = false, moving = false, warnings = 0
  for (let t = TICK_MS; t <= 180000; t += TICK_MS) {
    world.tick(t)
    const s = world.state(id)!
    world.clearEvents()
    const boss = s.monsters.find(m => m.kind === 'bandit_chief')
    const won = s.map === p.map && !boss
    if (won || !boss || s.map !== p.map)
      return { won, seconds: t / 1000, warnings, gold: s.self.gold - p.gold }
    const me = s.players.find(other => other.id === id)!
    if (me.hp < me.maxHp * .75) world.input(id, { type: 'use', item: 'royalTonic' })
    if (s.self.maxMp - s.self.mp >= 30) world.input(id, { type: 'use', item: 'dewInk' })
    if (dodge && boss.warning) {
      if (!moving) {
        const { at, radius } = boss.warning
        const tile = { x: Math.round(me.x), y: Math.round(me.y) }
        const safe = Array.from({ length: 49 }, (_, i) => ({ x: tile.x + i % 7 - 3, y: tile.y + Math.floor(i / 7) - 3 }))
          .filter(pt => isWalkable(pt,'hideout') && inChiefRoom(pt) && Math.hypot(pt.x - at.x, pt.y - at.y) > radius)
          .sort((a,b) => distance(a,tile) - distance(b,tile) || distance(a,boss) - distance(b,boss))[0]
        if (safe) {
          world.input(id, { type: 'move', ...safe })
          moving = true
          warnings++
          attacking = false
        }
      }
      continue
    }
    moving = false
    if (!attacking) { world.input(id, { type: 'attack', id: boss.id }); attacking = true }
    if (!s.self.cooldowns[p.quickbar[0]!] && distance(me,boss) <= SKILLS[p.quickbar[0] as 'rattle' | 'spindle'].range)
      world.input(id, { type: 'quickUse', slot: 0, id: boss.id })
  }
  return { won: false, seconds: 180, warnings, gold: 0 }
}

function sampleDrops() {
  const n = 500000
  for (const copies of [0,1,2]) {
    const p = freshProgress()
    for (let i = 0; i < copies; i++) {
      const id = p.nextGearId++
      p.gear.push({ item: 'gold_earring', id, level: 0 })
      p.equipped[equipDestination(p.equipped,'gold_earring')] = id
    }
    const wearing = wearsGoldEarring(p)
    for (const [map, kind, selected] of [
      ['hideout','bandit_blade',['bladeScript','coatScript','emberTonic']],
      ['hideout','bandit_chief',['gold_earring']],
      ['field','cinderKnight',['reflect_shield','mana_helm','book_blood_rush']],
      ['vault','vaultKnight',['nightPlate','nightClasp','book_blood_rush','nightBlade']],
    ] as const) {
      const rng = seeded(7127)
      const counts: Record<string, number> = Object.fromEntries(selected.map(item => [item,0]))
      for (let i = 0; i < n; i++) for (const loot of rollLoot(kind,rng,map,wearing)) {
        if (loot.kind === 'item' && Object.hasOwn(counts,loot.item)) counts[loot.item]++
      }
      console.log(copies, kind, n, counts)
    }
  }
}

function report() {
  for (const job of jobs) {
    for (const [level,x,y,fx,fy] of [[13,12,32,33,60],[18,17,21,48,16],[23,15,8,74,58]]) {
      for (const [map, tile] of [['hideout',{x,y}],['field',{x:fx,y:fy}],['hollow',{x:18,y:15}],['vault',{x:18,y:15}]] as const) {
        const runs = seeds.map(seed => hunt(job,level,map,tile,seed))
        const sum = (key: keyof typeof runs[number]) => runs.reduce((s,r) => s + r[key], 0)
        const minutes = sum('elapsed') / 60000
        console.log(job, level, map, ...(['kills','gold','xp'] as const).map(k => (sum(k)/minutes).toFixed(1)), sum('deaths'))
      }
    }
    for (const dodge of [true,false]) {
      const runs = seeds.map(seed => chiefFight(job,dodge,seed))
      const wins = runs.filter(r => r.won)
      const elapsed = runs.reduce((s,r) => s + r.seconds + (r.won ? MONSTERS.bandit_chief.respawnMs / 1000 : 0), 0)
      console.log(job, dodge ? '대응' : '무시', wins.length, '승리 평균 초', wins.length && (wins.reduce((s,r) => s+r.seconds,0)/wins.length).toFixed(1),
        '금화/시간', (3600*runs.reduce((s,r)=>s+r.gold,0)/elapsed).toFixed(1))
    }
  }
  sampleDrops()
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) report()
