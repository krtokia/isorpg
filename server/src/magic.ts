import { consume } from './bag.js'
import { MORPHS } from '../../shared/src/morph.js'
import { isBoss, SPEED_BUFFS } from '../../shared/src/content.js'
import { JOBS, MAGIC, SKILLS } from '../../shared/src/skills.js'
import type { SkillId } from '../../shared/src/skills.js'
import { distance, exitAt, facing, FIELD_MAP, isHideoutAt, isMonsterWalkable, isWalkable, MERCHANT, samePoint } from '../../shared/src/map.js'
import type { Point } from '../../shared/src/map.js'
import { lineClear } from '../../shared/src/path.js'
import type { GameEvent } from '../../shared/src/protocol.js'
import type { DerivedStats } from '../../shared/src/stats.js'
import { deriveStats } from '../../shared/src/stats.js'
import type { Area, Monster, Player } from './world.js'

export interface Aim { skill: SkillId; id?: string; point?: Point }
export function learnError(player: Player, skill: SkillId) {
  const spec = SKILLS[skill]
  if (spec.job !== player.job) return `${JOBS[spec.job].name} 전용입니다.`
  if (player.level < spec.level) return `레벨 ${spec.level}에 익힐 수 있습니다.`
  if (player.skills.includes(skill)) return '이미 익힌 스킬입니다.'
}

export function visibleEnemy(player: Player, tile: Point, range: number) {
  return distance(player.tile, tile) <= range && lineClear(player.tile, tile, p => isMonsterWalkable(p, player.map))
}

function victims(player: Player, area: Area, at: Point, radius: number) {
  return [...area.monsters.values()].filter(m => m.hp > 0 && distance(m.tile, at) <= radius
    && (!player.auto || (distance(m.tile, player.auto.center) <= player.autoSettings.radius
      && (player.autoSettings.boss || !isBoss(m.kind))))
    && lineClear(at, m.tile, p => isMonsterWalkable(p, player.map)))
}

export function castError(player: Player, aim: Aim, area: Area, now: number) {
  const spec = SKILLS[aim.skill]
  if (!player.skills.includes(aim.skill) || spec.job !== player.job || spec.level > player.level) return '익히지 않은 스킬입니다.'
  if (player.morph && !MORPHS[player.morph].skills) return '이 모습에서는 스킬을 쓸 수 없습니다.'
  if (spec.effect.kind === 'haste' && !player.inventory.manaStone) return '가속에 필요한 마력석이 없습니다.'
  if (player.travel || player.step) return '멈춘 뒤 사용할 수 있습니다.'
  if ((player.cooldowns[aim.skill] ?? 0) > now) return '스킬을 다시 준비하고 있습니다.'
  if (player.mp < spec.mp) return 'MP가 부족합니다.'
  if (spec.target === 'mob') {
    const mob = aim.id && area.monsters.get(aim.id)
    if (!mob || !mob.hp) return '살아 있는 몬스터를 고르세요.'
    if (player.auto && distance(mob.tile, player.auto.center) > player.autoSettings.radius) return '사냥 반경을 벗어났습니다.'
    if (!visibleEnemy(player, mob.tile, spec.range)) return '사거리 또는 시야 밖입니다.'
  } else if (spec.target === 'ground') {
    const p = aim.point
    if (!p || samePoint(player.tile, p) || distance(player.tile, p) > spec.range || exitAt(p, player.map) || isHideoutAt(p, player.map)
      || !lineClear(player.tile, p, t => isWalkable(t, player.map))) return '보이는 사거리 안의 바닥을 고르세요.'
    if (player.map === FIELD_MAP && samePoint(p, MERCHANT)) return '상인이 서 있는 자리입니다.'
    if ([...area.players.values(), ...area.monsters.values()].some(actor => actor.hp > 0 &&
      (samePoint(actor.tile, p) || (actor.step && samePoint(actor.step.to, p))))) return '누군가 서 있는 자리입니다.'
  } else if (spec.effect.kind === 'wave' && !victims(player, area, player.tile, spec.effect.radius).length) {
    return '주변에 공격할 몬스터가 없습니다.'
  } else if (spec.effect.kind === 'heal' && player.hp >= deriveStats(player, now).maxHp) {
    return 'HP가 가득 찼습니다.'
  }
}

// Both manual quick slots and the hunting AI enter this same cast/revalidation path.
export function beginCast(player: Player, aim: Aim, area: Area, now: number) {
  if (player.cast) return '시전 중입니다.'
  const error = castError(player, aim, area, now)
  if (error) return error
  player.cast = { ...aim, until: Math.max(now, player.attackAt) + SKILLS[aim.skill].cast }
}

export function finishCast(player: Player, area: Area, now: number, damage: (mob: Monster, amount: number, stats: DerivedStats) => void) {
  const aim = player.cast!
  player.cast = undefined
  const emit = (event: GameEvent) => area.events.push(event)
  const error = castError(player, aim, area, now)
  if (error) {
    if (!player.auto) emit({ kind: 'notice', target: player.id, at: player.tile, text: error })
    return
  }
  const { skill } = aim
  const spec = SKILLS[skill]
  const effect = spec.effect
  const mob = spec.target === 'mob' ? area.monsters.get(aim.id!) : undefined
  const at = mob?.tile ?? (spec.target === 'ground' ? aim.point! : player.tile)
  if (effect.kind === 'haste') consume(player, 'manaStone')
  player.mp -= spec.mp
  player.cooldowns[skill] = now + spec.cooldown
  player.attackAt = now + MAGIC.recoveryMs
  if (!samePoint(player.tile, at)) player.direction = facing(player.tile, at)
  emit({ kind: 'skill', skill, caster: player.id, target: mob?.id ?? player.id, from: player.tile, at })
  if ('power' in effect) {
    const targets = effect.kind === 'wave' ? victims(player, area, at, effect.radius) : [mob!]
    const bonus = player.job === 'weaver' && player.morph ? MORPHS[player.morph].spellPower : 1
    const stats = deriveStats(player, now)
    for (const target of targets) {
      const hit = Math.round(stats.attackBySize[target.spec.size] * effect.power * bonus)
      if (effect.kind === 'stun') {
        target.stunnedUntil = now + effect.duration
        target.step = undefined
      }
      if (effect.kind === 'slow') target.slowedUntil = now + effect.duration
      damage(target, Math.max(1, hit - target.spec.defense), stats)
    }
  } else if (effect.kind === 'haste') {
    player.buffUntil.spark = now + SPEED_BUFFS.spark.duration
  } else if (effect.kind === 'ward') {
    player.wards[skill] = now + effect.duration
  } else if (effect.kind === 'heal') {
    const { maxHp: hp, healBonus } = deriveStats(player, now)
    const amount = Math.min(hp - player.hp, Math.ceil(hp * effect.fraction) + healBonus)
    player.hp += amount
    emit({ kind: 'heal', target: player.id, at, amount })
  } else {
    player.tile = at
    player.intent = undefined
    player.shop = false
  }
}
