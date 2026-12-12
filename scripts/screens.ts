import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { startServer } from '../server/src/server.js'
import { distance, SPAWN } from '../shared/src/map.js'
import type { Point } from '../shared/src/map.js'
import type { DropView, MonsterView, ServerMessage } from '../shared/src/protocol.js'

type State = Extract<ServerMessage, { type: 'state' }>

async function waitFor<T>(read: () => T | undefined, label: string, timeout = 12_000): Promise<T> {
  const end = performance.now() + timeout
  do {
    const value = read()
    if (value !== undefined) return value
    await new Promise(ready => setTimeout(ready, 25))
  } while (performance.now() < end)
  throw new Error(`시간 초과: ${label}`)
}

class Traveler {
  id = ''
  state?: State
  private outbound = ''
  private samples: { state: State; at: number }[] = []

  constructor(readonly page: Page, private touch = false) {
    page.on('websocket', socket => {
      socket.on('framesent', frame => { this.outbound = frame.payload.toString() })
      socket.on('framereceived', frame => {
        const message = JSON.parse(frame.payload.toString()) as ServerMessage
        if (message.type === 'welcome') this.id = message.id
        if (message.type === 'state') {
          this.state = message
          this.samples.push({ state: message, at: performance.now() })
          if (this.samples.length > 16) this.samples.shift()
        }
      })
    })
  }

  async join(url: string, name: string) {
    await this.page.goto(url)
    await this.page.locator('#game canvas').waitFor()
    await this.page.getByLabel('여행자 이름').fill(name)
    await this.page.getByRole('button', { name: '변방에 들어가기' }).click()
    await this.page.locator('#interface').waitFor()
    await this.wait(state => state.players.some(player => player.id === this.id), '브라우저 접속')
    await this.page.waitForTimeout(320)
  }

  player(state = this.state!) {
    return state.players.find(player => player.id === this.id)!
  }

  wait(predicate: (state: State) => boolean, label: string, timeout?: number) {
    return waitFor(() => this.state && predicate(this.state) ? this.state : undefined, label, timeout)
  }

  private screen(point: Point, kind?: MonsterView['kind'] | DropView['kind']) {
    // Match the camera and the two latest snapshots around its interpolation time.
    const stateAt = performance.now() - 130
    const previous = this.samples.filter(sample => sample.at <= stateAt).at(-1)
    const next = this.samples.find(sample => sample.at > stateAt)
    const view = (state: State) => {
      const player = this.player(state)
      const monster = kind && kind !== 'gold' && kind !== 'item'
        ? state.monsters.find(actor => actor.id === (point as MonsterView).id) : undefined
      const target = monster ?? point
      return { x: (target.x - target.y - player.x + player.y) * 32,
        y: (target.x + target.y - player.x - player.y) * 16 + 16 }
    }
    const a = view(previous?.state ?? this.state!)
    const b = next ? view(next.state) : a
    const fraction = previous && next ? (stateAt - previous.at) / (next.at - previous.at) : 0
    const { width, height } = this.page.viewportSize()!
    const zoom = width < 600 ? 1 : height < 520 ? .95 : 1.22
    const dx = kind === 'item' ? 13 : kind === 'gold' ? -13 : 0
    const dy = kind === 'item' || kind === 'gold' ? 1 : kind ? -19 : 0
    return {
      x: width / 2 + (a.x + (b.x - a.x) * fraction + dx) * zoom,
      y: height / 2 + (a.y + (b.y - a.y) * fraction + dy) * zoom,
    }
  }

  private async click(point: Point, kind?: MonsterView['kind'] | DropView['kind']) {
    const at = this.screen(point, kind)
    if (this.touch) await this.page.touchscreen.tap(at.x, at.y)
    else await this.page.mouse.click(at.x, at.y)
  }

  async walk(tile: Point) {
    await this.click(tile)
    await this.wait(state => distance(tile, this.player(state)) === 0, `이동 ${tile.x},${tile.y}`)
    await this.page.waitForTimeout(220)
  }

  async attack(monster: MonsterView) {
    await this.click(monster, monster.kind)
    await this.page.locator('#target').waitFor({ timeout: 3000 })
    await this.wait(state => state.events.some(event =>
      event.kind === 'hit' && event.attacker === this.id && event.target === monster.id && event.damage > 0,
    ), '클릭 공격의 데미지')
  }

