import { emptyEquipment } from '../shared/src/gear.js'
import { enterBrowserFixture } from './browser-entry.js'
// Exercise the edition 6 controls with two rendered clients on the same live map.
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import type { Progress } from '../server/src/progress.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { maxHp, maxMp } from '../shared/src/stats.js'
import type { ServerMessage } from '../shared/src/protocol.js'

await mkdir('.scratch', { recursive: true })
await mkdir('docs/screens', { recursive: true })
const dataDir = await mkdtemp(resolve('.scratch/morph-screens-'))
const store = new ProgressStore(dataDir)
const fixtures = new Map<string, Progress>()
for (const [job, name, level, tile] of [
  ['weaver', '단풍불꽃', 35, { x: 14, y: 8 }],
  ['keeper', '새벽발자국', 25, { x: 13, y: 9 }],
] as const) {
  const data = freshProgress(job)
  fixtures.set(name, { ...data, level, map: 'vault', tile, hp: maxHp(level, job), mp: maxMp(level, job),
    gear: [{ id: 1, item: 'basaltMantle', level: 12 }, { id: 2, item: 'chainGreaves', level: 3 },
      { id: 3, item: 'chainBoots', level: 3 }, { id: 4, item: 'chainHelm', level: 2 }, { id: 5, item: 'chainGloves', level: 2 }],
    equipped: { ...emptyEquipment(), armor: 1, greaves: 2, boots: 3, helm: 4, gloves: 5 }, nextGearId: 6,
    skills: job === 'weaver' ? ['haste', 'spindle', 'ashLens'] : ['splitCoal'],
    inventory: { morphScroll: 4, manaStone: 2, fineTonic: 40, pinewind: 2 },
    quickbar: ['fineTonic', 'morphScroll', 'pinewind', ...Array(7).fill(null)],
    autoSettings: { ...data.autoSettings, pickup: 'gold', priority: job === 'weaver' ? ['spindle'] : ['splitCoal'] } })
}

const server = await startServer({ port: 0, dataDir, random: () => .5 })
let browser: Browser | undefined
try {
  browser = await chromium.launch()
  const pc = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const errors: Error[] = []
  let hunters = false

  async function join(page: Page, name: string) {
    page.on('pageerror', e => errors.push(e))
    page.on('websocket', socket => socket.on('framereceived', frame => {
      const message: ServerMessage = JSON.parse(frame.payload.toString())
      if (message.type === 'state' && message.players.some(p => p.morph === 'wolf') && message.players.some(p => p.morph === 'fireMage')
        && message.events.some(e => e.kind === 'hit' && e.attacker.startsWith('p'))) hunters = true
    }))
    await enterBrowserFixture(page, `http://127.0.0.1:${server.port}`, name, store, fixtures.get(name))

  }
  await Promise.all([join(pc, '단풍불꽃'), join(phone, '새벽발자국')])
  for (const [page, form, mode] of [[pc, '화염 술사', 'desktop'], [phone, '늑대', 'phone']] as const) {
    const act = (selector: ReturnType<Page['locator']>) => mode === 'phone' ? selector.tap() : selector.click()
    await act(page.getByRole('button', { name: '가방', exact: true }))
    await act(page.getByRole('button', { name: '변신 주문서 사용', exact: true }))
    const picker = page.getByRole('dialog', { name: '변신 고르기' })
    await picker.waitFor()
    const entries = picker.locator('#selection-options button')
    if (await entries.count() !== 8 || !await entries.last().isDisabled()) throw new Error('모습 잠금 오류')
    await page.screenshot({ path: `docs/screens/ed6-picker-${mode}.png` })
    await act(picker.getByRole('button', { name: new RegExp(form) }))
    await page.getByRole('button', { name: new RegExp('변신 해제 · ' + form) }).waitFor()
    await act(page.getByRole('button', { name: '가방 닫기' }))
    // Release, then repeat the last choice straight from the scroll slot.
    await act(page.getByRole('button', { name: /변신 해제/ }))
    await page.locator('.morph-buff').waitFor({ state: 'hidden' })
    await act(page.getByRole('button', { name: '2번 · 변신 주문서' }))
    await page.getByRole('button', { name: new RegExp('변신 해제 · ' + form) }).waitFor()
    if (await picker.isVisible()) throw new Error('마지막 모습 퀵바 사용 오류')
  }
  await pc.locator('#skills-toggle').click()
  await pc.getByRole('button', { name: '가속 퀵바 등록' }).waitFor()
  await pc.screenshot({ path: 'docs/screens/ed6-haste-desktop.png' })
  await pc.getByRole('button', { name: '가속 퀵바 등록' }).click()
  await pc.locator('#selection-options').getByRole('button', { name: '4번 · 빈 칸' }).click()
  await pc.getByRole('button', { name: '스킬 창 닫기' }).click()
  await pc.getByRole('button', { name: '4번 · 가속' }).click()
  await pc.locator('#buffs').getByRole('img', { name: /^가속 / }).waitFor()
  await pc.locator('#auto-options').click()
  await pc.getByLabel('변신 유지 (마지막 모습)').check()
  await pc.getByRole('button', { name: '저장', exact: true }).click()
  await phone.locator('#auto-toggle').tap()
  await pc.locator('#auto-toggle').click()
  const deadline = Date.now() + 8000
  while (!hunters && Date.now() < deadline) await pc.waitForTimeout(50)
  if (!hunters) throw new Error('변신 중 전투를 관찰하지 못했습니다.')
  await pc.waitForTimeout(220)
  await pc.screenshot({ path: 'docs/screens/ed6-hunt-desktop.png' })
  await phone.screenshot({ path: 'docs/screens/ed6-hunt-phone.png' })
  await pc.locator('#buffs').screenshot({ path: 'docs/screens/ed6-buffs.png' })
  if (errors.length) throw new AggregateError(errors, '브라우저 예외')
  console.log('PC·폰 선택·해제·퀵바 재변신, 가속 시전, 두 모습의 전투 및 버프 확인. 캡처 6장.')
} finally {
  await browser?.close()
  await server.close()
  await rm(dataDir, { recursive: true, force: true })
}
