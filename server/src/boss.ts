import { RULES } from '../../shared/src/generated/tables.js'
import { isFieldBoss } from '../../shared/src/content.js'
import type { MonsterKind } from '../../shared/src/content.js'
import { dungeonFloor } from '../../shared/src/floors.js'
import { FIELD_BOSSES } from '../../shared/src/zones.js'
import { DIRECTIONS, distance, facing, getTile, isMonsterWalkable, samePoint } from '../../shared/src/map.js'
import type { MapId, Point } from '../../shared/src/map.js'
import { lineClear, neighbors } from '../../shared/src/path.js'
import type { Area, Monster, Player } from './world.js'

export function resetBoss(monster: Monster, area: Area, emitDeath = false) {
  if (!monster.boss) return
  monster.boss = { readyAt: 0, enraged: false }
  for (const mob of [...area.monsters.values()]) {
    if (mob.summoner !== monster.id) continue
    if (emitDeath && mob.hp > 0) area.events.push({ kind: 'death', target: mob.id, at: mob.tile })
    area.monsters.delete(mob.id)
  }
}

export function frontLineTiles(origin: Point, dir: number, length: number, map: MapId): Point[] {
  const step = DIRECTIONS[dir]
  const tiles: Point[] = []
  for (let i = 1; i <= length; i++) {
    const p = { x: origin.x + step.x * i, y: origin.y + step.y * i }
    if (getTile(p, map)) tiles.push(p)
  }
  return tiles
}

function pickAdjacentTile(origin: Point, walk: (p: Point) => boolean, area: Area): Point {
  const occupied = (p: Point) => [...area.monsters.values()].some(m => m.hp > 0 && samePoint(p, m.tile))
    || [...area.players.values()].some(pl => pl.hp > 0 && samePoint(p, pl.tile))
  const free = neighbors(origin, walk)
  return free.find(p => !occupied(p)) ?? free.find(p => ![...area.monsters.values()].some(m => m.hp > 0 && samePoint(p, m.tile))) ?? free[0] ?? origin
}

export type BossHit = (player: Player, power: number, type: 'pattern' | 'magic', stunMs?: number) => void
export type BossSummon = (kind: MonsterKind, at: Point, retinue?: boolean) => string

export function tickBossHealing(monster: Monster, area: Area, now: number) {
  const healing = monster.boss?.healing
  if (!healing) return
  const root = area.monsters.get(healing.rootId)
  if (!root || root.hp <= 0) {
    monster.boss!.healing = undefined
    return
  }
  if (now < healing.nextAt) return
  const amount = Math.min(monster.spec.hp - monster.hp, Math.round(monster.spec.hp * RULES.treant_heal_fraction))
  if (amount > 0) {
    monster.hp += amount
    area.events.push({ kind: 'heal', target: monster.id, at: monster.tile, amount })
  }
  healing.ticksLeft--
  if (healing.ticksLeft <= 0) {
    monster.boss!.healing = undefined
    area.monsters.delete(root.id)
  } else {
    healing.nextAt = now + RULES.treant_heal_interval_ms
  }
}