  async loot(drop: DropView) {
    await this.page.waitForTimeout(180)
    await this.click(drop, drop.kind)
    try {
      await this.wait(state => !state.drops.some(candidate => candidate.id === drop.id), `클릭 줍기 ${drop.id}`, 5000)
    } catch (error) {
      await this.page.screenshot({ path: '.scratch/loot-debug.png' })
      throw new Error(`줍기 실패 ${JSON.stringify({ drop, at: this.screen(drop, drop.kind),
        player: this.player(), sent: this.outbound })}`, { cause: error })
    }
  }
}

await mkdir('.scratch', { recursive: true })
await mkdir('docs/screens', { recursive: true })
const dataDir = await mkdtemp(resolve('.scratch/screens-'))
const server = await startServer({ port: 0, dataDir })
const url = `http://127.0.0.1:${server.port}`
let browser: Browser | undefined
try {
  browser = await chromium.launch()
  const errors: Error[] = []
  const desktopPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const phonePage = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true })
  for (const page of [desktopPage, phonePage]) page.on('pageerror', error => errors.push(error))
  const desktop = new Traveler(desktopPage)
  const phone = new Traveler(phonePage, true)
  await desktop.join(url, '솔빛검객')
  await phone.join(url, '달솔여행자')
  await phone.walk({ x: 29, y: 33 })
  await desktopPage.screenshot({ path: 'docs/screens/01-town-desktop.png' })

  await desktop.walk({ x: 39, y: 32 })
  const nearby = desktop.state!.monsters.filter(monster => monster.kind === 'mossling')
    .sort((a, b) => distance(desktop.player(), a) - distance(desktop.player(), b))[0]
  await desktop.attack(nearby)
  await desktopPage.waitForTimeout(220)
  await desktopPage.screenshot({ path: 'docs/screens/02-hunt-desktop.png' })

  const victory = await desktop.wait(state => state.self.xp > 0 && state.drops.length >= 2, '첫 사냥 완료')
  const item = victory.drops.find(drop => drop.kind === 'item')!
  const gold = victory.drops.find(drop => drop.kind === 'gold')!
  await desktop.loot(gold)
  await desktop.loot(item)
  await desktop.walk({ x: 34, y: 32 })
  await desktop.walk(SPAWN)
  await phone.walk({ x: 34, y: 32 })

  await phone.walk({ x: 39, y: 32 })
  const respawn = await phone.wait(state => state.monsters.some(monster => monster.id === nearby.id), '휴대폰 사냥 대상 리스폰')
  await phonePage.waitForTimeout(210)
  await phone.attack(respawn.monsters.find(monster => monster.id === nearby.id)!)
  const phoneVictory = await phone.wait(state => state.self.xp > 0 && state.drops.some(drop => drop.kind === 'item'), '휴대폰 사냥 완료')
  for (const drop of phoneVictory.drops) await phone.loot(drop)
  await phonePage.getByRole('button', { name: '가방' }).tap()
  await phonePage.getByRole('heading', { name: '여행자의 가방' }).waitFor()
  await phonePage.screenshot({ path: 'docs/screens/03-pack-phone.png' })
  const before = phone.player()
  const tonic = phone.state!.self.inventory.emberTonic ?? 0
  if (before.hp < before.maxHp && tonic) {
    await phonePage.locator('#inventory').getByRole('button', { name: '솔진 약수 사용' }).tap()
    await phone.wait(state => phone.player(state).hp > before.hp && (state.self.inventory.emberTonic ?? 0) === tonic - 1,
      '가방에서 약수 사용')
  }
  await phonePage.getByRole('button', { name: '가방 닫기' }).tap()
  await phonePage.setViewportSize({ width: 844, height: 390 })
  await phonePage.waitForTimeout(300)
  await phone.walk({ x: 36, y: 32 })
  await phone.walk({ x: 30, y: 33 })
  await phonePage.screenshot({ path: 'docs/screens/04-town-phone-landscape.png' })

  const literal = '<b>불씨</b>'
  await desktopPage.getByRole('textbox', { name: '채팅 메시지' }).fill(literal)
  await desktopPage.getByRole('button', { name: '채팅 보내기' }).click()
  await phonePage.locator('#chat-lines').getByText(literal, { exact: true }).waitFor()
  if (await phonePage.locator('#chat-lines b').count()) throw new Error('채팅을 HTML로 해석했습니다.')
  if (errors.length) throw new AggregateError(errors, '브라우저 예외')
  console.log('Chromium: 데스크톱 클릭·휴대폰 탭 사냥, 줍기·가방·채팅 확인, 화면 4장 저장')
} finally {
  await browser?.close()
  await server.close()
  await rm(dataDir, { force: true, recursive: true })
}
