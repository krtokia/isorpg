import { freshProgress } from '../server/src/progress.js'
import { World } from '../server/src/world.js'
import { deriveStats } from '../shared/src/stats.js'
import { ITEMS, MAP_COMBAT, TICK_MS } from '../shared/src/content.js'
import type { GearId } from '../shared/src/gear.js'

export const meleeTrials = Array.from({ length: 32 }, (_, i) => 17 + i * 37)
const shallowWeapons = ['steelKnife', 'sootSaber', 'quarryBlade', 'gladius'] as const

// Re-enter the same camp for each encounter so level, reinforcement and target HP stay fixed.
function fight(weapon: GearId, kind: 'flintMoss' | 'basaltTusk', seed: number) {
  const world = new World(() => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32))
  const saved = freshProgress()
  saved.level = 25
  saved.allocated.strength = saved.allocated.vitality = 6
  saved.gear = [{ id: 1, item: weapon, level: 6 }, { id: 2, item: 'shaleCoat', level: 4 }]
  saved.equipped.weapon = 1
  saved.equipped.armor = 2
  saved.nextGearId = 3
  saved.inventory = { fineTonic: 99 }
  saved.hp = deriveStats(saved).maxHp
  saved.map = 'vault'
  const camp = MAP_COMBAT.vault.spawns.find(s => s.kind === kind)!.at
  saved.tile = { x: camp.x - 1, y: camp.y }
  const id = world.addPlayer('사냥터 측정', saved)
  world.tick(TICK_MS)
  const target = world.state(id)!.monsters.find(m => m.kind === kind)!
  world.input(id, { type: 'attack', id: target.id })
  let firstSwing = 0
  for (let now = 200; now <= 60000; now += TICK_MS) {
    world.clearEvents()
    world.tick(now)
    const state = world.state(id)!
    if (state.players[0].hp < state.self.maxHp * .8) world.input(id, { type: 'use', item: 'fineTonic' })
    if (!firstSwing && state.events.some(e => e.kind === 'hit' && e.attacker === id && e.target === target.id)) firstSwing = now
    if (state.events.some(e => e.kind === 'death' && e.target === target.id)) {
      // Include recovery from the lethal swing before the next fight could start.
      return now - firstSwing + TICK_MS * Math.ceil(state.self.attackMs / TICK_MS)
    }
  }
  throw new Error(`측정 실패 ${weapon} ${kind} · 위치 ${JSON.stringify(world.progress(id)?.tile)} · 첫 공격 ${firstSwing}`)
}

export function compareHunts() {
  for (const weapon of shallowWeapons) {
    const rates = (['flintMoss', 'basaltTusk'] as const).map(kind => {
      const time = meleeTrials.reduce((total, seed) => total + fight(weapon, kind, seed), 0)
      return +(60000 * meleeTrials.length / time).toFixed(2)
    })
    console.log(ITEMS[weapon].name, '작은 몹 / 큰 몹 처치·분', ...rates)
  }
}
