import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { addToBag } from '../server/src/bag.js'
import { starterProgress, ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { equipDestination, GEAR_SLOTS } from '../shared/src/gear.js'
import { MERCHANT } from '../shared/src/map.js'
import { enterBrowserFixture } from './browser-entry.js'

await mkdir('.scratch', { recursive: true })
const folder = await mkdtemp(resolve('.scratch/gear-screens-'))
const store = new ProgressStore(folder)
const server = await startServer({ port: 0, dataDir: folder })
const browser = await chromium.launch()
try {
  const errors: Error[] = []
  for (const mode of ['desktop', 'phone'] as const) {
    const mobile = mode === 'phone'
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile })
    page.on('pageerror', err => errors.push(err))
    const job = mobile ? 'weaver' : 'keeper'
    const data = starterProgress(job)
    data.tile = { x: MERCHANT.x - 1, y: MERCHANT.y }
    data.gold = 260
    data.level = 12
    for (const item of ['chainHelm', 'chainGloves', 'leatherGreaves', 'leatherBoots',
      'vitalBelt', 'manaNecklace', 'strengthRing', 'agilityRing'] as const) {
      addToBag(data, item)
      data.equipped[equipDestination(data.equipped, item)] = data.gear.at(-1)!.id
    }
    addToBag(data, 'clothHood')
    addToBag(data, 'coatScript')
    await enterBrowserFixture(page, `http://127.0.0.1:${server.port}`, mobile ? '가을마법사' : '가을기사', store, data)
    const act = (control: ReturnType<typeof page.locator>) => mobile ? control.tap() : control.click()
    const shot = (scene: string) => page.screenshot({ path: `docs/screens/ed8-${scene}-${mode}.png` })
    await act(page.getByRole('button', { name: '가방', exact: true }))
    const cells = await page.locator('#gear-slots button').evaluateAll(buttons => buttons.map(b => {
      const { x, y, right, bottom } = b.getBoundingClientRect()
      return { x, y, right, bottom }
    }))
    assert.equal(cells.length, GEAR_SLOTS.length)
    for (const [index, a] of cells.entries()) {
      assert(a.x >= 0 && a.y >= 0 && a.right <= viewport.width && a.bottom <= viewport.height)
      assert(cells.slice(index + 1).every(b => a.x >= b.right || b.x >= a.right || a.y >= b.bottom || b.y >= a.bottom))
    }
    await shot('equipment')
    await act(page.getByRole('button', { name: '투구 칸 · 사슬 투구 해제' }))
    await page.getByRole('button', { name: '투구 빈 칸' }).waitFor()
    await act(page.locator('#item-list').getByText('사슬 투구', { exact: true }))
    await page.getByRole('button', { name: '투구 칸 · 사슬 투구 해제' }).waitFor()
    const hood = page.locator('#item-list .item').filter({ hasText: '천 두건' })
    assert.match(await hood.innerText(), /방어 −2, 마나 \+1/)
    await hood.scrollIntoViewIfNeeded()
    await shot('bag')
    await act(page.getByRole('button', { name: '방어구 주문서 사용' }))
    const options = page.locator('#selection-options button')
    await options.first().waitFor()
    assert.equal(await options.count(), 6)
    assert.doesNotMatch(await options.allTextContents().then(list => list.join(' ')), /반지|목걸이|벨트|단검|지팡이/)
    await act(options.filter({ hasText: '사슬 투구' }))
    await page.getByRole('button', { name: '투구 칸 · +1 사슬 투구 해제' }).waitFor()
    await act(page.locator('#inventory-close'))
    // The character starts one tile west of the merchant.
    const zoom = mobile ? 1 : 1.22
    const x = viewport.width / 2 + 32 * zoom, y = viewport.height / 2 - 2 * zoom
    if (mobile) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    const shopHood = page.locator('#shop-list .item').filter({ hasText: '천 두건' })
    await shopHood.waitFor()
    assert.match(await shopHood.innerText(), /방어 −3, 마나 \+1/)
    await shopHood.scrollIntoViewIfNeeded()
    await shot('shop')
    await act(page.getByRole('button', { name: '천 두건 구매' }))
    await page.locator('#shop-feedback').filter({ hasText: '천 두건' }).waitFor()
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log('PC·폰 장비 배치, 해제·장착, 비교, 강화 대상, 상점 구매 확인. 6장 저장.')
} finally {
  await browser.close()
  await server.close()
  await rm(folder, { recursive: true, force: true })
}
