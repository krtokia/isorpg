import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { dropOffset } from '../client/src/render/geometry.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { SKILLS, SKILL_IDS } from '../shared/src/skills.js'
import { maxHp, maxMp } from '../shared/src/stats.js'
import { distance, exitAt, isWalkable, MAPS, MERCHANT, SPAWN } from '../shared/src/map.js'
import { lineClear } from '../shared/src/path.js'
import type { MapId, Point } from '../shared/src/map.js'
import type { DropView, MonsterView, ServerMessage } from '../shared/src/protocol.js'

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

  async join(url: string, name: string, choose?: { job: 'keeper' | 'weaver'; capture?: string }) {
    this.samples = []
    this.state = undefined
    await this.page.goto(url)
    await this.page.locator('#game canvas').waitFor()
    await this.page.getByLabel('여행자 이름').fill(name)
    await this.page.getByRole('button', { name: '변방에 들어가기' }).click()
    if (choose) {
      await this.page.locator('#job-choice').waitFor()
      if (choose.capture) await this.page.screenshot({ path: choose.capture })
      const pick = this.page.locator(`[data-job="${choose.job}"]`)
      if (this.touch) await pick.tap()
      else await pick.click()
    }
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

  private screen(point: Point, kind?: ClickTarget) {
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
const desktopName = '솔빛검객'
const phoneName = '달솔여행자'
const store = new ProgressStore(dataDir)
for (const name of [desktopName, phoneName]) store.write(name, {
  ...freshProgress(), gold: 460, gear: [{ id: 1, item: 'bronzeSplinter', level: 6 }], nextGearId: 2,
})
const expeditions = [
  { mode: 'desktop', names: ['돌문검객', '동굴검객', '심연검객'] },
  { mode: 'phone', names: ['돌문여행자', '동굴여행자', '심연여행자'] },
] as const
for (const { names } of expeditions) {
  const level = 18
  const template = { ...freshProgress(), level, hp: maxHp(level), nextGearId: 3,
    gear: [{ id: 1, item: 'sootSaber', level: 0 }, { id: 2, item: 'basaltMantle', level: 22 }] as const,
    equipped: { weapon: 1, armor: 2 }, inventory: { emberTonic: 8, pinewind: 2, homeSeal: 1 },
  }
  const progress = { ...template, gear: [...template.gear] }
  store.write(names[0], { ...progress, tile: MAPS.hollow.exits[0].arrival })
  store.write(names[1], { ...progress, map: 'hollow', tile: MAPS.vault.exits[0].arrival })
  store.write(names[2], { ...progress, map: 'vault', tile: { x: 31, y: 32 } })
}

const server = await startServer({ port: 0, dataDir, random: () => .2 })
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
  await desktop.join(url, desktopName)
  await phone.join(url, phoneName)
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
  for (const drop of phoneVictory.drops.filter(drop => distance(drop, phone.player()) < 4)) await phone.loot(drop)
  await phonePage.getByRole('button', { name: '가방' }).tap()
  await phonePage.getByRole('heading', { name: '여행자의 가방' }).waitFor()
  await phonePage.screenshot({ path: 'docs/screens/03-pack-phone.png' })
  const before = phone.player()
  const tonic = phone.state!.self.inventory.emberTonic ?? 0
  if (before.hp < before.maxHp && tonic) {
    await phonePage.locator('#inventory').getByRole('button', { name: '물약 사용' }).tap()
    await phone.wait(state => phone.player(state).hp > before.hp && (state.self.inventory.emberTonic ?? 0) === tonic - 1,
      '가방에서 물약 사용')
  }
  await phonePage.getByRole('button', { name: '가방 닫기' }).tap()
  await phone.walk({ x: 36, y: 32 })
  await phone.walk({ x: 34, y: 32 })
  await phone.walk(SPAWN)
  const landscapePage = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true })
  landscapePage.on('pageerror', error => errors.push(error))
  const landscape = new Traveler(landscapePage, true)
  await landscape.join(url, '마을길잡이', { job: 'keeper' })
  await landscape.walk({ x: 30, y: 33 })
  await landscapePage.screenshot({ path: 'docs/screens/04-town-phone-landscape.png' })
  await landscapePage.close()

  for (const [traveler, mode] of [[desktop, 'desktop'], [phone, 'phone']] as const) {
    const { page } = traveler
    const act = async (target: ReturnType<Page['getByRole']>) => {
      if (mode === 'phone') await target.tap()
      else await target.click()
    }
    await traveler.visitShop()
    for (const item of ['고급 물약', '나무 지팡이', '신속 물약', '투지 물약', '귀환석', '무기 주문서']) {
      await act(page.getByRole('button', { name: `${item} 구매`, exact: true }))
    }
    await act(page.getByRole('button', { name: '신속 물약 구매', exact: true }))
    await traveler.wait(state => state.self.inventory.pinewind === 2 && state.self.inventory.bladeScript === 1, '상점 물품 구매')
    await act(page.getByRole('button', { name: '팔기', exact: true }))
    await act(page.getByRole('button', { name: '투지 물약 판매', exact: true }))
    await traveler.wait(state => !state.self.inventory.flintPulse, '상점 물품 판매')
    await act(page.getByRole('button', { name: '사기', exact: true }))
    await act(page.getByRole('button', { name: '투지 물약 구매', exact: true }))
    await traveler.wait(state => state.self.inventory.flintPulse === 1, '가속 물약 재구매')
    await act(page.getByRole('button', { name: '상점 닫기' }))
    await traveler.wait(state => !state.self.shop, '상점 닫기')
    await act(page.getByRole('button', { name: '가방', exact: true }))
    if (mode === 'desktop') {
      const wind = page.locator('#item-list .item').filter({ hasText: '신속 물약' })
      await wind.dragTo(page.getByRole('button', { name: '2번 · 빈 칸' }))
    } else {
      await act(page.getByRole('button', { name: '신속 물약 퀵바 등록' }))
      await act(page.getByRole('button', { name: '2번 · 빈 칸', exact: true }).and(page.locator('#selection-options button')))
    }
    for (const [item, key] of [['투지 물약', '3'], ['귀환석', '0']]) {
      await act(page.getByRole('button', { name: `${item} 퀵바 등록` }))
      await act(page.locator('#selection-options').getByRole('button', { name: `${key}번 · 빈 칸`, exact: true }))
    }
    await traveler.wait(state => state.self.quickbar[1] === 'pinewind' && state.self.quickbar[2] === 'flintPulse'
      && state.self.quickbar[9] === 'homeSeal', '퀵바 열 칸에 등록')
    await act(page.getByRole('button', { name: '가방 닫기' }))
    if (mode === 'desktop') await page.keyboard.press('2')
    else await act(page.getByRole('button', { name: '2번 · 신속 물약' }))
    await act(page.getByRole('button', { name: '3번 · 투지 물약' }))
    await traveler.wait(state => !!state.self.buffs.wind && !!state.self.buffs.spark, '가속 아이콘 2개 활성화')
    const cells = await page.locator('#quickbar button').evaluateAll(buttons => buttons.map(button => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return { x, y, width, height }
    }))
    if (cells.length !== 10 || new Set(cells.map(cell => cell.y)).size !== (mode === 'phone' ? 2 : 1)
      || cells.some(cell => cell.x < 0 || cell.x + cell.width > page.viewportSize()!.width)) {
      throw new Error(`퀵바 화면 배치 오류 (${mode})`)
    }
    await traveler.visitShop()
    await page.screenshot({ path: `docs/screens/${mode === 'desktop' ? '05' : '07'}-shop-${mode}.png` })
    await act(page.getByRole('button', { name: '상점 닫기' }))
    await traveler.wait(state => !state.self.shop, '강화 전 상점 닫기')
    await act(page.getByRole('button', { name: '가방', exact: true }))
    await page.screenshot({ path: `docs/screens/ed5-pack-${mode}.png` })
    await act(page.getByRole('button', { name: '+6 단검 장착' }))
    await traveler.wait(state => state.self.equipped.weapon === 1, '강화할 장비 착용')
    await act(page.getByRole('button', { name: '무기 주문서 사용' }))
    await act(page.getByRole('button', { name: '+6 단검 · 장착 중 → +7 · 50%' }))
    await page.getByText('실패하면 사라집니다.', { exact: false }).waitFor()
    await page.screenshot({ path: `docs/screens/${mode === 'desktop' ? '06' : '08'}-enhance-${mode}.png` })
    await act(page.getByRole('button', { name: '취소', exact: true }))
    if (traveler.state!.self.inventory.bladeScript !== 1) throw new Error('확인창을 취소했는데 주문서를 소모했습니다.')
    await act(page.getByRole('button', { name: '가방 닫기' }))
  }

  const literal = '<b>불씨</b>'
  await desktopPage.getByRole('textbox', { name: '채팅 메시지' }).fill(literal)
  await desktopPage.getByRole('button', { name: '채팅 보내기' }).click()
  await phonePage.locator('#chat-lines').getByText(literal, { exact: true }).waitFor()
  if (await phonePage.locator('#chat-lines b').count()) throw new Error('채팅을 HTML로 해석했습니다.')
  for (const { mode, names } of expeditions) {
    const traveler = mode === 'desktop' ? desktop : phone
    const { page } = traveler
    const act = (target: ReturnType<Page['getByRole']>) => mode === 'desktop' ? target.click() : target.tap()
    const capture = (number: number, scene: string) => page.screenshot({ path: `docs/screens/${String(number).padStart(2, '0')}-${scene}-${mode}.png` })
    const base = mode === 'desktop' ? 9 : 13
    await traveler.join(url, names[0])
    await traveler.enter(MAPS.field.exits[0].at, 'hollow')
    await capture(base + 2, 'hollow')
    const toggle = page.getByRole('button', { name: '자동사냥', exact: true })
    if (mode === 'desktop') {
      await page.locator('#join-button').evaluate(button => button.blur())
      await page.keyboard.press('a')
    } else await act(toggle)
    await traveler.wait(state => state.self.auto.action === 'attack' && !!state.self.buffs.wind, '던전 자동 공격 시작')
    await page.waitForTimeout(220)
    if (await toggle.getAttribute('aria-pressed') !== 'true') throw new Error('자동사냥 토글 표시 오류')
    await capture(base, 'auto')
    await act(page.getByRole('button', { name: '자동 설정', exact: true }))
    const settings = page.getByRole('dialog', { name: '자동사냥 설정' })
    await settings.waitFor()
    await capture(base + 1, 'auto-settings')
    await settings.getByLabel('사냥 반경 (칸)').fill('9')
    await settings.getByLabel('줍기 대상').selectOption('gold')
    await act(settings.getByRole('button', { name: '저장', exact: true }))
    await traveler.wait(state => state.self.auto.settings.radius === 9 && state.self.auto.settings.pickup === 'gold', '서버 자동 설정 저장')
    await act(toggle)
    await traveler.wait(state => state.self.auto.action === null, '자동사냥 토글 정지')

    await traveler.join(url, names[1])
    await traveler.enter(MAPS.hollow.exits[1].at, 'vault')
    await traveler.join(url, names[2])
    await traveler.wait(state => state.map === 'vault' && state.monsters.some(actor => actor.kind === 'vaultKnight'), '2층 보스 표시')
    await capture(base + 3, 'vault')
    await act(page.getByRole('button', { name: '가방', exact: true }))
    await act(page.getByRole('button', { name: '귀환석 사용' }))
    await traveler.wait(state => state.map === 'field', '던전에서 마을 귀환')
  }

  for (const [traveler, mode] of [[desktop, 'desktop'], [phone, 'phone']] as const) {
    const { page } = traveler
    const capture = (scene: string) => `docs/screens/ed5-${scene}-${mode}.png`
    const act = (target: ReturnType<Page['locator']>) => mode === 'phone' ? target.tap() : target.click()
    const job = mode === 'phone' ? 'weaver' : 'keeper'
    await traveler.join(url, job === 'keeper' ? '새기사' : '새마법사', { job, capture: capture('jobs') })
    if (traveler.player().job !== job) throw new Error('직업 선택 오류')
    await traveler.visitShop()
    const starter = job === 'keeper' ? '기술서: 강타' : '마법서: 마법 화살'
    await act(page.getByRole('button', { name: starter + ' 구매', exact: true }))
    await act(page.locator('#shop-close'))
    await traveler.wait(state => !state.self.shop, '상점 닫기')
    await act(page.locator('#inventory-toggle'))
    await act(page.getByRole('button', { name: starter + ' 익히기' }))
    await traveler.wait(state => state.self.skills.length === 1, '기술서 익히기')
    await act(page.locator('#inventory-close'))

    const name = job === 'keeper' ? '동굴기사' : '동굴마법사'
    const skill = job === 'keeper' ? 'kilnRing' : 'spindle'
    const data = freshProgress(job)
    const start = job === 'keeper' ? { map: 'hollow' as const, tile: { x: 18, y: 16 } }
      : { map: 'vault' as const, tile: { x: 5, y: 9 } }
    store.write(name, { ...data, level: 24, ...start,
      hp: maxHp(24, job), mp: maxMp(24, job), skills: SKILL_IDS.filter(id => SKILLS[id].job === job),
      inventory: { emberTonic: 30, dewInk: 8, fineTonic: 8, royalTonic: 2 }, gear: [{ id: 1, item: 'shaleCoat', level: 4 }],
      equipped: { armor: 1, weapon: null }, nextGearId: 2,
      autoSettings: { ...data.autoSettings, priority: [skill] },
    })
    await traveler.join(url, name)
    await act(page.locator('#stat-toggle'))
    const stat = job === 'keeper' ? 'strength' : 'magic'
    const before = traveler.state!.self.stats[stat]
    await act(page.getByRole('button', { name: (job === 'keeper' ? '힘' : '마력') + ' 1점 배분' }))
    await traveler.wait(s => s.self.stats[stat] === before + 1 && s.self.points === 22, '상태창 포인트 배분')
    await page.screenshot({ path: capture('stats') })
    await act(page.getByRole('button', { name: '상태창 닫기' }))
    await act(page.locator('#skills-toggle'))
    await page.locator('#skills-list li').first().waitFor()
    await page.screenshot({ path: capture('skills') })
    await act(page.getByRole('button', { name: SKILLS[skill].name + ' 퀵바 등록' }))
    await act(page.locator('#selection-options').getByRole('button', { name: '2번 · 빈 칸' }))
    await traveler.wait(state => state.self.quickbar[1] === skill, '스킬 퀵바 등록')
    await act(page.getByRole('button', { name: '스킬 창 닫기' }))
    await act(page.locator('#auto-toggle'))
    await traveler.wait(state => state.events.some(e => e.kind === 'skill' && e.caster === traveler.id && e.skill === skill), '자동 스킬 사용')
    await page.waitForTimeout(200)
    await page.screenshot({ path: capture(job === 'keeper' ? 'wave' : 'hunt') })
    if (job === 'weaver') {
      await act(page.locator('#auto-toggle'))
      await act(page.locator('#skills-toggle'))
      await act(page.getByRole('button', { name: '순간이동 퀵바 등록' }))
      await act(page.locator('#selection-options').getByRole('button', { name: '3번 · 빈 칸' }))
      await act(page.getByRole('button', { name: '스킬 창 닫기' }))
      await traveler.wait(state => state.self.quickbar[2] === 'hemStep', '이동 스킬 등록')
      await act(page.getByRole('button', { name: '3번 · 순간이동' }))
      await page.locator('#aim-prompt').waitFor()
      const current = traveler.player()
      const origin = { x: Math.round(current.x), y: Math.round(current.y) }
      const visible = traveler.state!
      const dest = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([x, y]) => ({ x: origin.x + x, y: origin.y + y }))
        .find(p => !exitAt(p, visible.map) && lineClear(origin, p, t => isWalkable(t, visible.map))
          && [...visible.players, ...visible.monsters].every(actor => distance(actor, p) >= 1))
      if (!dest) throw new Error('순간이동 캡처 착지점 없음')
      await traveler.castGround(dest)
      await traveler.wait(state => state.events.some(e => e.kind === 'skill' && e.skill === 'hemStep'), '바닥 탭으로 순간이동')
      await page.waitForTimeout(200)
      await page.screenshot({ path: capture('blink') })
    }
  }

  if (errors.length) throw new AggregateError(errors, '브라우저 예외')
  console.log('Chromium: PC·폰 사냥·줍기·가방·채팅·상점·퀵바·강화, 자동 설정·던전 이동·귀환 확인, 직업 선택·책 습득·스킬 퀵바·순간이동 확인, 상태창 배분 확인, 화면 27장 저장')
} finally {
  await browser?.close()
  await server.close()
  await rm(dataDir, { force: true, recursive: true })
}
