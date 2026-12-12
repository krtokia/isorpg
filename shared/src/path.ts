import { DIRECTIONS, distance, samePoint } from './map.js'
import type { Point } from './map.js'

export type Walkable = (point: Point) => boolean

export function canStep(from: Point, to: Point, walkable: Walkable): boolean {
  if (distance(from, to) !== 1 || !walkable(to)) return false
  if (from.x === to.x || from.y === to.y) return true
  return walkable({ x: from.x, y: to.y }) && walkable({ x: to.x, y: from.y })
}

export function neighbors(from: Point, walkable: Walkable): Point[] {
  return DIRECTIONS.map(({ x, y }) => ({ x: from.x + x, y: from.y + y }))
    .filter(to => canStep(from, to, walkable))
}

interface SearchNode {
  point: Point
  steps: number
  estimate: number
  parent?: SearchNode
}

function compare(a: SearchNode, b: SearchNode): number {
  return a.estimate - b.estimate || b.steps - a.steps
}

class Frontier {
  private nodes: SearchNode[] = []

  push(node: SearchNode) {
    let index = this.nodes.length
    this.nodes.push(node)
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (compare(this.nodes[parent], node) <= 0) break
      this.nodes[index] = this.nodes[parent]
      index = parent
    }
    this.nodes[index] = node
  }

  pop(): SearchNode | undefined {
    const first = this.nodes[0]
    const last = this.nodes.pop()
    if (!last || this.nodes.length === 0) return first
    let index = 0
    while (index * 2 + 1 < this.nodes.length) {
      let next = index * 2 + 1
      if (next + 1 < this.nodes.length && compare(this.nodes[next + 1], this.nodes[next]) < 0) next++
      if (compare(last, this.nodes[next]) <= 0) break
      this.nodes[index] = this.nodes[next]
      index = next
    }
    this.nodes[index] = last
    return first
  }
}

function key(point: Point) {
  return `${point.x},${point.y}`
}

/** Returns steps after start, an empty route when already there, or null if unreachable. */
export function findPath(start: Point, goal: Point, walkable: Walkable): Point[] | null {
  return findPathToAny(start, [goal], walkable)
}

export function findPathToAny(start: Point, goals: readonly Point[], walkable: Walkable): Point[] | null {
  const validGoals = goals.filter(goal => walkable(goal))
  if (!walkable(start) || validGoals.length === 0) return null
  const heuristic = (point: Point) => Math.min(...validGoals.map(goal => distance(point, goal)))
  const frontier = new Frontier()
  const best = new Map([[key(start), 0]])
  frontier.push({ point: start, steps: 0, estimate: heuristic(start) })

  for (let current = frontier.pop(); current; current = frontier.pop()) {
    if (best.get(key(current.point)) !== current.steps) continue
    const pointReached = current.point
    if (validGoals.some(goal => samePoint(pointReached, goal))) {
      const route: Point[] = []
      for (let node: SearchNode | undefined = current; node?.parent; node = node.parent) route.push(node.point)
      return route.reverse()
    }
    for (const point of neighbors(current.point, walkable)) {
      const steps = current.steps + 1
      const id = key(point)
      if ((best.get(id) ?? Infinity) <= steps) continue
      best.set(id, steps)
      frontier.push({ point, steps, estimate: steps + heuristic(point), parent: current })
    }
  }
  return null
}
