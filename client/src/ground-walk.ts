import { samePoint } from '../../shared/src/map.js'
import type { Point } from '../../shared/src/map.js'

// Keep the newest cursor tile between sends. A quick tap between two sends
// still gets its turn, even if the finger has already lifted.
export class GroundWalk {
  private last?: Point
  private queued?: Point
  private sentAt = -Infinity

  press(tile: Point) {
    this.last = undefined
    this.queued = tile
  }

  sample(now: number, tile?: Point): Point | undefined {
    if (tile) this.queued = tile
    if (!this.queued || now - this.sentAt < 220) return
    const next = this.queued
    this.queued = undefined
    if (this.last && samePoint(this.last, next)) return
    this.sentAt = now
    this.last = next
    return next
  }

  release() {
    if (this.last) this.queued = undefined
  }

  cancel() {
    this.queued = undefined
  }
}
