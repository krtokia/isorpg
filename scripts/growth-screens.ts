import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { digest } from '../server/src/files.js'
import { ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { deriveStats } from '../shared/src/stats.js'
import { registerBrowserAccount } from './browser-entry.js'

await mkdir('.scratch', { recursive: true })
const dir = await mkdtemp(resolve('.scratch/screens11-'))
const store = new ProgressStore(dir)
const server = await startServer({ port: 0, dataDir: dir })
const browser = await chromium.launch()
try {
  for (const phone of [false, true]) {
    const mode = phone ? 'phone' : 'desktop'
    const job = phone ? 'weaver' : 'keeper'
    const name = phone ? '새벽이슬' : '산들바람'
    const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: phone, hasTouch: phone })
    const errors: Error[] = []
    page.on('pageerror', error => errors.push(error))
    const act = (selector: string) => phone ? page.locator(selector).tap() : page.locator(selector).click()
    const shot = (scene: string) => page.screenshot({ path: 'docs/screens/ed11-' + scene + '-' + mode + '.png' })
    await page.goto('http://127.0.0.1:' + server.port)
    await registerBrowserAccount(page, name)
    await page.locator('.empty-slot').first().click()
    await page.locator('#name-input').fill(name)
    await act('[data-job="' + job + '"]')
    assert.ok(await page.locator('#creation-submit').isDisabled())
    const primary = phone ? '마력' : '힘'
    const secondary = phone ? '마나' : '체력'
    await act('[aria-label="' + primary + ' 올리기"]')
    await act('[aria-label="' + primary + ' 내리기"]')
    await act('[aria-label="' + secondary + ' 올리기"]')
    await act('#creation-reset')
    assert.match(await page.locator('#creation-remaining').innerText(), /12 \/ 12/)
    for (const stat of [primary, secondary]) for (let i = 0; i < 6; i++) await act('[aria-label="' + stat + ' 올리기"]')
    assert.ok(await page.locator('#creation-submit').isEnabled())
    assert.ok(await page.locator('[aria-label="' + primary + ' 올리기"]').isDisabled())
    const preview = await page.locator('.creation-preview dd').first().innerText()
    await shot('creation')
    await act('#creation-submit')
    await page.locator('#character-slots').getByText(name, { exact: true }).waitFor()
    const progress = store.read(name, name)
    const starting = deriveStats(progress)
    assert.equal(preview, starting.maxHp + ' / ' + starting.maxMp)
    progress.level = 40
    progress.inventory.experiencePotion = 1
    progress.quickbar[1] = 'experiencePotion'
    progress.hp = deriveStats(progress).maxHp
    progress.mp = deriveStats(progress).maxMp
    store.write({ name, owner: name, slot: 0 }, progress)
    await act('#start-character')
    await page.locator('#hud-name').filter({ hasText: name }).waitFor()
    await act('#stat-toggle')
    await page.locator('#stat-points').getByText('남은 포인트 1').waitFor()
    await shot('stats')
    await act('#stat-list [aria-label="' + primary + ' 1점 배분"]')
    await page.locator('#stat-points').getByText('남은 포인트 0').waitFor()
    await act('[aria-label="상태창 닫기"]')
    await act('#quickbar button:nth-child(2)')
    await page.locator('#buffs [title="경험치 물약"]').waitFor()
    await shot('potion')
    if (!phone) {
      await act('#stat-toggle')
      await act('#leave-game')
      await page.locator('#roster').waitFor()
      const remaining = store.read(name, name)
      remaining.buffs.experience = 29_900
      store.write({ name, owner: name, slot: 0 }, remaining)
      await act('#start-character')
      await page.locator('#buffs .expiring[title="경험치 물약"]').waitFor()
      await act('#stat-toggle')
      await act('#leave-game')
      await page.locator('#roster').waitFor()
      const { creationPending, ...legacy } = store.read(name, name)
      await writeFile(resolve(dir, digest(name) + '.json'), JSON.stringify({ ...legacy, level: 32, name, owner: name, slot: 0 }))
      await act('#start-character')
      await page.locator('#stat-dialog[open] #stat-points').getByText('생성 보너스 12점 · 성장 점수 0점').waitFor()
      await act('#stat-list [aria-label="힘 1점 배분"]')
      await page.locator('#stat-points').getByText('생성 보너스 11점 · 성장 점수 0점').waitFor()
      await act('#leave-game')
      await page.locator('#roster').waitFor()
      await act('#start-character')
      await page.locator('#hud-name').filter({ hasText: name }).waitFor()
      assert.ok(!await page.locator('#stat-dialog').isVisible())
      assert.equal(store.read(name, name).allocated.strength, 1)
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('PC·폰 생성 미리보기와 저장 수치 대조, 40레벨 1점 배분, 퀵바 물약과 타이머 확인 · 6장')
} finally {
  await browser.close()
  await server.close()
  await rm(dir, { recursive: true, force: true })
}
