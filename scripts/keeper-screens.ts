import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { ProgressStore, starterProgress } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { MERCHANT } from '../shared/src/map.js'
import { SKILLS } from '../shared/src/skills.js'
import { deriveStats } from '../shared/src/stats.js'
import { Traveler } from './browser-traveler.js'

await mkdir('.scratch', { recursive: true })
const browser = await chromium.launch()
const folder = await mkdtemp(resolve('.scratch/screens15-'))
const server = await startServer({ port: 0, dataDir: folder })
const store = new ProgressStore(folder)
try {
  for (const phone of [false, true]) {
    const name = phone ? '숨결기사' : '투혼기사'
    const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      isMobile: phone, hasTouch: phone })
    const errors: Error[] = []
    page.on('pageerror', error => errors.push(error))
    const p = starterProgress('keeper', { strength: 6, vitality: 6, agility: 0, mana: 0, magic: 0 })
    p.level = 40
    p.tile = { x: MERCHANT.x - 1, y: MERCHANT.y + 1 }
    p.skills = ['rattle', 'ember_will', 'kilnHide', 'ash_breath', 'blood_rush']
    p.wards = { ember_will: SKILLS.ember_will.effect.duration, kilnHide: SKILLS.kilnHide.effect.duration, ash_breath: SKILLS.ash_breath.effect.duration }
    p.buffs = { wind: 270000, spark: 250000, food_hp: 550000 }
    p.inventory = { flintPulse: 2, royalTonic: 10 }
    p.quickbar = [...p.skills, 'flintPulse', 'royalTonic', null, null, null]
    p.hp = deriveStats(p).maxHp
    const traveler = new Traveler(page, store, new Map([[name, p]]), phone)
    await traveler.join('http://127.0.0.1:' + server.port, name)
    await page.locator('.quick-item').nth(4).click()
    await traveler.wait(state => !!state.self.wards.blood_rush && state.self.inventory.flintPulse === 1, '피의 질주 시전')
    assert.equal(await page.locator('#buffs [role=img]:visible').count(), 7)
    const rect = await page.locator('#buffs').boundingBox()
    assert(rect && rect.height <= (phone ? 30 : 32) && rect.y < 110)
    assert(await page.locator('#buffs').evaluate(el => el.scrollWidth <= el.clientWidth))
    await page.waitForTimeout(800)
    await page.screenshot({ path: 'docs/screens/ed15-buffs-' + (phone ? 'phone' : 'desktop') + '.png' })
    await page.locator('#auto-options').click()
    assert.equal(await page.locator('#auto-blood_rush').isChecked(), false)
    await page.locator('#auto-blood_rush').check()
    await page.locator('#auto-form button[type=submit]').click()
    await traveler.wait(state => !!state.self.auto.settings.keeperBuffs?.includes('blood_rush'), '자동 사용 설정 저장')
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
  await rm(folder, { recursive: true, force: true })
}
