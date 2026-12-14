import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import type { CDPSession, Page } from 'playwright'
import { starterProgress, ProgressStore } from '../server/src/progress.js'
import type { Progress } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { distance, MERCHANT, SPAWN } from '../shared/src/map.js'
import type { Point } from '../shared/src/map.js'
import { maxHp, maxMp } from '../shared/src/stats.js'
import { Traveler } from './browser-traveler.js'

function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: Point[]) {
  return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) })
}

async function dragFrom(cdp: CDPSession, page: Page, point: Point) {
  await touch(cdp, 'touchStart', point)
  await touch(cdp, 'touchMove', { x: point.x - 65, y: point.y + 80 })
  await page.waitForTimeout(350)
  await touch(cdp, 'touchEnd')
}

async function panel(page: Page, id: string, cdp: CDPSession) {
  const box = page.locator('#' + id)
  await box.waitFor()
  const rect = await box.evaluate(el => {
    const r = el.getBoundingClientRect()
    for (const y of [r.top + 5, r.bottom - 5]) {
      if (!el.contains(document.elementFromPoint(r.x + r.width / 2, y))) throw Error(el.id + ' 가장자리가 가려짐')
    }
    return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, scroll: el.scrollHeight - el.clientHeight }
  })
  const { width, height } = page.viewportSize()!
  assert(rect.x >= 0 && rect.y >= 0 && rect.right <= width && rect.bottom <= height, id)
  if (rect.scroll > 10) {
    const x = (rect.x + rect.right) / 2, y = rect.bottom - 16
    await touch(cdp, 'touchStart', { x, y })
    for (let dy = 10; dy <= 80; dy += 10) await touch(cdp, 'touchMove', { x, y: y - dy })
    await touch(cdp, 'touchEnd')
    await page.waitForFunction(id => document.getElementById(id)!.scrollTop > 0, id)
    await box.evaluate(el => el.scrollTo(0, 0))
  }
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const [upper, lower, slots] = ['.place, .top-actions button, .navigation, .combat-info > *', '.status, .chat, #system-toast, .controls', '.quick-item']
      .map(selector => Array.from(document.querySelectorAll(selector), el => el.getBoundingClientRect()).filter(r => r.width && r.height))
    const top = Math.ceil(Math.max(...upper.map(r => r.bottom)))
    const bottom = Math.ceil(innerHeight - Math.min(...lower.map(r => r.top)))
    if (slots.length !== 10 || slots.some(r => r.top !== slots[0].top || r.left < 0 || r.right > innerWidth)) {
      throw Error('퀵바 10칸 배치 오류')
    }
    const boxes = [...upper, ...lower]
    for (const [i, a] of boxes.entries()) {
      if (boxes.slice(i + 1).some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)) {
        throw Error('HUD 요소 겹침')
      }
    }
    const pixels = boxes.reduce((total, box) => total + box.width * box.height, 0)
    return { top, bottom, percent: +((top + bottom) / innerHeight * 100).toFixed(1),
      areaPercent: +(pixels / (innerWidth * innerHeight) * 100).toFixed(1), slot: slots[0].width }
  })
}

async function noZoom(page: Page, cdp: CDPSession) {
  const { width, height } = page.viewportSize()!
  const x = width / 2, y = height / 2 + 30
  await page.touchscreen.tap(x, y)
  await page.touchscreen.tap(x, y)
  await touch(cdp, 'touchStart', { x: x - 12, y }, { x: x + 12, y })
  for (let dx = 18; dx <= 72; dx += 6) await touch(cdp, 'touchMove', { x: x - dx, y }, { x: x + dx, y })
  const scale = () => page.evaluate(() => [visualViewport!.scale, window.scrollX, window.scrollY])
  assert.deepEqual(await scale(), [1, 0, 0])
  await touch(cdp, 'touchEnd')
  assert.deepEqual(await scale(), [1, 0, 0])
}

