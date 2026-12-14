import assert from 'node:assert/strict'
import { addToBag } from '../server/src/bag.js'
import { starterProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'
import { MAP_COMBAT, TICK_MS } from '../shared/src/content.js'
import { equipDestination } from '../shared/src/gear.js'
import type { GearId } from '../shared/src/gear.js'
import { isMonsterWalkable } from '../shared/src/map.js'
import { neighbors } from '../shared/src/path.js'
import { deriveStats } from '../shared/src/stats.js'
import { meleeTrials } from './melee-balance.js'

type Subject = 'poisonToad' | 'darkCaster' | 'skeletonKnight'
const camps = { poisonToad: ['vault', 25], darkCaster: ['grotto4', 29], skeletonKnight: ['grotto6', 34] } as const

// Same local spawn, level and armor in each pair. Hold position for the defense trials.
function encounter(kind: Subject, kit: GearId[], seed: number) {
  const world = new World(() => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  const p = starterProgress('keeper', { strength: 6, vitality: 6, agility: 0, magic: 0, mana: 0 })
  const [map, level] = camps[kind]
  p.map = map
  p.level = level
  const camp = MAP_COMBAT[p.map].spawns.find(s => s.kind === kind)!.at
  p.tile = neighbors(camp, tile => isMonsterWalkable(tile, p.map))[0]
  p.gear[1].item = 'shaleCoat'
  p.gear[1].level = 4
  p.inventory = { fineTonic: 99 }
  for (const item of kit) {
    addToBag(p, item)
    p.equipped[equipDestination(p.equipped, item)] = p.gear.at(-1)!.id
  }
  p.hp = deriveStats(p).maxHp
  const id = world.addPlayer('전투측정', p)
  world.tick(TICK_MS)
  const target = world.state(id)!.monsters.find(m => m.kind === kind)!.id
  if (kind === 'skeletonKnight') world.input(id, { type: 'attack', id: target })
  let hpDamage = 0, hits = 0, poison = 0
  for (let now = 200; now <= 120000; now += TICK_MS) {
    world.clearEvents()
    world.tick(now)
    const state = world.state(id)!
    for (const e of state.events) {
      assert(!(e.kind === 'death' && e.target === id), '측정 캐릭터 사망')
      if (e.kind !== 'hit' || !e.damage) continue
      if (e.poison && e.target === id) poison += e.damage
      const measured = kind === 'skeletonKnight' ? e.attacker === id && e.target === target : e.attacker === target && e.target === id
      if (measured) { hpDamage += e.damage; hits++ }
    }
    if (state.players[0].hp < state.self.maxHp * .8) world.input(id, { type: 'use', item: 'fineTonic' })
    if (kind === 'skeletonKnight' && hits === 5) break
  }
  assert(hits > 0)
  return { hpDamage, hits, poison, potions: 99 - (world.progress(id)!.inventory.fineTonic ?? 0) }
}

function measure(kind: Subject, kit: GearId[]) {
  const runs = meleeTrials.map(seed => encounter(kind, kit, seed))
  const total = (key: keyof typeof runs[number]) => runs.reduce((sum, r) => sum + r[key], 0)
  const result = { hit: total('hpDamage') / total('hits'), potions: total('potions') / runs.length, poison: total('poison') / runs.length }
  console.log(kind, kit.join('+'), result)
  return result
}

const base = measure('skeletonKnight', ['basaltBrand'])
const silver = measure('skeletonKnight', ['silverAxe'])
assert(silver.hit / base.hit >= 1.15 && silver.hit / base.hit <= 1.25)
const poison = measure('poisonToad', [])
const immune = measure('poisonToad', ['antidoteCharm'])
assert(immune.poison === 0 && poison.potions > immune.potions)
// Two guard earrings have the same defense as two guard rings. Only the rings give MR.
const magic = measure('darkCaster', ['guardEarring', 'guardEarring'])
const resist = measure('darkCaster', ['guardRing', 'guardRing'])
assert(resist.hit < magic.hit)
