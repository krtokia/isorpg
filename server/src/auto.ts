import { BAG_SLOTS, isBoss } from '../../shared/src/content.js'
import type { MonsterKind } from '../../shared/src/content.js'
import type { AutoSettings } from '../../shared/src/auto.js'
import { distance, exitAt, isHideoutAt, isWalkable } from '../../shared/src/map.js'
import type { MapId, Point } from '../../shared/src/map.js'
import type { DropView } from '../../shared/src/protocol.js'

export function autoWalkable(map: MapId, center: Point, radius: number) {
  return (point: Point) => distance(point, center) <= radius && isWalkable(point, map) && !exitAt(point, map) && !isHideoutAt(point, map)
}

export function autoSupplies(settings: AutoSettings, hp: number, maxHp: number, hasHeal: boolean, slots: number, capacity: number = BAG_SLOTS) {
  const percent = hp * 100 / maxHp
  if (slots >= capacity) return { stop: '가방이 가득 찼습니다.' }
  if (percent < settings.returnHp && !hasHeal) return { stop: '회복 물약이 없습니다.' }
  return { heal: percent < settings.healHp && hasHeal }
}

export function autoTargets<T extends { tile: Point; kind: MonsterKind; hp: number; summoner?: string }>(
  monsters: Iterable<T>, tile: Point, settings: AutoSettings, walkable: (point: Point) => boolean,
): T[] {
  return [...monsters].filter(monster => monster.hp > 0 && walkable(monster.tile)
    && (settings.boss || (!isBoss(monster.kind) && !monster.summoner)))
    .sort((a, b) => distance(tile, a.tile) - distance(tile, b.tile))
}

export function autoDrops(drops: Iterable<DropView>, tile: Point, settings: AutoSettings,
  walkable: (point: Point) => boolean): DropView[] {
  return [...drops].filter(drop => walkable(drop) && distance(tile, drop) <= settings.pickupRadius
    && (settings.pickup === 'all' || drop.kind === 'gold'))
    .sort((a, b) => Number(b.kind === 'gold') - Number(a.kind === 'gold') || distance(tile, a) - distance(tile, b))
}
