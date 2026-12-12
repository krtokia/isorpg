import { describe, expect, it } from 'vitest'
import { isMonsterWalkable, isWalkable, SPAWN } from '../shared/src/map.js'
import type { Point } from '../shared/src/map.js'
import { MAP_COMBAT } from '../shared/src/content.js'
import { canStep, findPath, findPathToAny } from '../shared/src/path.js'

function grid(rows: string[]) {
  return ({ x, y }: Point) => rows[y]?.[x] === '.'
}

describe('8방향 A*', () => {
  it('벽을 우회하는 최단 경로를 찾는다', () => {
    const walkable = grid(['..#..', '..#..', '.....', '.....'])
    const start = { x: 0, y: 0 }
    const goal = { x: 4, y: 0 }
    const path = findPath(start, goal, walkable)!
    expect(path).toHaveLength(6)
    expect(path.at(-1)).toEqual(goal)
    expect(path.every((point, index) => canStep(path[index - 1] ?? start, point, walkable))).toBe(true)
  })

  it('인접한 직교 칸 중 하나라도 막혔으면 대각선 이동을 금지한다', () => {
    const start = { x: 0, y: 0 }
    const end = { x: 1, y: 1 }
    const walkable = grid(['.#', '..'])
    expect(canStep(start, end, walkable)).toBe(false)
    expect(findPath(start, end, walkable)).toEqual([{ x: 0, y: 1 }, end])
    expect(findPath(start, end, grid(['..', '..']))).toEqual([end])
  })

  it('도달 불가와 이미 도착을 구분하며 가장 가까운 후보를 고른다', () => {
    const walkable = grid(['..#.', '..#.'])
    const start = { x: 0, y: 0 }
    expect(findPath(start, { x: 3, y: 0 }, walkable)).toBeNull()
    expect(findPath(start, start, walkable)).toEqual([])
    expect(findPathToAny(start, [{ x: 3, y: 0 }, { x: 1, y: 1 }], walkable)).toEqual([{ x: 1, y: 1 }])
  })

  it('마을에서 몬스터 출현 지점까지 갈 수 있고 기사는 한 마리다', () => {
    for (const { at } of MAP_COMBAT.field.spawns) {
      expect(isMonsterWalkable(at)).toBe(true)
      expect(findPath(SPAWN, at, isWalkable)).not.toBeNull()
    }
    expect(isMonsterWalkable(SPAWN)).toBe(false)
    expect(MAP_COMBAT.field.spawns.filter(monster => monster.kind === 'cinderKnight')).toHaveLength(1)
  })
})
