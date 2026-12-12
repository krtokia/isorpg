import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import WebSocket from 'ws'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startServer } from '../server/src/server.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { ITEMS } from '../shared/src/content.js'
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
  snapshots: State[] = []
  messages: ServerMessage[] = []

  constructor(port: number) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
    this.socket.on('message', data => {
      const message = JSON.parse(data.toString()) as ServerMessage
      if (message.type === 'welcome') this.id = message.id
      if (message.type === 'state') {
        this.state = message
        this.snapshots.push(message)
      }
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

  player(state = this.state!) {
    return state.players.find(player => player.id === this.id)!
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

  it('구매·퀵바 사용·서버 이동 가속·귀환·강화 후 재접속해 진행을 이어간다', async () => {
    const name = '솔바람시험객'
    const store = new ProgressStore(dataDir)
    store.write(name, { ...freshProgress(), gold: 500 })
    const bot = await new Bot(server.port).join(name)
    const witness = await new Bot(server.port).join('바람목격자')
    const shop = async () => {
      bot.send({ type: 'shopOpen' })
      await bot.until(state => state.self.shop, '상인에게 걸어가 상점 열기')
    }
    const walk = async (x: number) => {
      bot.send({ type: 'move', x, y: 32 })
      return bot.until(state => bot.player(state).x === x && bot.player(state).y === 32, `${x}번 칸 도착`)
    }
    const averageStep = (since: number, until: number) => {
      const interior = bot.snapshots.filter(state => state.tick > since && state.tick <= until
        && bot.player(state).x > 28 && bot.player(state).x < 34 && bot.player(state).y === 32)
      expect(interior.length).toBeGreaterThan(6)
      const first = interior[0]
      const last = interior.at(-1)!
      return (bot.player(last).x - bot.player(first).x) / (last.tick - first.tick)
    }

    await shop()
    bot.send({ type: 'buy', item: 'pinewind' })
    bot.send({ type: 'buy', item: 'flintPulse' })
    bot.send({ type: 'buy', item: 'homeSeal' })
    const bought = await bot.until(state => state.self.inventory.homeSeal === 1, '물약·귀환 주문서 구매')
    expect(bought.self.gold).toBe(500 - ITEMS.pinewind.buy - ITEMS.flintPulse.buy - ITEMS.homeSeal.buy)
    bot.send({ type: 'quickBind', slot: 1, item: 'pinewind' })
    bot.send({ type: 'quickBind', slot: 2, item: 'flintPulse' })
    bot.send({ type: 'quickBind', slot: 9, item: 'homeSeal' })
    await bot.until(state => state.self.quickbar[9] === 'homeSeal', '퀵바 배치')

    const baselineStart = await walk(27)
    const baselineEnd = await walk(35)
    const normal = averageStep(baselineStart.tick, baselineEnd.tick)
    expect(normal).toBeCloseTo(.4, 1)
    await walk(27)
    bot.send({ type: 'quickUse', slot: 1 })
    bot.send({ type: 'quickUse', slot: 2 })
    const acceleratedStart = await bot.until(state => !!state.self.buffs.wind && !!state.self.buffs.spark, '퀵바 가속 물약 사용')
    expect(acceleratedStart.self.inventory.pinewind).toBeUndefined()
    expect(acceleratedStart.self.inventory.flintPulse).toBeUndefined()
    await witness.until(state => state.players.some(player => player.id === bot.id && player.hasted), '다른 플레이어의 가속 표시')
    const acceleratedEnd = await walk(35)
    const faster = averageStep(acceleratedStart.tick, acceleratedEnd.tick)
    expect(faster / normal).toBeGreaterThan(1.22)
    expect(faster / normal).toBeLessThan(1.44)

    await walk(37)
    bot.send({ type: 'quickUse', slot: 9 })
    const casting = await bot.until(state => bot.player(state).casting, '귀환 시전 중')
    expect(casting.self.inventory.homeSeal).toBe(1)
    const returned = await bot.until(state => state.events.some(event => event.kind === 'return' && event.target === bot.id), '귀환 완료')
    expect(returned.tick - casting.tick).toBeGreaterThanOrEqual(6)
    expect(bot.player(returned)).toMatchObject(SPAWN)
    expect(returned.self.inventory.homeSeal).toBeUndefined()

    await shop()
    bot.send({ type: 'buy', item: 'bronzeSplinter' })
    bot.send({ type: 'buy', item: 'bladeScript' })
    const armed = await bot.until(state => state.self.gear.length === 1 && state.self.inventory.bladeScript === 1, '장비와 주문서 구매')
    const gear = armed.self.gear[0]
    bot.send({ type: 'equip', gearId: gear.id })
    bot.send({ type: 'use', item: 'bladeScript' })
    expect(await eventually(() => bot.messages.find(message => message.type === 'chooseEnhancement'), '강화 대상 선택 요청'))
      .toEqual({ type: 'chooseEnhancement', scroll: 'bladeScript' })
    bot.send({ type: 'enhance', scroll: 'bladeScript', gearId: gear.id, level: 0, confirmRisk: false })
    const enhanced = await bot.until(state => state.self.gear[0]?.level === 1, '무기 +1')
    expect(enhanced.self).toMatchObject({ equipped: { weapon: gear.id }, attack: 16 })
    expect(enhanced.self.inventory.bladeScript).toBeUndefined()

    await bot.close()
    await server.close()
    server = await startServer({ port: 0, dataDir })
    const rejoined = await new Bot(server.port).join(name)
    expect(rejoined.state!.self).toMatchObject({ quickbar: enhanced.self.quickbar, gear: enhanced.self.gear,
      equipped: enhanced.self.equipped, attack: 16 })
    for (const buff of ['wind', 'spark'] as const) {
      expect(rejoined.state!.self.buffs[buff]).toBeGreaterThan(enhanced.self.buffs[buff]! - 500)
    }
    expect(rejoined.player().hasted).toBe(true)
  }, 20_000)
})
