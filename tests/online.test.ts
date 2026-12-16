import { addToBag, bagSlots } from '../server/src/bag.js'
import { neighbors, lineClear } from '../shared/src/path.js'
import { FLOORS } from '../shared/src/floors.js'
import { GroundWalk } from '../client/src/ground-walk.js'
import { emptyEquipment } from '../shared/src/gear.js'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import WebSocket from 'ws'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startServer } from '../server/src/server.js'
import type { Progress } from '../server/src/progress.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { DEFAULT_AUTO } from '../shared/src/auto.js'
import { ITEMS, MAP_COMBAT, monsterStats } from '../shared/src/content.js'
import { maxHp, levelGrowth } from '../shared/src/stats.js'
import { distance, floorEntrance, isMonsterWalkable, MAPS, MERCHANT, SPAWN } from '../shared/src/map.js'
import { MAX_MESSAGE_BYTES, MAX_MESSAGES_PER_SECOND } from '../shared/src/protocol.js'
import type { ClientMessage, ServerMessage } from '../shared/src/protocol.js'

const tokens = new Map<string, string>()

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

  async request(message: ClientMessage) {
    const offset = this.messages.length
    this.send(message)
    return eventually(() => this.messages.slice(offset).find(m => ['roster', 'error', 'signedOut', 'welcome'].includes(m.type)), message.type)
  }

  async join(name: string, job: 'keeper' | 'weaver' = 'keeper',
    allocation = { strength: 3, agility: 2, vitality: 3, magic: 2, mana: 2 }) {
    await once(this.socket, 'open')
    const id = name.toLowerCase()
    const token = tokens.get(id)
    const roster = await this.request(token ? { type: 'resume', token } : { type: 'register', id, password: '1' })
    if (roster.type !== 'roster') throw new Error('봇 로그인 실패')
    if (roster.token) tokens.set(id, roster.token)
    if (!roster.characters.some(c => c.name.toLowerCase() === id)) {
      const created = await this.request({ type: 'createCharacter', name, job, allocation })
      if (created.type !== 'roster') throw new Error('봇 캐릭터 생성 실패')
    }
    this.send({ type: 'enter', name })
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
    tokens.clear()
    await mkdir('.scratch', { recursive: true })
    dataDir = await mkdtemp(resolve('.scratch/integration-'))
    server = await startServer({ port: 0, dataDir, random: () => .2 })
  })

  afterEach(async () => {
    await server?.close()
    if (dataDir) await rm(dataDir, { force: true, recursive: true })
  })

  async function seed(name: string, progress: Progress) {
    const bot = await new Bot(server.port).join(name, progress.job)
    await bot.close()
    new ProgressStore(dataDir).write({ name, owner: name.toLowerCase(), slot: 0 }, progress)
  }

  it('실거미 중독과 틱, 해독 후 면역, 벨트 용량 거절과 재접속을 확인한다', async () => {
    const name = '독사냥꾼'
    const p = freshProgress()
    p.level = 32
    p.hp = maxHp(p.level)
    p.map = 'hollow'
    const spiderAt = MAP_COMBAT.hollow.spawns.find(s => s.kind === 'silkSpider')!.at
    p.tile = neighbors(spiderAt, t => isMonsterWalkable(t, 'hollow'))[0]
    addToBag(p, 'hideBelt')
    addToBag(p, 'antidoteCharm')
    p.equipped.belt = 1
    while (bagSlots(p) < 43) addToBag(p, 'robe')
    await seed(name, p)
    const bot = await new Bot(server.port).join(name)
    const poisoned = await bot.until(s => !!s.self.buffs.poison, '실거미 독 적중')
    const spider = poisoned.monsters.find(m => m.kind === 'silkSpider')!
    expect(bot.snapshots.some(s => s.events.some(e => e.kind === 'hit' && e.attacker === spider.id && e.target === bot.id))).toBe(true)
    await bot.until(s => s.events.some(e => e.kind === 'hit' && e.poison && e.target === bot.id), '독 틱')
    bot.send({ type: 'equip', gearId: 2 })
    const cured = await bot.until(s => s.self.poisonResist === 1 && !s.self.buffs.poison, '해독 목걸이 착용')
    await bot.until(s => s.events.some(e => e.kind === 'hit' && e.attacker === spider.id && e.damage > 0)
      && s.tick > cured.tick && !s.self.buffs.poison, '면역 후 같은 독 공격')
    bot.send({ type: 'equip', gearId: 1 })
    await eventually(() => bot.messages.find(m => m.type === 'notice' && m.text.includes('가방이 가득')), '벨트 해제 거절')
    await bot.close()
    const back = await new Bot(server.port).join(name)
    expect(back.state!.self).toMatchObject({ bagCapacity: 44, bagSlots: 42, equipped: { belt: 1, necklace: 2 }, poisonResist: 1 })
    await back.close()
  }, 15000)

  it('6층 해골 기사에 대한 은도끼 추가 피해를 같은 공속·큰 몹 공격력의 흑철 대검과 대조한다', async () => {
    const p = freshProgress()
    p.level = 34
    p.hp = maxHp(p.level)
    p.map = 'grotto6'
    const at = MAP_COMBAT[p.map].spawns.find(s => s.kind === 'skeletonKnight')!.at
    p.tile = neighbors(at, t => isMonsterWalkable(t, p.map))[0]
    addToBag(p, 'basaltBrand')
    addToBag(p, 'silverAxe')
    p.equipped.weapon = 1
    await seed('은도끼검사', p)
    const bot = await new Bot(server.port).join('은도끼검사')
    const target = bot.state!.monsters.find(m => m.kind === 'skeletonKnight')!
    const damage = (s: State) => s.events.flatMap(e => e.kind === 'hit' && e.attacker === bot.id && e.target === target.id ? [e.damage] : [])[0]
    bot.send({ type: 'attack', id: target.id })
    const base = await bot.until(s => !!damage(s), '대검 적중')
    bot.send({ type: 'equip', gearId: 2 })
    const silver = await bot.until(s => s.self.equipped.weapon === 2 && !!damage(s), '은도끼 적중')
    expect(silver.self.attackBySize.large).toBe(base.self.attackBySize.large)
    expect(damage(silver)).toBe(Math.round(damage(base) * 1.2))
    await bot.close()
  }, 10000)

  it('4층 술사의 원거리 마법탄은 같은 방어에서 MR로 경감된다', async () => {
    const p = freshProgress()
    p.map = 'grotto4'
    const at = MAP_COMBAT[p.map].spawns.find(s => s.kind === 'darkCaster')!.at
    const walk = (t: typeof at) => isMonsterWalkable(t, p.map)
    p.tile = [{ x: at.x - 3, y: at.y }, { x: at.x, y: at.y + 3 }, { x: at.x + 3, y: at.y }]
      .find(t => walk(t) && lineClear(at, t, walk))!
    p.level = 12
    p.hp = maxHp(p.level)
    addToBag(p, 'guardEarring')
    addToBag(p, 'guardRing')
    p.equipped.earring = 1
    await seed('마법방어', p)
    const bot = await new Bot(server.port).join('마법방어')
    const bolt = (s: State) => s.events.find(e => e.kind === 'skill' && e.skill === 'darkBolt' && e.target === bot.id)
    const damage = (s: State) => {
      const cast = bolt(s)
      return s.events.flatMap(e => cast?.kind === 'skill' && e.kind === 'hit' && e.attacker === cast.caster && e.target === bot.id ? [e.damage] : [])[0]
    }
    const base = await bot.until(s => !!damage(s), '원거리 마법탄')
    const cast = bolt(base)!
    expect(cast.kind === 'skill' && distance(cast.from, cast.at)).toBeGreaterThan(1)
    bot.send({ type: 'equip', gearId: 1 })
    bot.send({ type: 'equip', gearId: 2 })
    const reduced = await bot.until(s => s.self.mr > 0 && !!damage(s), 'MR 적용 마법탄')
    expect(reduced.self.defense).toBe(base.self.defense)
    expect(damage(reduced)).toBe(Math.round(damage(base) * .85))
    await bot.close()
  }, 10000)

  it('기동 시 옛 저장을 격리하고 새 계정이 같은 이름으로 처음부터 시작한다', async () => {
    await server.close()
    const name = '옛저장'
    const file = createHash('sha256').update(name).digest('hex') + '.json'
    const old = JSON.stringify({ ...freshProgress(), level: 37, gold: 750 })
    await writeFile(resolve(dataDir, file), old)
    server = await startServer({ port: 0, dataDir })
    expect(await readFile(resolve(dataDir, 'legacy', file), 'utf8')).toBe(old)
    const bot = await new Bot(server.port).join(name)
    expect(bot.player().level).toBe(1)
    expect(bot.state!.self.gold).toBe(0)
    expect(JSON.parse(await readFile(resolve(dataDir, file), 'utf8'))).toMatchObject({ name, owner: name })
  })

  it('한 계정 두 캐릭터의 사냥·교체·토큰 재접속과 소유권·로그아웃을 서버가 판정한다', async () => {
    const guest = new Bot(server.port)
    await once(guest.socket, 'open')
    guest.socket.send(JSON.stringify({ type: 'join', name: '첫여행자' }))
    expect((await guest.request({ type: 'enter', name: '첫여행자' })).type).toBe('signedOut')
    expect(guest.id).toBe('')
    const first = await new Bot(server.port).join('첫여행자')
    first.send({ type: 'attack', id: first.state!.monsters.find(m => m.kind === 'mossling')!.id })
    const won = await first.until(s => s.self.xp > 0, '첫 캐릭터 사냥', 15000)
    first.send({ type: 'autoToggle' })
    await first.until(s => !!s.self.auto.action, '자동사냥 켜기')
    expect((await first.request({ type: 'leave' })).type).toBe('roster')
    const roster = await first.request({ type: 'createCharacter', name: '둘째여행자', job: 'weaver', allocation: { strength: 2, vitality: 2, agility: 2, magic: 3, mana: 3 } })
    if (roster.type !== 'roster') throw new Error('둘째 캐릭터 생성 실패')
    expect(roster.characters.map(c => c.name)).toEqual(['첫여행자', '둘째여행자'])
    await first.request({ type: 'enter', name: '둘째여행자' })
    await first.until(s => s.players.some(p => p.id === first.id && p.job === 'weaver') && s.online === 1, '같은 연결에서 교체')
    expect(first.state!.self.xp).toBe(0)
    const intruder = await new Bot(server.port).join('다른손님')
    await intruder.request({ type: 'leave' })
    const denied = await intruder.request({ type: 'enter', name: '둘째여행자' })
    expect(denied).toMatchObject({ type: 'error', text: expect.stringContaining('이 계정') })
    const token = tokens.get('첫여행자')!
    await guest.request({ type: 'resume', token })
    const replaced = once(first.socket, 'close')
    await guest.request({ type: 'enter', name: '둘째여행자' })
    expect((await replaced)[0]).toBe(4001)
    await guest.request({ type: 'leave' })
    await guest.request({ type: 'enter', name: '첫여행자' })
    await guest.until(s => s.players.some(p => p.id === guest.id && p.name === '첫여행자'), '첫 캐릭터 복귀')
    expect(guest.state!.self.xp).toBe(won.self.xp)
    expect(guest.state!.self.auto.action).toBeNull()
    expect((await guest.request({ type: 'logout' })).type).toBe('signedOut')
    expect((await guest.request({ type: 'resume', token })).type).toBe('signedOut')
  }, 25000)

  it('로그인 실패를 연결이 바뀌어도 같은 IP에 합산한다', async () => {
    const first = await new Bot(server.port).join('로그인손님')
    await first.request({ type: 'logout' })
    for (let i = 0; i < 10; i++) {
      const reply = await first.request({ type: 'login', id: '로그인손님', password: '오답' })
      expect(reply).toMatchObject({ type: 'error', text: expect.stringContaining('틀렸습니다') })
    }
    const second = new Bot(server.port)
    await once(second.socket, 'open')
    expect(await second.request({ type: 'login', id: '로그인손님', password: '1' }))
      .toMatchObject({ type: 'error', text: expect.stringContaining('1분') })
  })

  it('누른 방향의 목표가 바뀌어도 실제 이동 틱이 이어지고 같은 연결로 마지막 칸에 도착한다', async () => {
    const bot = await new Bot(server.port).join('길따라')
    const walk = new GroundWalk()
    const start = performance.now()
    const sent: number[] = []
    walk.press({ x: 36, y: 32 })
    while (performance.now() - start < 1700) {
      const now = performance.now() - start
      const goal = { x: 36 + Math.floor(now / 250), y: 32 }
      const next = walk.sample(now, goal)
      if (next) {
        bot.send({ type: 'move', ...next })
        sent.push(next.x)
      }
      await new Promise(done => setTimeout(done, 16))
    }
    walk.release()
    expect(sent.length).toBeGreaterThanOrEqual(6)
    const last = sent.at(-1)!
    await bot.until(s => bot.player(s).x === last && bot.player(s).y === 32, '마지막 목표 도착')
    const steps = bot.snapshots.map(s => bot.player(s)).filter(p => p.x > SPAWN.x && p.x < last)
    expect(steps.length).toBeGreaterThan(12)
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i].x).toBeGreaterThan(steps[i - 1].x)
      expect(steps[i].y).toBe(32)
    }
    expect(bot.socket.readyState).toBe(WebSocket.OPEN)
  }, 10000)

  it('두 봇이 서로 보고 사냥한 뒤 다른 봇이 줍고 서버 재시작 후 이어서 한다', async () => {
    const [hunter, picker] = await Promise.all([
      new Bot(server.port).join('들불검객'),
      new Bot(server.port).join('마을상인'),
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
      .toEqual({ type: 'chat', name: '마을상인', text: chat })

    const hunterXp = hunter.state!.self.xp
    await picker.close()
    await hunter.close()
    await server.close()
    server = await startServer({ port: 0, dataDir })
    const [returned, returnedHunter] = await Promise.all([
      new Bot(server.port).join('마을상인'),
      new Bot(server.port).join('들불검객'),
    ])
    expect(returned.state!.self.inventory).toEqual(rich.self.inventory)
    expect(returned.state!.self.gold).toBe(gold.amount)
    expect(returned.state!.players.find(player => player.id === returned.id)).toMatchObject({ x: tile.x, y: tile.y })
    expect(returnedHunter.state!.self.xp).toBe(hunterXp)
  }, 30_000)

  it('새 마법사가 책을 사서 익혀 퀵바로 처치하고 같은 맵에서 이펙트를 공유하며 재접속한다', async () => {
    const mage = await new Bot(server.port).join('마법손님', 'weaver')
    const observer = await new Bot(server.port).join('마을목격자')
    const store = new ProgressStore(dataDir)
    await seed('동굴목격자', { ...freshProgress(), map: 'hollow', tile: { x: 5, y: 7 } })
    const remote = await new Bot(server.port).join('동굴목격자')
    expect(mage.player()).toMatchObject({ job: 'weaver', maxHp: 50 })
    mage.send({ type: 'shopOpen' })
    await mage.until(s => s.self.shop, '상점 열기')
    mage.send({ type: 'buy', item: 'book_spindle' })
    await mage.until(s => s.self.inventory.book_spindle === 1, '첫 마법서 구매')
    mage.send({ type: 'use', item: 'book_spindle' })
    mage.send({ type: 'quickBind', item: 'spindle', slot: 9 })
    await mage.until(s => s.self.quickbar[9] === 'spindle', '익힌 스킬 등록')
    mage.send({ type: 'move', x: 39, y: 32 })
    const arrived = await mage.until(s => mage.player(s).x === 39 && mage.player(s).y === 32, '사냥터 도착')
    const mob = arrived.monsters.filter(m => m.kind === 'mossling')
      .sort((a, b) => distance(a, mage.player()) - distance(b, mage.player()))[0]
    const cast = () => mage.send({ type: 'quickUse', slot: 9, id: mob.id })
    cast()
    await mage.until(s => !!s.self.cooldowns.spindle, '첫 발 명중')
    // 기본 지급 지팡이 덕에 첫 발로 쓰러질 수도 있으니 처치는 지금까지 받은 모든 스냅샷에서 찾는다.
    const killed = () => mage.snapshots.some(s => s.events.some(e => e.kind === 'death' && e.target === mob.id))
    await mage.until(s => killed() || !s.self.cooldowns.spindle, '재사용 준비')
    if (!killed()) cast()
    const won = await mage.until(() => killed(), '스킬로 처치')
    expect(mage.snapshots.flatMap(s => s.events)).toContainEqual(expect.objectContaining({ kind: 'skill', skill: 'spindle', caster: mage.id, target: mob.id }))
    expect(won.self.xp).toBeGreaterThan(0)
    const seen = observer.snapshots.flatMap(s => s.events)
    expect(seen).toContainEqual(expect.objectContaining({ kind: 'skill', skill: 'spindle', caster: mage.id }))
    expect(remote.snapshots.flatMap(s => s.events).some(e => e.kind === 'skill' && e.caster === mage.id)).toBe(false)

    const settings = { ...DEFAULT_AUTO, priority: ['spindle' as const], mpFloor: 0 }
    mage.send({ type: 'autoSettings', settings })
    mage.send({ type: 'autoToggle' })
    await mage.until(s => !!s.self.auto.action && s.events.some(e => e.kind === 'skill' && e.skill === 'spindle' && e.caster === mage.id),
      '마법사 자동 공격 스킬')
    await mage.close()
    const saved = store.read('마법손님')
    const back = await new Bot(server.port).join('마법손님')
    expect(back.player().job).toBe('weaver')
    expect(back.state!.self).toMatchObject({ skills: ['spindle'], mp: saved.mp, quickbar: saved.quickbar,
      auto: { action: null, settings } })
    expect(back.state!.self.cooldowns.spindle).toBeGreaterThan(0)
  }, 25_000)

  it('마력석과 책을 산 마법사의 실제 걸음이 빨라지고 두 직업의 변신·사냥·저장이 동기화된다', async () => {
    const store = new ProgressStore(dataDir)
    const name = '변신마법사'
    await seed(name, { ...freshProgress('weaver'), level: 35, tile: MERCHANT, gold: 400 })
    await seed('늑대기사', { ...freshProgress(), level: 20, tile: { x: 40, y: 32 },
      inventory: { morphScroll: 1 }, gear: [{ id: 1, item: 'basaltBrand', level: 6 }],
      equipped: { ...emptyEquipment(), weapon: 1, armor: null }, nextGearId: 2 })
    const [mage, knight] = await Promise.all([new Bot(server.port).join(name), new Bot(server.port).join('늑대기사')])
    mage.send({ type: 'shopOpen' })
    await mage.until(s => s.self.shop, '상점')
    for (const item of ['manaStone', 'book_haste', 'morphScroll'] as const) mage.send({ type: 'buy', item })
    await mage.until(s => s.self.inventory.morphScroll === 1, '책·재료·주문서 구매')
    mage.send({ type: 'use', item: 'book_haste' })
    mage.send({ type: 'quickBind', item: 'haste', slot: 1 })
    mage.send({ type: 'quickBind', item: 'morphScroll', slot: 2 })
    await mage.until(s => s.self.quickbar[1] === 'haste', '가속 등록')
    const walk = async (x: number) => {
      mage.send({ type: 'move', x, y: 32 })
      return mage.until(s => mage.player(s).x === x && mage.player(s).y === 32, '직선 이동')
    }
    const stride = async (end: number) => {
      const start = mage.state!.tick
      await walk(end)
      const middle = mage.snapshots.filter(s => s.tick > start && mage.player(s).x > 28 && mage.player(s).x < 34)
      const a = middle[0], b = middle.at(-1)!
      expect(middle.length).toBeGreaterThan(7)
      return 100 * (b.tick - a.tick) / Math.abs(mage.player(b).x - mage.player(a).x)
    }
    await walk(27)
    const normal = await stride(35)
    mage.send({ type: 'quickUse', slot: 1 })
    const buffed = await mage.until(s => !!s.self.buffs.spark, '가속 발동')
    expect(buffed.self.inventory.manaStone).toBeUndefined()
    const fast = await stride(27)
    expect(normal).toBeCloseTo(250, -1)
    expect(normal / fast).toBeCloseTo(1.15, 1)

    mage.send({ type: 'quickUse', slot: 2 })
    await eventually(() => mage.messages.find(m => m.type === 'chooseMorph'), '첫 퀵바 선택창')
    mage.send({ type: 'morph', form: 'fireMage' })
    knight.send({ type: 'morph', form: 'wolf' })
    await knight.until(s => s.players.some(p => p.id === mage.id && p.morph === 'fireMage'), '마법사의 모습 수신')
    await mage.until(s => s.players.some(p => p.id === knight.id && p.morph === 'wolf' && !p.weapon), '기사의 모습 수신')
    expect(mage.snapshots.flatMap(s => s.events)).toContainEqual(expect.objectContaining({ kind: 'morph', target: knight.id }))
    expect(knight.state!.self.equipped.weapon).toBe(1)
    const nearest = knight.state!.monsters.filter(m => m.kind === 'mossling')
      .sort((a, b) => distance(a, knight.player()) - distance(b, knight.player()))[0]
    knight.send({ type: 'attack', id: nearest.id })
    await knight.until(s => s.events.some(e => e.kind === 'death' && e.target === nearest.id), '발톱 공격으로 처치')
    await mage.close()
    const saved = store.read(name)
    expect(saved.morphRemainingMs).toBeGreaterThan(1_780_000)
    await new Promise(done => setTimeout(done, 600))
    const back = await new Bot(server.port).join(name)
    expect(back.player().morph).toBe('fireMage')
    expect(back.state!.self.lastMorph).toBe('fireMage')
    expect(saved.morphRemainingMs - back.state!.self.morphRemainingMs).toBeGreaterThanOrEqual(0)
    expect(saved.morphRemainingMs - back.state!.self.morphRemainingMs).toBeLessThan(300)
    back.send({ type: 'cancelMorph' })
    await knight.until(s => s.players.some(p => p.id === back.id && p.morph === null), '변신 해제 공유')
    expect(knight.snapshots.flatMap(s => s.events)).toContainEqual(expect.objectContaining({ kind: 'morph', target: back.id }))
  }, 25_000)

  it('자동 봇이 짧게 남은 2단과 마지막 모습을 실제 소모품으로 연장한다', async () => {
    await seed('유지마법사', { ...freshProgress('weaver'), level: 15, skills: ['haste'], lastMorph: 'skeleton',
      morph: 'skeleton', morphRemainingMs: 850, buffs: { spark: 850 }, inventory: { morphScroll: 1, manaStone: 1 } })
    const bot = await new Bot(server.port).join('유지마법사')
    bot.send({ type: 'autoSettings', settings: { ...DEFAULT_AUTO, maintainMorph: true } })
    bot.send({ type: 'autoToggle' })
    const renewed = await bot.until(s => s.self.morphRemainingMs > 1_790_000 && (s.self.buffs.spark ?? 0) > 295_000,
      '마지막 모습과 재료 스킬 유지')
    expect(renewed.self.inventory).toEqual({})
    expect(renewed.self.auto.action).not.toBeNull()
    expect(bot.player().morph).toBe('skeleton')
  })

  it('마법사의 범위 스킬 한 번에 여러 몬스터의 HP가 줄어든다', async () => {
    await seed('불꽃술사', { ...freshProgress('weaver'), level: 24, tile: { x: 43, y: 32 }, skills: ['scatter'] })
    const bot = await new Bot(server.port).join('불꽃술사')
    bot.send({ type: 'quickBind', slot: 1, item: 'scatter' })
    bot.send({ type: 'quickUse', slot: 1, id: bot.state!.monsters[0].id })
    const state = await bot.until(s => s.events.some(e => e.kind === 'skill' && e.skill === 'scatter'), '화염 폭발 시전')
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
    replacement.socket.send(JSON.stringify({ type: 'move', x: MAPS.field.size, y: 32 }))
    replacement.socket.send(JSON.stringify({ type: 'move', x: 31.5, y: 32 }))
    replacement.send({ type: 'move', x: 36, y: 31 }) // wall
    replacement.send({ type: 'attack', id: replacement.id })
    replacement.send({ type: 'pickup', id: 'd99999' })
    const baseline = replacement.state!.tick
    const state = await replacement.until(next => next.tick >= baseline + 3, '잘못된 입력 이후')
    expect(state.players[0]).toMatchObject({ ...SPAWN, hp: 64 })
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

  it('상점 구매로 모든 부위를 채우고 투구 강화와 양손 반지를 재접속 후 유지한다', async () => {
    const name = '장비시험객'
    await seed(name, { ...freshProgress(), gold: 500, tile: { x: MERCHANT.x - 1, y: MERCHANT.y } })
    const bot = await new Bot(server.port).join(name)
    bot.send({ type: 'shopOpen' })
    await bot.until(s => s.self.shop, '상점 열기')
    const items = ['bronzeSplinter', 'leatherHelm', 'pineVest', 'leatherGloves', 'leatherGreaves', 'leatherBoots',
      'hideBelt', 'copperNecklace', 'copperEarring', 'strengthRing', 'strengthRing', 'buckler', 'redEarring'] as const
    await new Promise(resolve => setTimeout(resolve, 1050))
    for (const item of items) bot.send({ type: 'buy', item })
    bot.send({ type: 'buy', item: 'coatScript' })
    const bought = await bot.until(s => s.self.gear.length === 13 && s.self.inventory.coatScript === 1, '장비와 주문서 구매')
    // Leave room in the rolling packet limit between the two batches.
    await new Promise(resolve => setTimeout(resolve, 1050))
    for (const piece of bought.self.gear) bot.send({ type: 'equip', gearId: piece.id })
    const worn = await bot.until(s => Object.values(s.self.equipped).every(id => id !== null), '전 부위 착용')
    expect(new Set(Object.values(worn.self.equipped)).size).toBe(13)
    expect(worn.self).toMatchObject({ defense: 7, stats: { strength: 8 }, attack: 17, maxHp: 59, maxMp: 32 })
    const helm = worn.self.equipped.helm!
    bot.send({ type: 'enhance', gearId: helm, scroll: 'coatScript', level: 0, confirmRisk: false })
    const upgraded = await bot.until(s => s.self.defense === 8, '투구 안전 강화')
    await bot.close()
    await server.close()
    server = await startServer({ port: 0, dataDir })
    const back = await new Bot(server.port).join(name)
    expect(back.state!.self.equipped).toEqual(worn.self.equipped)
    expect(back.state!.self.gear).toEqual(upgraded.self.gear)
    expect(back.state!.self).toMatchObject({ defense: 8, stats: { strength: 8 } })
    expect(back.state!.self.inventory.coatScript).toBeUndefined()
    expect(back.player().helm).toBe('helm')
  }, 15000)

  it('구매·퀵바 사용·서버 이동 가속·귀환·강화 후 재접속해 진행을 이어간다', async () => {
    const name = '신속시험객'
    await seed(name, { ...freshProgress(), gold: 500 })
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
    const bought = await bot.until(state => state.self.inventory.homeSeal === 1, '물약·귀환석 구매')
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

  it('서버 자동사냥으로 여러 마리를 잡고 금화를 주운 뒤 물약 사용과 귀환·직접 클릭 정지를 처리한다', async () => {
    const name = '자동숲검객'
    const store = new ProgressStore(dataDir)
    await seed(name, { ...freshProgress(), level: 4, hp: maxHp(4),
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
    const healed = await bot.until(state => state.events.some(event => event.kind === 'heal' && event.target === bot.id), 'HP 감소 후 자동 물약')
    expect(healed.self.inventory.emberTonic).toBeUndefined()
    const casting = await bot.until(state => state.self.auto.action === 'return' && bot.player(state).casting, '물약 소진 후 자동 귀환')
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
    const name = '굴길조사단'
    await seed(name, { ...freshProgress(), level: 36, hp: maxHp(36), tile: MAPS.hollow.exits[0].arrival,
      gear: [{ id: 1, item: 'basaltMantle', level: 30 }], equipped: { ...emptyEquipment(), weapon: null, armor: 1 }, nextGearId: 2,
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
    expect(second.monsters.find(monster => monster.kind === 'vaultKnight')!.maxHp).toBe(monsterStats('vaultKnight', 'vault').hp)
    await explorer.close()
    const rejoined = await new Bot(server.port).join(name)
    expect(rejoined.state!.map).toBe('vault')
    rejoined.send({ type: 'use', item: 'homeSeal' })
    const returned = await rejoined.until(state => state.map === 'field', '던전에서 변방 마을로 귀환')
    expect(rejoined.player(returned)).toMatchObject(SPAWN)
    expect(returned.players.some(player => player.id === witness.id)).toBe(true)
    expect(returned.self.inventory.homeSeal).toBeUndefined()
  }, 35_000)

  it('상점 방패로 막고 단검·대검으로 새 몹 세 종을 사냥한 뒤 장비를 복원한다', async () => {
    await server.close()
    let seedValue = 712
    const random = () => ((seedValue = (Math.imul(seedValue, 1664525) + 1013904223) >>> 0) / 2 ** 32)
    server = await startServer({ port: 0, dataDir, random, lootRandom: () => .01 })
    const name = '방패사냥꾼'
    const p = freshProgress()
    await seed(name, { ...p, level: 24, hp: maxHp(24), tile: MERCHANT, gold: 100, inventory: { waystone1: 1 },
      gear: [{ id: 1, item: 'bronzeSplinter', level: 0 }, { id: 2, item: 'pineVest', level: 4 },
        { id: 3, item: 'duskBrand', level: 0 }], nextGearId: 4, equipped: { ...p.equipped, weapon: 1, armor: 2 } })
    const bot = await new Bot(server.port).join(name)
    bot.send({ type: 'shopOpen' })
    await bot.until(s => s.self.shop, '방패 상점')
    bot.send({ type: 'buy', item: 'buckler' })
    await bot.until(s => s.self.gold === 82 && s.self.gear.some(g => g.item === 'buckler'), '작은 방패 구매')
    bot.send({ type: 'equip', gearId: 4 })
    await bot.until(s => s.self.equipped.shield === 4 && s.self.block === .08, '방패 장착')
    bot.send({ type: 'use', item: 'waystone1' })
    await bot.until(s => s.map === 'hollow', '동굴 1층 이동', 10000)
    bot.send({ type: 'move', x: 9, y: 9 })
    await bot.until(s => s.events.some(e => e.kind === 'hit' && e.target === bot.id && e.blocked && e.damage === 0),
      '근접 공격 막기', 55000)
    for (const kind of ['silkSpider', 'caveBat', 'stoneBear'] as const) {
      if (kind === 'stoneBear') {
        bot.send({ type: 'equip', gearId: 3 })
        await bot.until(s => s.self.equipped.weapon === 3 && s.self.equipped.shield === null && s.self.block === 0, '방패 자동 해제')
      }
      const target = bot.state!.monsters.find(m => m.kind === kind)!
      expect(target.size).toBe(kind === 'stoneBear' ? 'large' : 'small')
      bot.send({ type: 'attack', id: target.id })
      const kill = await bot.until(s => s.events.some(e => e.kind === 'death' && e.target === target.id), kind + ' 처치', 15000)
      const at = kill.events.find(e => e.kind === 'death' && e.target === target.id)!.at
      expect(kill.drops.some(d => d.kind === 'gold' && d.x === at.x && d.y === at.y)).toBe(true)
      expect(kill.drops.some(d => d.kind === 'item' && d.x === at.x && d.y === at.y)).toBe(true)
    }
    const gear = bot.state!.self.gear
    await bot.close()
    const back = await new Bot(server.port).join(name)
    expect(back.state!.self).toMatchObject({ gear, equipped: { weapon: 3, shield: null } })
    back.send({ type: 'equip', gearId: 1 })
    back.send({ type: 'equip', gearId: 4 })
    await back.until(s => s.self.block === .08, '한손 무기로 방패 복원')
    await back.close()
    const final = await new Bot(server.port).join(name)
    expect(final.state!.self.equipped).toMatchObject({ weapon: 1, shield: 4 })
  }, 110000)

  it('이동석 구매부터 계단·4층 이동·보스 전리품·전체 알림·재접속까지 이어진다', async () => {
    await server.close()
    let lootSeed = 270
    server = await startServer({ port: 0, dataDir, random: () => .5,
      lootRandom: () => ((lootSeed = (Math.imul(lootSeed, 1664525) + 1013904223) >>> 0) / 2**32) })
    const name = '돌길여행자'
    const data = freshProgress()
    await seed(name, { ...data, level: 59, gold: 8, tile: { x: MERCHANT.x-1, y: MERCHANT.y },
      hp: maxHp(59), buffs: { wind: 120000, gleam: 120000 },
      gear: [{ id: 1, item: 'duskBrand', level: 8000 }, { id: 2, item: 'ashMail', level: 500 }],
      nextGearId: 3, equipped: { ...data.equipped, weapon: 1, armor: 2 } })
    const bot = await new Bot(server.port).join(name)
    const witness = await new Bot(server.port).join('마을목격자')
    bot.send({ type: 'shopOpen' })
    await bot.until(s => s.self.shop, '상점 열림')
    bot.send({ type: 'buy', item: 'waystone1' })
    await bot.until(s => s.self.gold === 0 && s.self.inventory.waystone1 === 1, '8금화 결제')
    bot.send({ type: 'use', item: 'waystone1' })
    const first = await bot.until(s => s.map === 'hollow', '1층 이동석')
    expect(bot.player(first)).toMatchObject(floorEntrance(FLOORS[0]))
    expect(first.self.inventory.waystone1).toBeUndefined()
    for (const f of FLOORS.slice(0,2)) {
      const down = MAPS[f.map].exits[1]
      bot.send({ type: 'move', ...down.at })
      await bot.until(s => s.map === down.to, down.name, 20000)
    }
    const moss = bot.state!.monsters.find(m => m.kind === 'flintMoss')!
    bot.send({ type: 'attack', id: moss.id })
    const third = await bot.until(s => s.drops.some(d => d.kind === 'item' && d.item === 'waystone4'), '시드 270 이동석 드랍')
    const stone = third.drops.find(d => d.kind === 'item' && d.item === 'waystone4')!
    bot.send({ type: 'pickup', id: stone.id })
    await bot.until(s => s.self.inventory.waystone4 === 1, '4층 이동석 줍기')
    bot.send({ type: 'quickBind', slot: 2, item: 'waystone4' })
    bot.send({ type: 'quickUse', slot: 2 })
    const fourth = await bot.until(s => s.map === 'grotto4', '4층 퀵바 이동')
    expect(bot.player(fourth)).toMatchObject(floorEntrance(FLOORS[3]))
    bot.send({ type: 'attack', id: fourth.monsters.find(m => m.kind === 'ribWarden')!.id })
    const end = await bot.until(s => s.drops.some(d => d.kind === 'item' && d.item === 'ribWand'), '시드 270 전용 지팡이', 22000)
    const trophy = end.drops.find(d => d.kind === 'item' && d.item === 'ribWand')!
    bot.send({ type: 'pickup', id: trophy.id })
    const saved = await bot.until(s => s.self.inventory.ribWand === 1, '전리품 획득')
    const announcement = (s: State) => s.announcements.filter(t => t.includes(name) && t.includes('갈비뼈 파수꾼'))
    expect(bot.snapshots.flatMap(announcement)).toHaveLength(1)
    expect(witness.snapshots.flatMap(announcement)).toHaveLength(1)
    expect(witness.snapshots.filter(s => s.tick >= first.tick).every(s =>
      s.players.every(p => p.id !== bot.id) && s.drops.length === 0 && s.events.every(e => e.target !== bot.id))).toBe(true)
    await bot.close()
    const rejoined = await new Bot(server.port).join(name)
    expect(rejoined.state!.map).toBe('grotto4')
    expect(rejoined.state!.self.gear).toEqual(saved.self.gear)
    expect(rejoined.state!.self.quickbar[2]).toBe('waystone4')
    expect(rejoined.state!.self.inventory.waystone4).toBeUndefined()
  }, 90000)

  it.each(['keeper', 'weaver'] as const)('%s 신규 봇이 사냥으로 성장해 배분·재접속·구매·무료 재분배한다', async job => {
    const name = job === 'keeper' ? '기사수련생' : '마법수련생'
    const stat = job === 'keeper' ? 'strength' : 'magic'
    const bot = await new Bot(server.port).join(name, job)
    const base = bot.state!.self.stats[stat]
    const initial = bot.state!.self
    const staffs = bot.state!.self.inventory.woodStaff ?? 0
    bot.send({ type: 'move', x: 40, y: 32 })
    await bot.until(s => bot.player(s).x === 40 && bot.player(s).y === 32, '숲 도착')
    bot.send({ type: 'autoSettings', settings: { ...DEFAULT_AUTO, pickup: 'gold', healHp: 80, radius: 6 } })
    bot.send({ type: 'autoToggle' })
    const earned = await bot.until(s => bot.player(s).level >= 2 && s.self.gold >= ITEMS.fineTonic.buy + ITEMS.woodStaff.buy,
      '사냥으로 레벨과 상점 비용 획득', 65_000)
    expect(earned.self.points).toBe(0)
    expect(earned.self.maxHp - initial.maxHp).toBe((bot.player(earned).level - 1) * levelGrowth(job, 'hp', initial.stats.vitality))
    bot.send({ type: 'shopOpen' })
    await bot.until(s => s.self.shop, '상인 도착')
    bot.send({ type: 'allocate', stat })
    bot.send({ type: 'buy', item: 'fineTonic' })
    bot.send({ type: 'buy', item: 'woodStaff' })
    const spent = await bot.until(s => s.self.stats[stat] === base && s.self.inventory.woodStaff === staffs + 1, '배분과 구매')
    expect(spent.self.inventory.fineTonic).toBe(1)
    await bot.close()
    const back = await new Bot(server.port).join(name)
    expect(back.state!.self).toMatchObject({ stats: spent.self.stats, points: spent.self.points, inventory: spent.self.inventory })
    back.send({ type: 'resetStats', cost: 0 })
    const reset = await back.until(s => s.self.points === 12, '무료 재분배')
    expect(reset.self).toMatchObject({ points: 12, gold: spent.self.gold })
  }, 85_000)

  it.each([2, 10])('생성 체력 +%i 기사가 경험치 물약으로 슬라임을 잡고 성장·버프 시간을 복원한다', async vitality => {
    const name = '물약기사' + vitality
    const allocation = { strength: 12 - vitality, vitality, agility: 0, magic: 0, mana: 0 }
    const bot = await new Bot(server.port).join(name, 'keeper', allocation)
    expect(bot.state!.self).toMatchObject({ allocated: allocation, points: 0 })
    const hp = bot.player().maxHp
    await bot.close()
    const store = new ProgressStore(dataDir)
    const data = store.read(name, name)
    store.write({ name, owner: name, slot: 0 }, { ...data, inventory: { experiencePotion: 1 }, tile: { x: 40, y: 32 } })
    const hunter = await new Bot(server.port).join(name)
    hunter.send({ type: 'quickBind', slot: 3, item: 'experiencePotion' })
    hunter.send({ type: 'quickUse', slot: 3 })
    await hunter.until(s => !!s.self.buffs.experience, '경험치 버프')
    hunter.send({ type: 'attack', id: hunter.state!.monsters[0].id })
    const won = await hunter.until(s => hunter.player(s).level === 2, '18 EXP 두 배로 레벨 2')
    expect(won.self).toMatchObject({ xp: 6, points: 0, maxHp: hp + (vitality === 2 ? 10 : 12) })
    await hunter.close()
    const remaining = store.read(name, name).buffs.experience!
    expect(remaining).toBeLessThan(600000)
    const back = await new Bot(server.port).join(name)
    expect(back.state!.self.buffs.experience).toBeGreaterThan(remaining - 1000)
    expect(back.state!.self.buffs.experience).toBeLessThanOrEqual(remaining)
  })

  it('10판의 42레벨 저장은 생성 12점과 성장 3점을 순서대로 배분하고 재접속한다', async () => {
    const name = '이전기사'
    await seed(name, freshProgress())
    const { creationPending, ...old } = freshProgress()
    const file = resolve(dataDir, createHash('sha256').update(name).digest('hex') + '.json')
    await writeFile(file, JSON.stringify({ ...old, name, owner: name, slot: 0, level: 42, allocated: { ...old.allocated, strength: 41 } }))
    const bot = await new Bot(server.port).join(name)
    expect(bot.state!.self).toMatchObject({ points: 15, creationPending: true, allocated: old.allocated })
    expect(bot.messages.some(m => m.type === 'welcome' && m.openStats)).toBe(true)
    for (let i = 0; i < 6; i++) bot.send({ type: 'allocate', stat: 'strength' })
    for (let i = 0; i < 6; i++) bot.send({ type: 'allocate', stat: 'vitality' })
    await bot.until(s => !s.self.creationPending && s.self.points === 3, '생성 보너스 배분')
    await bot.close()
    const back = await new Bot(server.port).join(name)
    expect(back.state!.self).toMatchObject({ creationPending: false, points: 3, stats: { strength: 12, vitality: 14 } })
    expect(back.messages.some(m => m.type === 'welcome' && m.openStats)).toBe(false)
  })

  it('4판 접속 안내를 한 번 보내고 무료 1회 뒤에는 열린 상점에서만 금화를 받는다', async () => {
    const name = '옛기사'
    const { allocated, freeReset, statNoticePending, creationPending, ...old } = freshProgress()
    const file = resolve(dataDir, createHash('sha256').update(name).digest('hex') + '.json')
    await seed(name, freshProgress())
    await writeFile(file, JSON.stringify({ name, owner: name, ...old, level: 15, gold: 800, tile: MERCHANT }))
    const first = await new Bot(server.port).join(name)
    const notices = (bot: Bot) => bot.messages.filter(m => m.type === 'welcome' && m.openStats)
    expect(notices(first)).toHaveLength(1)
    first.send({ type: 'allocate', stat: 'magic' })
    first.send({ type: 'resetStats', cost: 0 })
    await first.until(s => s.self.resetCost === 750 && s.self.points === 12, '이전 캐릭터의 무료 재분배')
    await first.close()
    const back = await new Bot(server.port).join(name)
    expect(notices(back)).toHaveLength(0)
    back.send({ type: 'allocate', stat: 'strength' })
    back.send({ type: 'shopOpen' })
    await back.until(s => s.self.shop && s.self.points === 11, '유료 재분배 준비')
    back.send({ type: 'resetStats', cost: 750 })
    await back.until(s => s.self.gold === 50 && s.self.points === 12 && !s.self.freeReset, '상인 유료 재분배')
  })
})