export function bossAction(monster: Monster, target: Player, map: MapId, area: Area, now: number,
  hit: BossHit, summon: BossSummon): boolean {
  const boss = monster.boss!
  const walk = (p: Point) => isMonsterWalkable(p, map) && distance(p, monster.home) <= monster.spec.leash
  const floor = dungeonFloor(map)
  if (monster.kind === 'bandit_chief') return chiefAction(monster, target, area, now, walk, hit)
  if (!floor) {
    if (!isFieldBoss(monster.kind)) return false
    return fieldBossAction(monster, target, map, area, now, walk, hit, summon)
  }
  const pattern = floor.pattern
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
      for (const p of free.slice(0, Math.max(0, RULES.boss_summon_limit - count))) summon('flintMoss', p, false)
    }
    if (pattern === 'slam' || pattern === 'volley') {
      monster.attackAt = now + monster.spec.attackMs
      for (const player of area.players.values()) {
        if (Math.hypot(at.x - player.tile.x, at.y - player.tile.y) <= radius && lineClear(at, player.tile, walk)) {
          hit(player, Math.round(monster.spec.attack * RULES.boss_pattern_power), pattern === 'volley' ? 'magic' : 'pattern')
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

/** The tile at the target's back, or the free neighbor farthest from where the chief stood. */
function tileBehind(monster: Monster, target: Player, walk: (p: Point) => boolean, area: Area): Point | undefined {
  const stand = target.step?.to ?? target.tile
  const back = DIRECTIONS[(target.direction + 4) % 8]
  const behind = { x: stand.x + back.x, y: stand.y + back.y }
  const taken = (p: Point) => [...area.monsters.values()].some(m => m !== monster && m.hp > 0 && samePoint(p, m.step?.to ?? m.tile))
    || [...area.players.values()].some(pl => pl.hp > 0 && samePoint(p, pl.step?.to ?? pl.tile))
  const gap = (p: Point) => Math.hypot(p.x - monster.tile.x, p.y - monster.tile.y)
  const free = neighbors(stand, walk).filter(p => !taken(p)).sort((a, b) => gap(b) - gap(a))
  return free.find(p => samePoint(p, behind)) ?? free[0]
}

// Bandit chief: vanishes behind the target without warning, then telegraphs knives thrown in every direction.
function chiefAction(monster: Monster, target: Player, area: Area, now: number, walk: (p: Point) => boolean, hit: BossHit): boolean {
  const boss = monster.boss!
  if (boss.cast) {
    if (now < boss.cast.until) return true
    const { at, radius } = boss.cast.warning
    boss.cast = undefined
    boss.readyAt = now + RULES.bandit_knives_cooldown
    monster.attackAt = now + monster.spec.attackMs
    area.events.push({ kind: 'bossCast', pattern: 'knife_fan', target: monster.id, from: at, at })
    for (const player of area.players.values()) {
      if (Math.hypot(at.x - player.tile.x, at.y - player.tile.y) <= radius && lineClear(at, player.tile, walk)) {
        hit(player, Math.round(monster.spec.attack * RULES.bandit_knives_power), 'pattern')
      }
    }
    return true
  }
  if (boss.readyAt === 0) boss.readyAt = now + RULES.boss_opening_ms
  if (now < boss.readyAt || !lineClear(monster.tile, target.tile, walk)) return false
  const at = tileBehind(monster, target, walk, area)
  if (!at) return false
  area.events.push({ kind: 'bossCast', pattern: 'blink', target: monster.id, from: monster.tile, at })
  monster.tile = at
  monster.step = undefined
  monster.target = target.id
  monster.direction = facing(at, target.step?.to ?? target.tile)
  boss.cast = { warning: { pattern: 'knife_fan', at, radius: RULES.bandit_knives_radius }, until: now + RULES.bandit_knives_warning_ms }
  return true
}

const NECRO_RETINUE: readonly MonsterKind[] = ['skeletonSoldier', 'skeleton_archer']

function fieldBossAction(monster: Monster, target: Player, map: MapId, area: Area, now: number,
  walk: (p: Point) => boolean, hit: BossHit, summon: BossSummon): boolean {
  const boss = monster.boss!
  const fb = FIELD_BOSSES[monster.kind as keyof typeof FIELD_BOSSES]

  // Keep Necromancer revive timer synced with missing retinue.
  let missingRetinue: MonsterKind | undefined
  if (fb.pattern === 'necro_ritual') {
    const alive = [...area.monsters.values()].filter(m => m.summoner === monster.id && m.hp > 0)
    missingRetinue = NECRO_RETINUE.find(k => !alive.some(m => m.kind === k))
    if (!missingRetinue) boss.reviveAt = 0
    else if (!boss.reviveAt) boss.reviveAt = now + RULES.necro_revive_ms
  }

  if (boss.cast) {
    if (now < boss.cast.until) return true
    const warning = boss.cast.warning
    boss.cast = undefined
    area.events.push({ kind: 'bossCast', pattern: warning.pattern, target: monster.id, from: monster.tile, at: warning.at })

    if (warning.pattern === 'plow_slam') {
      boss.readyAt = now + fb.cooldownMs
      monster.attackAt = now + monster.spec.attackMs
      const tiles = warning.tiles ?? []
      for (const player of area.players.values()) {
        if (tiles.some(t => samePoint(t, player.tile))) {
          hit(player, Math.round(monster.spec.attack * RULES.plow_slam_power), 'pattern')
        }
      }
    } else if (warning.pattern === 'root_heal') {
      boss.usedHeal = true
      const rootTile = pickAdjacentTile(monster.tile, walk, area)
      const rootId = summon('treant_root', rootTile, false)
      boss.healing = { rootId, nextAt: now + RULES.treant_heal_interval_ms, ticksLeft: RULES.treant_heal_ticks }
    } else if (warning.pattern === 'necro_ritual') {
      boss.reviveAt = now + RULES.necro_revive_ms
      boss.readyAt = Math.max(boss.readyAt, now + 3000)
      if (missingRetinue) {
        const at = walk(warning.at) ? warning.at : pickAdjacentTile(monster.tile, walk, area)
        summon(missingRetinue, at, true)
      }
    } else if (warning.pattern === 'necro_aoe') {
      boss.readyAt = now + fb.cooldownMs
      monster.attackAt = now + monster.spec.attackMs
      for (const player of area.players.values()) {
        if (Math.hypot(warning.at.x - player.tile.x, warning.at.y - player.tile.y) <= warning.radius
          && lineClear(warning.at, player.tile, walk)) {
          hit(player, Math.round(monster.spec.attack * RULES.necro_aoe_power), 'magic')
        }
      }
    } else if (warning.pattern === 'shield_bash') {
      boss.readyAt = now + fb.cooldownMs
      // Guarantee a recovery window after stun expires before next melee swing.
      monster.attackAt = now + RULES.knight_bash_stun_ms + RULES.knight_bash_post_delay_ms
      const tiles = warning.tiles ?? []
      for (const player of area.players.values()) {
        if (tiles.some(t => samePoint(t, player.tile))) {
          hit(player, Math.round(monster.spec.attack * RULES.knight_bash_power), 'pattern', RULES.knight_bash_stun_ms)
        }
      }
    }
    return true
  }

  // Treant: trigger once per fight at <= 50% HP.
  if (fb.pattern === 'root_heal') {
    if (!boss.usedHeal && !boss.healing && monster.hp <= monster.spec.hp * RULES.treant_heal_trigger) {
      monster.target = target.id
      monster.direction = facing(monster.tile, target.tile)
      boss.cast = { warning: { pattern: 'root_heal', at: monster.tile, radius: 1.5 }, until: now + fb.warningMs }
      return true
    }
    return false
  }

  if (boss.readyAt === 0) boss.readyAt = now + RULES.boss_opening_ms

  // Necromancer: prioritize reviving fallen minion, otherwise cast telegraphed AoE magic.
  if (fb.pattern === 'necro_ritual') {
    if (missingRetinue && boss.reviveAt && now >= boss.reviveAt) {
      const at = pickAdjacentTile(monster.tile, walk, area)
      monster.target = target.id
      monster.direction = facing(monster.tile, at)
      boss.cast = { warning: { pattern: 'necro_ritual', at, radius: 1 }, until: now + fb.warningMs }
      return true
    }
    if (now >= boss.readyAt && distance(monster.tile, target.tile) <= RULES.necro_aoe_range
      && lineClear(monster.tile, target.tile, walk)) {
      monster.target = target.id
      monster.direction = facing(monster.tile, target.tile)
      boss.cast = { warning: { pattern: 'necro_aoe', at: target.tile, radius: RULES.necro_aoe_radius }, until: now + fb.warningMs }
      return true
    }
    return false
  }

  if (now < boss.readyAt || !lineClear(monster.tile, target.tile, walk)) return false

  if (fb.pattern === 'plow_slam') {
    if (distance(monster.tile, target.tile) > RULES.plow_slam_length) return false
    const dir = facing(monster.tile, target.tile)
    const tiles = frontLineTiles(monster.tile, dir, RULES.plow_slam_length, map)
    if (!tiles.length) return false
    monster.target = target.id
    monster.direction = dir
    boss.cast = { warning: { pattern: 'plow_slam', at: tiles[0], radius: 0.6, tiles }, until: now + fb.warningMs }
    return true
  }

  if (fb.pattern === 'shield_bash') {
    if (distance(monster.tile, target.tile) > 2) return false
    const dir = facing(monster.tile, target.tile)
    const tiles = frontLineTiles(monster.tile, dir, 2, map)
    if (!tiles.length) return false
    monster.target = target.id
    monster.direction = dir
    boss.cast = { warning: { pattern: 'shield_bash', at: tiles[0], radius: 0.6, tiles }, until: now + fb.warningMs }
    return true
  }

  return false
}
