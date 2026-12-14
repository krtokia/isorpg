import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { addToBag } from '../server/src/bag.js'
import { ProgressStore, starterProgress } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { FLOORS } from '../shared/src/floors.js'
import { TROPHIES } from '../shared/src/boss-gear.js'
import { floorEntrance, floorPoint, MERCHANT } from '../shared/src/map.js'
import { equipDestination } from '../shared/src/gear.js'
import { deriveStats } from '../shared/src/stats.js'
import { Traveler } from './browser-traveler.js'

await mkdir('.scratch', { recursive: true })
const dir = await mkdtemp(resolve('.scratch/screens10-'))
const store = new ProgressStore(dir)
const server = await startServer({ port: 0, dataDir: dir, random: () => .5 })
const browser = await chromium.launch()
try {
  const errors: Error[] = []
  for (const depth of [1, 6, 9, 10]) {
    const f = FLOORS[depth-1]
    const mobile = depth === 6 || depth === 9
    const mode = mobile ? 'phone' : 'desktop'
    const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile, hasTouch: mobile })
    page.on('pageerror', e => errors.push(e))
    const data = starterProgress(mobile ? 'weaver' : 'keeper',
      { strength: mobile ? 0 : 2, agility: 0, vitality: 10, magic: mobile ? 2 : 0, mana: 0 })
    data.level = f.level
    data.map = f.map
    data.tile = floorPoint(f, 33, 33)
    data.gear = []
    data.nextGearId = 1
    const kit = depth === 1 ? ['ashMail', 'duskBrand', 'chainHelm'] as const
      : ['basaltMantle', mobile ? 'crystalStaff' : 'basaltBrand', 'plateHelm', 'plateGloves', 'plateGreaves', 'plateBoots'] as const
    for (const item of kit) {
      addToBag(data, item)
      const gear = data.gear.at(-1)!
      gear.level = depth === 1 ? 2 : 4
      data.equipped[equipDestination(data.equipped, item)] = gear.id
    }
    data.inventory = { [f.stone]: 2, royalTonic: 50 }
    data.quickbar[0] = f.stone
    data.quickbar[1] = 'royalTonic'
    for (const item of TROPHIES[f.boss]) addToBag(data, item)
    if (depth === 1 || depth === 9) {
      const trophy = data.gear.find(g => g.item === TROPHIES[f.boss][0])!
      data.equipped[equipDestination(data.equipped, trophy.item)] = trophy.id
    }
    data.hp = deriveStats(data).maxHp
    const name = '동굴탐사' + depth
    const traveler = new Traveler(page, store, new Map([[name, data]]), mobile)
    await traveler.join(`http://127.0.0.1:${server.port}`, name)
    const heal = setInterval(() => { void page.keyboard.press('2').catch(() => {}) }, 1050)
    page.once('close', () => clearInterval(heal))
    for (const offset of [32, 12, 48, 0]) {
      const boss = traveler.state!.monsters.find(m => m.kind === f.boss)!
      const at = traveler.screen(boss, f.boss)
      if (mobile) await page.touchscreen.tap(at.x, at.y-offset)
      else await page.mouse.click(at.x, at.y-offset)
      await page.waitForTimeout(160)
      if (await page.locator('#target-name').textContent() === f.name && await page.locator('#target').isVisible()) break
    }
    await page.locator('#target-name').filter({ hasText: f.name }).waitFor({ timeout: 4500 })
    await traveler.wait(s => s.monsters.some(m => m.kind === f.boss && m.warning?.pattern === f.pattern), '패턴 예고')
    await page.locator('#target-kind').filter({ hasText: '예고' }).waitFor()
    await page.waitForTimeout(180)
    const shot = (scene: string) => page.screenshot({ path: `docs/screens/ed10-${scene}-${mode}.png` })
    await shot(`floor${depth}`)
    if (depth === 1 || depth === 9) {
      await page.getByRole('button', { name: '가방', exact: true }).click()
      const last = page.locator('#item-list .trophy').last()
      clearInterval(heal)
      await last.evaluate(el => el.scrollIntoView({ block: 'end' }))
      assert.equal(await page.locator('#item-list .trophy').count(), 3)
      await shot('bag')
    }
    await page.close()
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', e => errors.push(e))
  const shopper = starterProgress('keeper')
  shopper.tile = { x: MERCHANT.x - 1, y: MERCHANT.y }
  shopper.gold = 20
  const traveler = new Traveler(page, store, new Map([['돌길손님', shopper]]))
  await traveler.join(`http://127.0.0.1:${server.port}`, '돌길손님')
  await traveler.visitShop()
  const buy = page.getByRole('button', { name: '1층 이동석 구매', exact: true })
  await buy.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'docs/screens/ed10-shop-desktop.png' })
  await buy.click()
  await traveler.wait(s => s.self.inventory.waystone1 === 1, '이동석 구매')
  await page.locator('#shop-close').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '가방', exact: true }).click()
  await page.getByRole('button', { name: '1층 이동석 사용', exact: true }).click()
  await traveler.wait(s => s.map === 'hollow', '1층 도착')
  assert.deepEqual({ x: traveler.player().x, y: traveler.player().y }, floorEntrance(FLOORS[0]))
  await page.locator('#inventory-close').click()
  await page.waitForTimeout(240)
  await page.screenshot({ path: 'docs/screens/ed10-entry-phone.png' })
  await page.close()
  assert.deepEqual(errors, [])
  console.log('4개 층에서 보스 선택·예고 확인, PC·폰 가방의 전용품 3종과 이동석 확인. 상점 구매·1층 입구 도착까지 8장 저장.')
} finally {
  await browser.close()
  await server.close()
  await rm(dir, { recursive: true, force: true })
}