const modes = [
  { name: 'phone', width: 390, height: 844, town: '여울길', hunter: '여울기사' },
  { name: 'landscape', width: 844, height: 390, town: '솔숲길', hunter: '솔숲기사' },
  { name: 'desktop', width: 1440, height: 900, town: '달빛길', hunter: '달빛기사' },
]
await mkdir('.scratch', { recursive: true })
const dir = await mkdtemp(resolve('.scratch/screens9-'))
const store = new ProgressStore(dir)
const server = await startServer({ port: 0, dataDir: dir, random: () => .3 })
const url = 'http://127.0.0.1:' + server.port
const browser = await chromium.launch()
try {
  for (const { name, width, height, town, hunter } of modes) {
    const mobile = name !== 'desktop'
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile })
    const cdp = await page.context().newCDPSession(page)
    const errors: Error[] = []
    const moves: Point[] = []
    let attackId: string | undefined
    page.on('pageerror', error => errors.push(error))
    page.on('websocket', ws => ws.on('framesent', frame => {
      const msg = JSON.parse(frame.payload.toString())
      if (msg.type === 'attack') attackId = msg.id
      if (msg.type === 'move') moves.push({ x: msg.x, y: msg.y })
    }))
    const data: Progress = { ...starterProgress('keeper'), level: 12, hp: maxHp(12), mp: maxMp(12, 'keeper'), gold: 180, skills: ['splitCoal'],
      inventory: { emberTonic: 12, morphScroll: 2, pinewind: 3, flintPulse: 2, fineTonic: 4, homeSeal: 1 },
      quickbar: ['emberTonic', 'splitCoal', 'fineTonic', 'pinewind', 'flintPulse', null, null, null, 'morphScroll', 'homeSeal'],
      buffs: { wind: 180000 }, tile: { x: MERCHANT.x - 1, y: MERCHANT.y } }
    const fixtures = new Map<string, Progress>([[town, data], [hunter, { ...data, tile: { x: 39, y: 32 } }]])
    const traveler = new Traveler(page, store, fixtures, mobile)
    await traveler.join(url, town)
    const act = (selector: string) => mobile ? page.locator(selector).tap() : page.locator(selector).click()
    const shot = (scene: string) => page.screenshot({ path: 'docs/screens/ed9-' + scene + '.png' })
    assert.equal(await page.locator('#chat').isHidden(), mobile)
    if (mobile) {
      await dragFrom(cdp, page, traveler.screen(MERCHANT, 'merchant'))
      assert.equal(moves.length, 0)
      await panel(page, 'shop', cdp)
      await page.getByRole('button', { name: '신속 물약 구매', exact: true }).tap()
      await page.locator('#system-toast').filter({ hasText: '신속 물약' }).waitFor()
      await act('#shop-close')
      await page.locator('#system-toast').waitFor({ state: 'hidden', timeout: 5000 })
      await page.locator('#unread').waitFor()
      await act('#chat-toggle')
      assert(await page.locator('#unread').isHidden())
      await page.locator('#chat-input').fill('동쪽 길에서 만나요.')
      await act('#chat-form button')
      await page.locator('#chat-lines').getByText('동쪽 길에서 만나요.').waitFor()
      if (name === 'phone') await shot('chat-phone')
      await act('#chat-toggle')
      await act('#inventory-toggle')
      await panel(page, 'inventory', cdp)
      if (name === 'phone') await shot('bag-phone')
      await page.getByRole('button', { name: '변신 주문서 사용' }).tap()
      await panel(page, 'selection', cdp)
      await act('#selection .close-button')
      await act('#inventory-close')
      for (const [button, id] of [['#skills-toggle', 'skill-dialog'], ['#stat-toggle', 'stat-dialog'], ['#auto-options', 'auto-dialog']]) {
        await act(button)
        await panel(page, id, cdp)
        await act('#' + id + ' .close-button')
      }
      await noZoom(page, cdp)
    }
    await traveler.walk(SPAWN)
    const before = moves.length
    const east = traveler.screen({ x: SPAWN.x + 2, y: SPAWN.y })
    const west = traveler.screen({ x: SPAWN.x - 2, y: SPAWN.y })
    if (mobile) await touch(cdp, 'touchStart', east)
    else { await page.mouse.move(east.x, east.y); await page.mouse.down() }
    await traveler.wait(s => traveler.player(s).x >= SPAWN.x + 3, '고정된 손가락을 향해 첫 목표를 지나감')
    if (mobile) await touch(cdp, 'touchMove', west)
    else await page.mouse.move(west.x, west.y)
    await traveler.wait(s => traveler.player(s).x <= SPAWN.x + 1, '누른 채 방향 전환')
    if (mobile) await touch(cdp, 'touchEnd')
    else await page.mouse.up()
    // Playwright delivers WebSocket frames asynchronously after dispatching pointerup.
    await page.waitForTimeout(100)
    const last = moves.at(-1)!
    const count = moves.length
    try {
      await traveler.wait(s => distance(traveler.player(s), last) === 0, '손을 뗀 뒤 마지막 칸')
    } catch (error) {
      const { x, y } = traveler.player()
      throw new Error(name + ' 이동 목표와 최종 좌표 ' + JSON.stringify({ moves: moves.slice(before), x, y }), { cause: error })
    }
    await page.waitForTimeout(400)
    assert.equal(moves.length, count)
    assert(count - before >= 4)
    await traveler.join(url, hunter)
    const near = traveler.state!.monsters.filter(m => m.kind === 'mossling')
      .sort((a, b) => distance(traveler.player(), a) - distance(traveler.player(), b))[0]
    const mob = traveler.screen(near, near.kind)
    const attackMoves = moves.length
    const hit = traveler.wait(s => s.events.some(e => e.kind === 'hit' && e.attacker === traveler.id && e.target === attackId), '직접 공격')
    const select = name === 'phone' ? dragFrom(cdp, page, mob)
      : mobile ? page.touchscreen.tap(mob.x, mob.y) : page.mouse.click(mob.x, mob.y)
    await Promise.all([hit, select, page.locator('#target').waitFor().then(async () => {
      if (name === 'phone') await shot('hunt-phone')
    })])
    assert.equal(moves.length, attackMoves)
    if (name === 'phone') {
      const victory = await traveler.wait(s => s.drops.some(d => d.kind === 'gold'), '처치 후 금화')
      await page.waitForTimeout(220)
      const gold = victory.drops.find(d => d.kind === 'gold')!
      const prior = moves.length
      await dragFrom(cdp, page, traveler.screen(gold, 'gold'))
      await traveler.wait(s => !s.drops.some(d => d.id === gold.id), '드랍에서 누르기 시작하면 줍기')
      assert.equal(moves.length, prior)
    }
    await act('.top-actions #auto-toggle')
    await page.locator('#auto-toggle[aria-pressed=true]').waitFor()
    await page.locator('#auto-action:not(:empty)').waitFor()
    await page.locator('#target').waitFor()
    await page.waitForFunction(() => document.querySelector<HTMLElement>('#system-toast')!.hidden
      && !document.querySelector<HTMLElement>('#target')!.hidden)
    const coverage = await measure(page)
    console.log(name, coverage)
    if (name === 'phone') {
      assert(coverage.percent <= 25 && coverage.slot >= 34 && coverage.slot <= 36)
      await shot('auto-phone')
      await act('#map-toggle')
      assert(await page.locator('#minimap').isHidden())
      await shot('map-folded-phone')
    } else await shot(name)
    await act('#auto-toggle')
    await page.locator('#auto-toggle[aria-pressed=false]').waitFor()
    await act('#auto-toggle')
    await page.locator('#auto-toggle[aria-pressed=true]').waitFor()
    const ground = { x: width / 2 - 70, y: height / 2 + 70 }
    if (mobile) { await touch(cdp, 'touchStart', ground); await page.waitForTimeout(300); await touch(cdp, 'touchEnd') }
    else await page.mouse.click(ground.x, ground.y)
    await page.locator('#auto-toggle[aria-pressed=false]').waitFor()
    if (name === 'phone') {
      await page.reload()
      await act('#start-character')
      await page.locator('#map-toggle[aria-expanded=false]').waitFor()
      await act('#map-toggle')
      await page.locator('#minimap').waitFor()
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
  await rm(dir, { recursive: true, force: true })
}
