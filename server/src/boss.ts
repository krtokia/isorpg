import { RULES } from '../../shared/src/generated/tables.js'
import { dungeonFloor } from '../../shared/src/floors.js'
import { distance, facing, isMonsterWalkable } from '../../shared/src/map.js'
import type { MapId, Point } from '../../shared/src/map.js'
import { lineClear, neighbors } from '../../shared/src/path.js'
import type { Area, Monster, Player } from './world.js'

export function resetBoss(monster: Monster, area: Area) {
  if (!monster.boss) return
  monster.boss = { readyAt: 0, enraged: false }
  for (const mob of area.monsters.values()) if (mob.summoner === monster.id) area.monsters.delete(mob.id)
}

export function bossAction(monster: Monster, target: Player, map: MapId, area: Area, now: number,
  hit: (player: Player, power: number, magic: boolean) => void, summon: (at: Point) => void) {
  const boss = monster.boss!
  const pattern = dungeonFloor(map)!.pattern
  const walk = (p: Point) => isMonsterWalkable(p, map) && distance(p, monster.home) <= monster.spec.leash
  if (boss.cast) {
    if (now < boss.cast.until) return true
    const { at, radius } = boss.cast.warning
    boss.cast = undefined
    boss.readyAt = now + (pattern === 'summon' ? RULES.boss_summon_cooldown : RULES.boss_cooldown)
    area.events.push({ kind: 'bossCast', pattern, target: monster.id, from: monster.tile, at })
    if (pattern === 'rage') boss.enraged = true
    if (pattern === 'blink') monster.tile = at
    if (pattern === 'summon') {
      const count = [...area.monsters.values()].filter(m => m.summoner === monster.id).length
      const free = neighbors(at, walk).filter(p => ![...area.monsters.values()].some(m => m.hp && distance(p, m.tile) === 0))
      for (const p of free.slice(0, Math.max(0, RULES.boss_summon_limit - count))) summon(p)
    }
    if (pattern === 'slam' || pattern === 'volley') {
      monster.attackAt = now + monster.spec.attackMs
      for (const player of area.players.values()) {
        if (Math.hypot(at.x - player.tile.x, at.y - player.tile.y) <= radius && lineClear(at, player.tile, walk)) {
          hit(player, Math.round(monster.spec.attack * RULES.boss_pattern_power), pattern === 'volley')
        }
      }
    }
    return true
  }
  if (boss.readyAt === 0) boss.readyAt = now + RULES.boss_opening_ms
  if (now < boss.readyAt || !lineClear(monster.tile, target.tile, walk)) return false
  if (pattern === 'rage' && (boss.enraged || monster.hp > monster.spec.hp * RULES.boss_rage_hp)) return false
  if (pattern === 'slam' && distance(monster.tile, target.tile) > RULES.boss_slam_range) return false
  const at = pattern === 'volley' ? target.tile : pattern === 'blink'
    ? neighbors(target.tile, walk).find(p => distance(monster.tile, p) > 0) : monster.tile
  if (!at) return false
  monster.target = target.id
  monster.direction = facing(monster.tile, target.tile)
  boss.cast = { warning: { pattern, at, radius: pattern === 'slam' ? RULES.boss_slam_radius : RULES.boss_radius }, until: now + RULES.boss_warning_ms }
  return true
}
