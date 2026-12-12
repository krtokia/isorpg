import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import WebSocket from 'ws'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startServer } from '../server/src/server.js'
import { SPAWN } from '../shared/src/map.js'
import { MAX_MESSAGE_BYTES, MAX_MESSAGES_PER_SECOND } from '../shared/src/protocol.js'
import type { ClientMessage, ServerMessage } from '../shared/src/protocol.js'

type State = Extract<ServerMessage, { type: 'state' }>

async function eventually<T>(read: () => T | undefined, label: string, timeout = 10_000): Promise<T> {
  const until = performance.now() + timeout
  do {
    const value = read()
    if (value !== undefined) return value
    await new Promise(ready => setTimeout(ready, 30))
  } while (performance.now() < until)
  throw new Error(`시간 초과: ${label}`)
}

class Bot {
  readonly socket: WebSocket
  id = ''
  state?: State
  messages: ServerMessage[] = []

  constructor(port: number) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
    this.socket.on('message', data => {
      const message = JSON.parse(data.toString()) as ServerMessage
      if (message.type === 'welcome') this.id = message.id
      if (message.type === 'state') this.state = message
      else this.messages.push(message)
    })
  }

  async join(name: string) {
    await once(this.socket, 'open')
    this.send({ type: 'join', name })
    await this.until(state => state.players.some(player => player.id === this.id), '첫 스냅샷')
    return this
  }

  send(message: ClientMessage) {
    this.socket.send(JSON.stringify(message))
  }

  until(predicate: (state: State) => boolean, label: string, timeout?: number) {
    return eventually(() => this.state && predicate(this.state) ? this.state : undefined, label, timeout)
  }

  async close() {
    if (this.socket.readyState === WebSocket.CLOSED) return
    const closed = once(this.socket, 'close')
    this.socket.close()
    await closed
  }
}

describe('실제 WebSocket 서버', () => {
  let dataDir: string
  let server: Awaited<ReturnType<typeof startServer>>

  beforeEach(async () => {
    await mkdir('.scratch', { recursive: true })
    dataDir = await mkdtemp(resolve('.scratch/integration-'))
    server = await startServer({ port: 0, dataDir })
  })

  afterEach(async () => {
    await server?.close()
    if (dataDir) await rm(dataDir, { force: true, recursive: true })
  })

  it('두 봇이 서로 보고 사냥한 뒤 다른 봇이 줍고 서버 재시작 후 이어서 한다', async () => {
    const [hunter, picker] = await Promise.all([
      new Bot(server.port).join('들불검객'),
      new Bot(server.port).join('솔등상인'),
    ])
    await hunter.until(state => state.players.some(player => player.id === picker.id), '사냥꾼이 상인 확인')
    await picker.until(state => state.players.some(player => player.id === hunter.id), '상인이 사냥꾼 확인')

    const monster = hunter.state!.monsters.find(candidate => candidate.kind === 'mossling')!
    hunter.send({ type: 'attack', id: monster.id })
    await hunter.until(state => state.players.some(player => player.id === hunter.id && player.x > SPAWN.x + 1), '서버 이동')
    const heal = setInterval(() => {
      const player = hunter.state?.players.find(candidate => candidate.id === hunter.id)
      if (player && player.hp < 25) hunter.send({ type: 'use', item: 'emberTonic' })
    }, 1100)
    let won: State
    try {
      won = await hunter.until(state => state.self.xp > 0 && state.drops.length >= 2, '첫 처치와 드랍', 15_000)
    } finally {
      clearInterval(heal)
    }
    const item = won.drops.find(drop => drop.kind === 'item')!
    const gold = won.drops.find(drop => drop.kind === 'gold')!
    if (item.kind !== 'item' || gold.kind !== 'gold') throw new Error('드랍 내용 오류')
    await picker.until(state => state.drops.some(drop => drop.id === item.id), '다른 클라이언트에서 드랍 관찰')
    const original = picker.state!.self.inventory[item.item] ?? 0
    picker.send({ type: 'pickup', id: item.id })
    const looted = await picker.until(state => state.self.inventory[item.item] === original + 1, '다른 플레이어의 아이템 줍기')
    expect(looted.drops.some(drop => drop.id === item.id)).toBe(false)
    picker.send({ type: 'pickup', id: gold.id })
    const rich = await picker.until(state => state.self.gold === gold.amount, '금화 줍기')
    const tile = rich.players.find(player => player.id === picker.id)!
    expect(tile.x).toBeGreaterThan(SPAWN.x)
    const chat = '<b>태그</b>'
    picker.send({ type: 'chat', text: chat })
    expect(await eventually(() => hunter.messages.find(message => message.type === 'chat'), '채팅 수신'))
      .toEqual({ type: 'chat', name: '솔등상인', text: chat })

    const hunterXp = hunter.state!.self.xp
    await picker.close()
    await hunter.close()
    await server.close()
    server = await startServer({ port: 0, dataDir })
    const [returned, returnedHunter] = await Promise.all([
      new Bot(server.port).join('솔등상인'),
      new Bot(server.port).join('들불검객'),
    ])
    expect(returned.state!.self.inventory).toEqual(rich.self.inventory)
    expect(returned.state!.self.gold).toBe(gold.amount)
    expect(returned.state!.players.find(player => player.id === returned.id)).toMatchObject({ x: tile.x, y: tile.y })
    expect(returnedHunter.state!.self.xp).toBe(hunterXp)
  }, 30_000)

  it('이름 충돌을 교체하고 잘못된 의도·크기·빈도 제한을 적용한다', async () => {
    const first = await new Bot(server.port).join('Cedar')
    const replacement = new Bot(server.port)
    const replaced = once(first.socket, 'close')
    await replacement.join('cedar')
    expect((await replaced)[0]).toBe(4001)
    expect(replacement.state!.players).toHaveLength(1)

    replacement.socket.send(JSON.stringify({ type: 'teleport', ...SPAWN, x: 55 }))
    replacement.socket.send(JSON.stringify({ type: 'move', x: 64, y: 32 }))
    replacement.socket.send(JSON.stringify({ type: 'move', x: 31.5, y: 32 }))
    replacement.send({ type: 'move', x: 36, y: 31 }) // wall
    replacement.send({ type: 'attack', id: replacement.id })
    replacement.send({ type: 'pickup', id: 'd99999' })
    const baseline = replacement.state!.tick
    const state = await replacement.until(next => next.tick >= baseline + 3, '잘못된 입력 이후')
    expect(state.players[0]).toMatchObject({ ...SPAWN, hp: 52 })
    expect(state.self.gold).toBe(0)

    const oversized = once(replacement.socket, 'close')
    replacement.socket.send('a'.repeat(MAX_MESSAGE_BYTES + 1))
    expect((await oversized)[0]).toBe(1009)
    const flooding = new Bot(server.port)
    await once(flooding.socket, 'open')
    const limited = once(flooding.socket, 'close')
    for (let index = 0; index <= MAX_MESSAGES_PER_SECOND; index++) flooding.socket.send('{}')
    expect((await limited)[0]).toBe(1008)
  }, 7000)
})
