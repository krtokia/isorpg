import { DIRECTIONS, MAP_SIZE } from '../../../shared/src/map.js'
import type { Point } from '../../../shared/src/map.js'
import type { DropView } from '../../../shared/src/protocol.js'

export const HALF_W = 32
export const HALF_H = 16

export function dropOffset({ pileIndex }: DropView): Point {
  const column = pileIndex % 2
  return { x: column ? 13 : -13, y: (column ? 7.5 : 4.5) - Math.floor(pileIndex / 2) * 25 }
}

export function project({ x, y }: Point): Point {
  return { x: (x - y) * HALF_W, y: (x + y - MAP_SIZE + 1) * HALF_H }
}

export function unproject(x: number, y: number): Point {
  const a = x / HALF_W
  const b = y / HALF_H + MAP_SIZE - 1
  return { x: Math.round((b + a) / 2), y: Math.round((b - a) / 2) }
}

export function directionVector(direction: number): Point {
  const { x, y } = DIRECTIONS[direction]
  const dx = (x - y) * HALF_W
  const dy = (x + y) * HALF_H
  const length = Math.hypot(dx, dy)
  return { x: dx / length, y: dy / length }
}
