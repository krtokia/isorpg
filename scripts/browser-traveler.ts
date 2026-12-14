import type { Page } from 'playwright'
import type { Progress, ProgressStore } from '../server/src/progress.js'
import { distance, MAPS, MERCHANT } from '../shared/src/map.js'
import type { MapId, Point } from '../shared/src/map.js'
import type { DropView, MonsterView, ServerMessage } from '../shared/src/protocol.js'
import { dropOffset } from '../client/src/render/geometry.js'
import { enterBrowserFixture } from './browser-entry.js'

type State = Extract<ServerMessage, { type: 'state' }>
type ClickTarget = MonsterView['kind'] | DropView['kind'] | 'merchant' | 'portal'

async function waitFor<T>(read: () => T | undefined, label: string, timeout = 12_000): Promise<T> {
  const end = performance.now() + timeout
  do {
    const value = read()
    if (value !== undefined) return value
    await new Promise(ready => setTimeout(ready, 25))
  } while (performance.now() < end)
  throw new Error(`시간 초과: ${label}`)
}

export class Traveler {
  id = ''
  state?: State
  private outbound = ''
  private samples: { state: State; at: number }[] = []

  constructor(readonly page: Page, private store: ProgressStore, private fixtures: Map<string, Progress>, private touch = false) {
    page.on('websocket', socket => {
      socket.on('framesent', frame => { this.outbound = JSON.parse(frame.payload.toString()).type })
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

  async join(url: string, name: string, choose?: { job: 'keeper' | 'weaver'; capture?: string }) {
    this.samples = []
    this.state = undefined
    await enterBrowserFixture(this.page, url, name, this.store, this.fixtures.get(name), choose?.job, choose?.capture)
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

  screen(point: Point, kind?: ClickTarget) {
    // Match the camera and the two latest snapshots around its interpolation time.
    const stateAt = performance.now() - 130
    const previous = this.samples.filter(sample => sample.at <= stateAt).at(-1)
    const next = this.samples.find(sample => sample.at > stateAt)
    const view = (state: State) => {
      const player = this.player(state)
      const monster = kind && kind !== 'gold' && kind !== 'item' && kind !== 'merchant' && kind !== 'portal'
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
    const offset = kind === 'item' || kind === 'gold' ? dropOffset(point as DropView) : undefined
    const dx = offset?.x ?? 0
    const dy = offset ? offset.y - 6 : kind === 'merchant' ? -34 : kind ? -19 : 0
    return {
      x: width / 2 + (a.x + (b.x - a.x) * fraction + dx) * zoom,
      y: height / 2 + (a.y + (b.y - a.y) * fraction + dy) * zoom,
    }
  }

  private async click(point: Point, kind?: ClickTarget) {
    const at = this.screen(point, kind)
    if (this.touch) await this.page.touchscreen.tap(at.x, at.y)
    else await this.page.mouse.click(at.x, at.y)
  }

  async enter(point: Point, map: MapId) {
    await this.click(point, 'portal')
    await this.wait(state => state.map === map, `${map} 이동`)
    await this.page.waitForTimeout(320)
    const expected = MAPS[map].name
    for (const id of ['area-name', 'map-name']) {
      if (await this.page.locator(`#${id}`).textContent() !== expected) throw new Error(`지역 이름 오류: ${map}`)
    }
  }

  async visitShop() {
    const at = this.screen(MERCHANT, 'merchant')
    await this.click(MERCHANT, 'merchant')
    try {
      await this.wait(state => state.self.shop, '상점 도착', 5000)
    } catch (error) {
      await this.page.screenshot({ path: '.scratch/shop-debug.png' })
      throw new Error(`상점 실패 ${JSON.stringify({ at, player: this.player(), sent: this.outbound })}`, { cause: error })
    }
    await this.page.getByRole('heading', { name: MERCHANT.name }).waitFor()
  }

  async castGround(tile: Point) { await this.click(tile) }

  async walk(tile: Point) {
    const at = this.screen(tile)
    await this.click(tile)
    try {
      await this.wait(state => distance(tile, this.player(state)) === 0, `이동 ${tile.x},${tile.y}`, 5000)
    } catch (error) {
      await this.page.screenshot({ path: '.scratch/walk-debug.png' })
      throw new Error(`이동 실패 ${JSON.stringify({ tile, at, player: this.player(), sent: this.outbound })}`, { cause: error })
    }
    await this.page.waitForTimeout(220)
  }

  async attack(monster: MonsterView) {
    const before = this.state!.tick
    await this.click(monster, monster.kind)
    // A lethal first hit can clear the target HUD in the same snapshot.
    await this.wait(() => this.samples.some(({ state }) => state.tick > before && state.events.some(event =>
      event.kind === 'hit' && event.attacker === this.id && event.target === monster.id && event.damage > 0)),
    '클릭 공격의 데미지')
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
