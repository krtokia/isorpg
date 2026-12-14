import { pathToFileURL } from 'node:url'
import { BUFFS, ENHANCEMENT, ITEM_IDS, ITEMS, LEVEL_CAP, MAP_COMBAT, MONSTERS, experiencePotionChance,
  legacyXpNeeded, monsterStats, rollLoot, xpNeeded } from '../shared/src/content.js'
import type { MonsterKind } from '../shared/src/content.js'
import type { MapId } from '../shared/src/map.js'
import { MAPS, MAP_IDS } from '../shared/src/map.js'
import { FLOORS } from '../shared/src/floors.js'
import { TROPHIES } from '../shared/src/boss-gear.js'
import { COMBAT } from '../shared/src/combat.js'
import { BASE_STATS, STARTER_GEAR } from '../shared/src/stats.js'
import { JOBS, MAGIC, SKILLS } from '../shared/src/skills.js'
import { MORPHS } from '../shared/src/morph.js'

// Vary exactly one draw and record the first representable probability of every
// outcome. This also captures extra draws for stones and the three trophy intervals.
function dropProfile(kind: MonsterKind, map: MapId) {
  const last = 1 - Number.EPSILON / 2
  let count = 0
  const baseline = rollLoot(kind, () => { count++; return last }, map)
  function outcome(slot: number, value: number) {
    let index = 0
    const rewards = rollLoot(kind, () => index++ === slot ? value : last, map)
    return rewards.filter(r => r.kind === 'item').map(r => r.item)
  }
  const slots = Array.from({ length: count }, (_, slot) => {
    const ranges: [number, string[]][] = []
    let start = 0
    const end = outcome(slot, last)
    while (true) {
      const current = outcome(slot, start)
      ranges.push([start, current])
      if (JSON.stringify(current) === JSON.stringify(end)) return ranges
      let lo = start, hi = last
      while (true) {
        const mid = (lo + hi) / 2
        if (mid === lo || mid === hi) break
        if (JSON.stringify(outcome(slot, mid)) === JSON.stringify(current)) lo = mid
        else hi = mid
      }
      start = hi
    }
  })
  return { baseline, slots }
}

// Read the public game tables, including iteration and independent drop-roll order.
// The reference JSON was captured by this function against 752a6de, before conversion.
export function dataSnapshot() {
  const kinds = Object.keys(MONSTERS) as MonsterKind[]
  const encounters = MAP_IDS.flatMap(map => [...new Set(MAP_COMBAT[map].spawns.map(s => s.kind))].map(kind => {
    const { hp, attack, defense, xp, gold } = monsterStats(kind, map)
    return { map, kind, hp, attack, defense, xp, gold, potion: experiencePotionChance(kind, map) }
  }))
  const profiles: ReturnType<typeof dropProfile>[] = []
  const known = new Map<string, number>()
  const drops = encounters.map(({ map, kind }) => {
    const data = dropProfile(kind, map)
    const key = JSON.stringify(data)
    if (!known.has(key)) known.set(key, profiles.push(data) - 1)
    return { map, kind, profile: known.get(key)! }
  })
  return { items: ITEMS, itemOrder: ITEM_IDS, shop: ITEM_IDS.filter(id => ITEMS[id].buy !== null),
    monsterOrder: kinds, skillOrder: Object.keys(SKILLS), morphOrder: Object.keys(MORPHS),
    monsters: MONSTERS, floors: FLOORS, trophies: TROPHIES, maps: MAP_COMBAT, mapNames: MAP_IDS.map(id => MAPS[id].name), encounters, drops, profiles,
    levels: Array.from({ length: LEVEL_CAP }, (_, i) => [i + 1, xpNeeded(i + 1), legacyXpNeeded(i + 1)]),
    jobs: JOBS, baseStats: BASE_STATS, starterGear: STARTER_GEAR, skills: SKILLS, morphs: MORPHS,
    buffs: BUFFS, combat: COMBAT, magic: MAGIC, enhancement: ENHANCEMENT }
}

// Keep one record per line for review. Object field order is immaterial to the
// game. Array order (including the separate ID sequences) is significant.
export function snapshotJson() {
  const json = (value: unknown) => JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]]))
      : v)
  const sections = Object.entries(dataSnapshot()).map(([section, rows]) => {
    const entries = Array.isArray(rows) ? rows.map(json)
      : Object.entries(rows).map(([key, value]) => JSON.stringify(key) + ': ' + json(value))
    const [open, close] = Array.isArray(rows) ? '[]' : '{}'
    return '  ' + JSON.stringify(section) + ': ' + open + '\n    ' + entries.join(',\n    ') + '\n  ' + close
  })
  return '{\n' + sections.join(',\n') + '\n}\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(snapshotJson())
