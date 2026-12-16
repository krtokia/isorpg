import { RULES } from '../../shared/src/generated/tables.js'
import { distance, inWitchRoom, isMonsterWalkable, MAPS, samePoint } from '../../shared/src/map.js'
import type { Point } from '../../shared/src/map.js'
import { lineClear } from '../../shared/src/path.js'
import type { Area, Monster, Player } from './world.js'

const roomTiles = MAPS.manor.ground.flatMap((row,y) => row.map((_,x) => ({ x,y }))
  .filter(p => inWitchRoom(p) && isMonsterWalkable(p,'manor')))
type Blast = (player: Player, power: number) => void

function images(witch: Monster, area: Area) {
  return [...area.monsters.values()].filter(m => m === witch || m.summoner === witch.id)
}

function endSplit(witch: Monster, area: Area) {
  for (const image of images(witch, area)) {
    if (image !== witch) area.monsters.delete(image.id)
  }
  witch.boss!.cast = undefined
}

function blast(origins: Point[], radius: number, area: Area, power: number, hit: Blast) {
  // Overlapping circles deal one simultaneous hit to each player.
  for (const p of area.players.values()) {
    if (inWitchRoom(p.tile) && origins.some(at => Math.hypot(at.x - p.tile.x, at.y - p.tile.y) <= radius
      && lineClear(at,p.tile,pt => isMonsterWalkable(pt,'manor')))) hit(p,power)
  }
}

export function strikeImage(mob: Monster, area: Area, now: number, hit: Blast) {
  if (mob.boss?.cast?.warning.pattern !== 'witch_split') return false
  if (mob.summoner) {
    area.monsters.delete(mob.id)
    area.events.push({ kind:'bossCast', pattern:'witch_split', target:mob.id, from:mob.tile, at:mob.tile })
    blast([mob.tile], RULES.witch_decoy_radius, area, Math.round(mob.spec.attack * RULES.witch_decoy_power), hit)
    return true
  }
  endSplit(mob, area)
  mob.stunnedUntil = now + RULES.witch_open_ms
  return false
}

export function witchAction(witch: Monster, target: Player, area: Area, now: number,
  random: () => number, newId: () => string, hit: Blast) {
  const boss = witch.boss!
  if (boss.cast) {
    if (now < boss.cast.until) return true
    const figures = images(witch,area)
    for (const m of figures) area.events.push({ kind:'bossCast', pattern:'witch_split', target:m.id, from:m.tile, at:m.tile })
    endSplit(witch,area)
    blast(figures.map(m => m.tile), RULES.witch_radius, area, Math.round(witch.spec.attack * RULES.witch_blast_power), hit)
    return true
  }
  if (!boss.readyAt) {
    boss.readyAt = now + RULES.witch_interval_ms
    for (const p of area.players.values()) if (inWitchRoom(p.tile)) area.events.push({
      kind:'notice', target:p.id, at:p.tile, text:'마녀의 방 · 분신이 나타나면 발밑에 그림자가 있는 마녀를 공격하세요.',
    })
  }
  if (now < boss.readyAt) return false
  const occupied = [...area.players.values(), ...area.monsters.values()].filter(m => m.hp > 0)
  const candidates = roomTiles.filter(p => distance(p,target.tile) <= RULES.witch_radius
    && !occupied.some(m => samePoint(m.tile,p) || (m.step && samePoint(m.step.to,p))))
  const spots: Point[] = []
  while (candidates.length && spots.length < RULES.witch_decoys + 1) {
    const [at] = candidates.splice(Math.floor(random() * candidates.length),1)
    if (spots.every(p => distance(p,at) >= RULES.witch_min_gap)) spots.push(at)
  }
  if (spots.length < RULES.witch_decoys + 1) return false
  for (const player of area.players.values()) {
    if (player.intent?.type === 'attack' && player.intent.id === witch.id) player.intent = undefined
    if (player.cast?.id === witch.id) player.cast = undefined
  }
  area.monsters.delete(witch.id)
  const ids = spots.map(newId)
  const real = Math.floor(random() * spots.length)
  witch.id = ids[real]
  witch.target = target.id
  witch.stunnedUntil = witch.slowedUntil = 0
  boss.readyAt = now + RULES.witch_interval_ms
  for (const [i,at] of spots.entries()) {
    const figure: Monster = i === real ? witch : { ...witch, id:ids[i], summoner:witch.id, boss:{ ...boss } }
    figure.tile = at
    figure.step = undefined
    figure.boss!.cast = { warning:{ pattern:'witch_split', at, radius:RULES.witch_radius }, until:now + RULES.witch_warning_ms }
    area.monsters.set(figure.id,figure)
  }
  return true
}

export function resetEmptyWitchRoom(area: Area) {
  if ([...area.players.values()].some(p => inWitchRoom(p.tile))) return
  const witch = [...area.monsters.values()].find(m => m.kind === 'manor_witch' && !m.summoner)
  if (!witch?.hp || (!witch.target && !witch.boss?.readyAt)) return
  endSplit(witch,area)
  Object.assign(witch,{ tile:witch.home, hp:witch.spec.hp, step:undefined, target:undefined,
    stunnedUntil:0, slowedUntil:0, attackAt:0, returning:false, boss:{ readyAt:0, enraged:false } })
}
