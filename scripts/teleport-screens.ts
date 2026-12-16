import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { RULES } from '../shared/src/generated/tables.js'
import { SPAWN } from '../shared/src/map.js'
import { DESTINATIONS } from '../shared/src/travel.js'
import { Traveler } from './browser-traveler.js'
import { seeded } from './hideout-balance.js'
import { manorHunter } from './manor-balance.js'

await mkdir('.scratch', { recursive: true })
const dir = await mkdtemp(resolve('.scratch/teleport-screens-'))
const browser = await chromium.launch()
try {
  for (const phone of [false, true]) {
    const server = await startServer({ port: 0, dataDir: dir, random: seeded(71) })
    const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }
    const page = await browser.newPage({ viewport, isMobile: phone, hasTouch: phone })
    const errors: Error[] = []
    page.on('pageerror', e => errors.push(e))
    const shot = async (key: string) => {
      const path = `docs/screens/ed18-${key}-${phone ? 'phone' : 'desktop'}.png`
      await page.screenshot({ path })
      console.log(path)
    }
    const fits = async () => {
      const box = await page.locator('#selection').boundingBox()
      assert(box && box.x >= 0 && box.x + box.width <= viewport.width && box.y >= 0 && box.y + box.height <= viewport.height)
    }
    try {
      const name = phone ? '순간이동정찰병' : '순간이동탐험가'
      const p = manorHunter('keeper', 40, 'field', SPAWN)
      p.inventory = { teleport_scroll: 3, bless_teleport: 2 }
      const traveler = new Traveler(page, new ProgressStore(dir), new Map([[name, p]]), phone)
      await traveler.join('http://127.0.0.1:' + server.port, name)
      await page.locator('#inventory-toggle').click()
      await page.getByRole('button', { name: '축복 순간이동 주문서 사용', exact: true }).scrollIntoViewIfNeeded()
      await shot('bag')
      await page.getByRole('button', { name: '축복 순간이동 주문서 사용', exact: true }).click()
      await fits()
      await shot('groups')
      const choices = page.locator('#selection-options')
      await choices.getByRole('button', { name: /^사냥터/ }).click()
      await fits()
      await shot('hunts')
      await choices.getByRole('button', { name: /뒤로/ }).click()
      await choices.getByRole('button', { name: /^보스 앞/ }).click()
      await fits()
      await shot('bosses')
      await choices.getByRole('button', { name: /^마녀/ }).click()
      const end = Date.now() + 8000
      while (traveler.state!.self.inventory.bless_teleport !== 1 && Date.now() < end) await page.waitForTimeout(100)
      assert.equal(await page.locator('#area-name').innerText(), '마녀의 저택')
      const self = traveler.state!.players.find(v => v.name === name)!
      assert.deepEqual({ x: self.x, y: self.y }, { ...DESTINATIONS.boss_witch.at })
      await page.locator('#inventory-toggle').click()
      await page.waitForTimeout(500)
      await shot('witch')
      await page.waitForTimeout(RULES.potion_cooldown_ms)
      const messages = page.locator('body')
      assert((await messages.innerText()).includes('마녀의 저택에 도착했습니다.'))
      await page.locator('#inventory-toggle').click()
      await page.getByRole('button', { name: '축복 순간이동 주문서 사용', exact: true }).click()
      await choices.getByRole('button', { name: /^사냥터/ }).click()
      await choices.getByRole('button', { name: /^위험한 숲/ }).click()
      await page.getByText('위험한 숲에 도착했습니다.').first().waitFor({ state: 'attached', timeout: 8000 })
      await page.getByRole('button', { name: '순간이동 주문서 사용', exact: true }).click()
      const jumped = Date.now() + 8000
      while (traveler.state!.self.inventory.teleport_scroll !== 2 && Date.now() < jumped) await page.waitForTimeout(100)
      assert.equal(traveler.state!.self.inventory.teleport_scroll, 2)
      assert.equal(await page.getByText('귀환했습니다').count(), 0)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
      await server.close()
    }
  }
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
