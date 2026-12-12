import { facing } from '../../shared/src/map.js'
import type { Point } from '../../shared/src/map.js'

export interface Motion {
  tile: Point
  direction: number
  arrivedAt?: number
  step?: { to: Point; since: number; until: number }
}

export function stepTo(actor: Motion, to: Point, since: number, duration: number) {
  actor.direction = facing(actor.tile, to)
  actor.step = { to, since, until: since + duration }
}

export function arrive(actor: Motion, now: number) {
  const step = actor.step
  actor.arrivedAt = undefined
  if (step && step.until <= now) {
    actor.tile = step.to
    actor.step = undefined
    actor.arrivedAt = step.until
  }
}

export function position(actor: Motion, now: number): Point {
  const step = actor.step
  if (!step) return actor.tile
  const fraction = Math.min(1, Math.max(0, (now - step.since) / (step.until - step.since)))
  return {
    x: actor.tile.x + (step.to.x - actor.tile.x) * fraction,
    y: actor.tile.y + (step.to.y - actor.tile.y) * fraction,
  }
}
