// Exercise account and roster controls with mouse, keyboard and touch.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { createBrowserCharacter } from './browser-entry.js'

await mkdir('.scratch', { recursive: true })
const dir = await mkdtemp(resolve('.scratch/screen7-'))
const server = await startServer({ port: 0, dataDir: dir })
const store = new ProgressStore(dir)
const browser = await chromium.launch()
try {
  for (const phone of [false, true]) {
    const mode = phone ? 'phone' : 'desktop'
    const id = phone ? '달빛길' : '솔바람길'
    const [knight, mage] = phone ? ['은하검객', '달빛술사'] : ['솔바람기사', '여울술사']
    const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: phone, hasTouch: phone })
    const errors: Error[] = []
    page.on('pageerror', error => errors.push(error))
    const capture = (screen: string) => page.screenshot({ path: 'docs/screens/ed7-' + screen + '-' + mode + '.png' })
    const act = (selector: string) => phone ? page.locator(selector).tap() : page.locator(selector).click()
    await page.goto('http://127.0.0.1:' + server.port)
    await page.locator('#game canvas').waitFor()
    await page.evaluate(() => document.fonts.ready)
    await capture('login')
    await act('#auth-switch')
    await page.locator('#account-id').fill(id)
    await capture('register')
    await page.locator('#password').fill('1234')
    await page.locator('#password-confirm').fill('1')
    await act('#auth-submit')
    await page.getByText('비밀번호 확인이 일치하지 않습니다.').waitFor()
    await page.locator('#password-confirm').fill('1234')
    await act('#auth-submit')
    await createBrowserCharacter(page, knight, 'keeper')
    await createBrowserCharacter(page, mage, 'weaver')
    store.write({ name: mage, owner: id, slot: 1 }, { ...store.read(mage), level: 9, map: 'hollow', tile: { x: 5, y: 7 } })
    await page.reload()
    await page.getByText('바위 동굴 1층', { exact: true }).last().waitFor()
    assert.equal(await page.locator('#character-slots button').count(), 4)
    await capture('roster')
    const card = '[data-name="' + mage + '"]'
    if (phone) { await act(card); await act(card) }
    else await page.locator(card).dblclick()
    await page.locator('#hud-name').filter({ hasText: mage }).waitFor()
    await act('#stat-toggle')
    await act('#leave-game')
    await page.locator('#roster').waitFor()
    await act('[data-name="' + knight + '"]')
    await act('#start-character')
    await page.locator('#hud-name').filter({ hasText: knight }).waitFor()
    await act('#stat-toggle')
    await act('#logout-game')
    await page.locator('#auth-form').waitFor()
    assert.equal(await page.evaluate(() => localStorage.getItem('isorpg.session') === null), true)
    await page.locator('#account-id').fill(id)
    await page.locator('#password').fill('1234')
    await act('#auth-submit')
    await page.locator('#roster').waitFor()
    await act('[data-name="' + mage + '"]')
    await act('#delete-character')
    await page.locator('#delete-name').fill(knight)
    await act('#delete-form [type=submit]')
    await page.locator('#delete-error').getByText('캐릭터 이름을 그대로 입력하세요.').waitFor()
    await page.locator('#delete-name').fill(mage)
    await act('#delete-form [type=submit]')
    await page.locator(card).waitFor({ state: 'detached' })
    assert.equal(await page.locator('.empty-slot').count(), 3)
    await act('#logout')
    await page.locator('#auth-form').waitFor()
    if (errors.length) throw new AggregateError(errors)
    await page.close()
  }
  console.log('PC·폰 가입·자동 로그인·캐릭터 전환·삭제·로그아웃 확인. 캡처 6장.')
} finally {
  await browser.close()
  await server.close()
  await rm(dir, { recursive: true, force: true })
}
