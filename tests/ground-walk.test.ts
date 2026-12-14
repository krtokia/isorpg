import { expect, it } from 'vitest'
import { GroundWalk } from '../client/src/ground-walk.js'

it('누르고 끌면 바뀐 칸만 보내고, 어느 1초 구간에도 최대 5번 보낸다', () => {
  const walk = new GroundWalk()
  const origin = { x: 0, y: 1 }
  walk.press(origin)
  expect(walk.sample(0)).toEqual(origin)
  for (let now = 1; now < 550; now++) expect(walk.sample(now, { ...origin })).toBeUndefined()
  const sent = [0]
  for (let now = 550; now < 4100; now += 8) {
    const cursor = { x: Math.floor(now / 40), y: 1 }
    const next = walk.sample(now, cursor)
    if (!next) continue
    expect(next).toEqual(cursor)
    sent.push(now)
  }
  expect(sent.length).toBeGreaterThan(12)
  for (const now of sent) expect(sent.filter(t => t > now - 1000 && t <= now).length).toBeLessThanOrEqual(5)
})

it('손을 떼면 마지막 전송 칸에서 끝나고 빠른 두 번째 탭도 한 번만 전달한다', () => {
  const walk = new GroundWalk()
  const a = { x: 3, y: 4 }, b = { x: 3, y: 5 }
  walk.press(a)
  expect(walk.sample(0)).toEqual(a)
  expect(walk.sample(20, b)).toBeUndefined()
  walk.release()
  expect(walk.sample(250)).toBeUndefined()
  walk.press(b)
  expect(walk.sample(260)).toEqual(b)
  walk.release()
  walk.press(a)
  expect(walk.sample(320)).toBeUndefined()
  walk.release()
  expect(walk.sample(500)).toEqual(a)
  expect(walk.sample(750)).toBeUndefined()
  walk.press(b)
  walk.cancel()
  expect(walk.sample(800)).toBeUndefined()
})
