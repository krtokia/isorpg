import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import WebSocket from 'ws'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startServer } from '../server/src/server.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { DEFAULT_AUTO } from '../shared/src/auto.js'
import { ITEMS, maxHp, monsterStats } from '../shared/src/content.js'
import { distance, MAPS, SPAWN } from '../shared/src/map.js'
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

  async join(name: string, job?: 'keeper' | 'weaver') {
    await once(this.socket, 'open')
    if (job) {
      this.send({ type: 'join', name, chooseJob: true })
      await eventually(() => this.messages.find(m => m.type === 'chooseJob'), '새 직업 선택 요청')
    }
    this.send({ type: 'join', name, job })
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
    server = await startServer({ port: 0, dataDir, random: () => .2 })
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

  it('새 술사가 책을 사서 익혀 퀵바로 처치하고 같은 맵에서 이펙트를 공유하며 재접속한다', async () => {
    const mage = await new Bot(server.port).join('재실손님', 'weaver')
    const observer = await new Bot(server.port).join('마을목격자')
    const store = new ProgressStore(dataDir)
    store.write('동굴목격자', { ...freshProgress(), map: 'hollow', tile: { x: 5, y: 7 } })
    const remote = await new Bot(server.port).join('동굴목격자')
    expect(mage.player()).toMatchObject({ job: 'weaver', maxHp: 38 })
    mage.send({ type: 'shopOpen' })
    await mage.until(s => s.self.shop, '상점 열기')
    mage.send({ type: 'buy', item: 'book_spindle' })
    await mage.until(s => s.self.inventory.book_spindle === 1, '첫 술법서 구매')
    mage.send({ type: 'use', item: 'book_spindle' })
    mage.send({ type: 'quickBind', item: 'spindle', slot: 9 })
    await mage.until(s => s.self.quickbar[9] === 'spindle', '익힌 기술 등록')
    mage.send({ type: 'move', x: 39, y: 32 })
    const arrived = await mage.until(s => mage.player(s).x === 39 && mage.player(s).y === 32, '사냥터 도착')
    const mob = arrived.monsters.filter(m => m.kind === 'mossling')
      .sort((a, b) => distance(a, mage.player()) - distance(b, mage.player()))[0]
    const cast = () => mage.send({ type: 'quickUse', slot: 9, id: mob.id })
    cast()
    await mage.until(s => !!s.self.cooldowns.spindle, '첫 발 명중')
    await mage.until(s => !s.self.cooldowns.spindle, '재사용 준비')
    cast()
    const won = await mage.until(s => s.events.some(e => e.kind === 'death' && e.target === mob.id), '기술로 처치')
    expect(won.events).toContainEqual(expect.objectContaining({ kind: 'skill', skill: 'spindle', caster: mage.id, target: mob.id }))
    expect(won.self.xp).toBeGreaterThan(0)
    const seen = observer.snapshots.flatMap(s => s.events)
    expect(seen).toContainEqual(expect.objectContaining({ kind: 'skill', skill: 'spindle', caster: mage.id }))
    expect(remote.snapshots.flatMap(s => s.events).some(e => e.kind === 'skill' && e.caster === mage.id)).toBe(false)

    const settings = { ...DEFAULT_AUTO, priority: ['spindle' as const], mpFloor: 0 }
    mage.send({ type: 'autoSettings', settings })
    mage.send({ type: 'autoToggle' })
    await mage.until(s => !!s.self.auto.action && s.events.some(e => e.kind === 'skill' && e.skill === 'spindle' && e.caster === mage.id),
      '술사 자동 공격 기술')
    await mage.close()
    const saved = store.read('재실손님')
    const back = await new Bot(server.port).join('재실손님')
    expect(back.player().job).toBe('weaver')
    expect(back.state!.self).toMatchObject({ skills: ['spindle'], mp: saved.mp, quickbar: saved.quickbar,
      auto: { action: null, settings } })
    expect(back.state!.self.cooldowns.spindle).toBeGreaterThan(0)
  }, 25_000)

  it('숯등지기의 범위 기술 한 번에 여러 몬스터의 HP가 줄어든다', async () => {
    const store = new ProgressStore(dataDir)
    store.write('화덕손님', { ...freshProgress(), level: 5, tile: { x: 43, y: 32 }, skills: ['kilnRing'] })
    const bot = await new Bot(server.port).join('화덕손님')
    bot.send({ type: 'quickBind', slot: 1, item: 'kilnRing' })
    bot.send({ type: 'quickUse', slot: 1 })
    const state = await bot.until(s => s.events.some(e => e.kind === 'skill' && e.skill === 'kilnRing'), '화덕두름 시전')
    const hits = state.events.filter(e => e.kind === 'hit' && e.attacker === bot.id)
    expect(new Set(hits.map(e => e.target)).size).toBeGreaterThanOrEqual(2)
    for (const hit of hits) {
      const m = state.monsters.find(m => m.id === hit.target)
      expect(!m || m.hp < m.maxHp).toBe(true)
    }
  })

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

  it('서버 자동사냥으로 여러 마리를 잡고 금화를 주운 뒤 약수 사용과 귀환·직접 클릭 정지를 처리한다', async () => {
    const name = '자동숲검객'
    const store = new ProgressStore(dataDir)
    store.write(name, { ...freshProgress(), level: 4, hp: maxHp(4),
      tile: { x: 40, y: 32 }, inventory: { emberTonic: 1, pinewind: 1, homeSeal: 1 } })
    const bot = await new Bot(server.port).join(name)
    const settings = { ...DEFAULT_AUTO, radius: 11, pickup: 'gold' as const, healHp: 1, returnHp: 1 }
    bot.send({ type: 'autoSettings', settings })
    bot.send({ type: 'autoToggle' })
    const hunting = await bot.until(state => state.self.auto.action === 'attack' && !!state.self.buffs.wind, '서버 공격 및 가속')
    await bot.until(state => state.self.gold >= 20, '두 마리 이상 처치 후 금화 줍기', 14_000)
    const kills = new Set(bot.snapshots.flatMap(state => state.events.filter(event => event.kind === 'death').map(event => event.target)))
    expect(kills.size).toBeGreaterThanOrEqual(2)
    expect(bot.state!.self.inventory.emberTonic).toBe(1)
    expect(bot.state!.drops.some(drop => drop.kind === 'item')).toBe(true)
    expect(hunting.self.inventory.pinewind).toBeUndefined()

    const emergency = { ...settings, healHp: 100, returnHp: 99 }
    bot.send({ type: 'autoSettings', settings: emergency })
    const healed = await bot.until(state => state.events.some(event => event.kind === 'heal' && event.target === bot.id), 'HP 감소 후 자동 약수')
    expect(healed.self.inventory.emberTonic).toBeUndefined()
    const casting = await bot.until(state => state.self.auto.action === 'return' && bot.player(state).casting, '약수 소진 후 자동 귀환')
    expect(casting.self.inventory.homeSeal).toBe(1)
    const returned = await bot.until(state => state.events.some(event => event.kind === 'return' && event.target === bot.id), '자동 귀환 완료')
    expect(bot.player(returned)).toMatchObject(SPAWN)
    expect(returned.self.auto.action).toBeNull()
    expect(returned.self.inventory.homeSeal).toBeUndefined()

    bot.send({ type: 'autoSettings', settings: { ...settings, haste: false } })
    bot.send({ type: 'autoToggle' })
    await bot.until(state => state.self.auto.action === 'search', '수동 정지 시험 시작')
    bot.send({ type: 'move', x: 32, y: 32 })
    await bot.until(state => state.self.auto.action === null && bot.player(state).x === 32 && bot.player(state).y === 32, '직접 클릭 후 정지 및 이동')
    bot.send({ type: 'autoToggle' })
    await bot.until(state => state.self.auto.action !== null, '연결 종료 전 자동 켜기')
    await bot.close()
    const saved = store.read(name)
    await new Promise(ready => setTimeout(ready, 1300))
    expect(store.read(name)).toEqual(saved)
    const rejoined = await new Bot(server.port).join(name)
    expect(rejoined.state!.self.auto).toMatchObject({ action: null, settings: { ...settings, haste: false } })
    expect(rejoined.player()).toMatchObject(saved.tile)
  }, 30_000)

  it('던전의 입구와 층별 계단을 이용하고, 맵별 스냅샷과 귀환을 확인한다', async () => {
    const store = new ProgressStore(dataDir)
    const name = '굴길조사단'
    store.write(name, { ...freshProgress(), level: 36, hp: maxHp(36), tile: MAPS.hollow.exits[0].arrival,
      gear: [{ id: 1, item: 'basaltMantle', level: 30 }], equipped: { weapon: null, armor: 1 }, nextGearId: 2,
      inventory: { emberTonic: 10, homeSeal: 1, pinewind: 1 }, })
    const [explorer, witness] = await Promise.all([
      new Bot(server.port).join(name), new Bot(server.port).join('숲길목격자'),
    ])
    await witness.until(state => state.players.some(player => player.id === explorer.id), '지상에서 같은 맵')
    const fieldIds = new Set(witness.state!.monsters.map(actor => actor.id))
    explorer.send({ type: 'move', ...MAPS.field.exits[0].at })
    const first = await explorer.until(state => state.map === 'hollow', '던전 1층 도착')
    expect(first.monsters.every(monster => !fieldIds.has(monster.id))).toBe(true)
    expect(first.players.map(player => player.id)).toEqual([explorer.id])
    expect(first.monsters.find(monster => monster.kind === 'sootMoss')!.maxHp).toBe(monsterStats('sootMoss', 'hollow').hp)
    await witness.until(state => !state.players.some(player => player.id === explorer.id), '지상에 있는 봇은 던전 봇을 수신하지 않음')
    expect(witness.state!.monsters.every(monster => fieldIds.has(monster.id))).toBe(true)

    explorer.send({ type: 'autoToggle' })
    await explorer.until(state => state.self.gold >= 20 && state.map === 'hollow', '던전 1층 자동 공격과 금화 줍기')
    const dungeonDrops = new Set(explorer.snapshots.flatMap(state => state.drops.map(drop => drop.id)))
    expect(dungeonDrops.size).toBeGreaterThan(0)
    expect(witness.snapshots.every(state => state.drops.every(drop => !dungeonDrops.has(drop.id)))).toBe(true)
    expect(witness.snapshots.every(state => state.events.every(event => event.target !== explorer.id))).toBe(true)
    explorer.send({ type: 'move', ...MAPS.hollow.exits[1].at })
    const second = await explorer.until(state => state.map === 'vault', '던전 2층 도착', 20_000)
    expect(second.self.auto.action).toBeNull()
    expect(second.drops).toEqual([])
    expect(second.monsters.find(monster => monster.kind === 'vaultKnight')!.maxHp).toBe(740)
    await explorer.close()
    const rejoined = await new Bot(server.port).join(name)
    expect(rejoined.state!.map).toBe('vault')
    rejoined.send({ type: 'use', item: 'homeSeal' })
    const returned = await rejoined.until(state => state.map === 'field', '던전에서 솔등 마을로 귀환')
    expect(rejoined.player(returned)).toMatchObject(SPAWN)
    expect(returned.players.some(player => player.id === witness.id)).toBe(true)
    expect(returned.self.inventory.homeSeal).toBeUndefined()
  }, 35_000)

})
