import { RACE_NAMES } from '../shared/src/combat.js'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { addToBag } from '../server/src/bag.js'
import { ProgressStore, starterProgress } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { MAP_COMBAT, MONSTERS } from '../shared/src/content.js'
import { isMonsterWalkable, MERCHANT } from '../shared/src/map.js'
import { SIZE_NAMES } from '../shared/src/melee.js'
import { deriveStats } from '../shared/src/stats.js'
import { Traveler } from './browser-traveler.js'

await mkdir('.scratch', { recursive: true })
const dir = await mkdtemp(resolve('.scratch/screens12-'))
const store = new ProgressStore(dir)
const server = await startServer({ port: 0, dataDir: dir, random: () => .5 })
const browser = await chromium.launch()
const errors: Error[] = []
try {
  for (const mobile of [false, true]) {
    const mode = mobile ? 'phone' : 'desktop'
    for (const scene of ['equipment', 'caveBat', 'silkSpider', 'stoneBear'] as const) {
      const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        isMobile: mobile, hasTouch: mobile })
      page.on('pageerror', e => errors.push(e))
      const data = starterProgress('keeper', { strength: 6, vitality: 6, magic: 0, mana: 0, agility: 0 })
      const name = (mobile ? '달빛' : '햇빛') + { equipment: '대장장이', caveBat: '정찰병', silkSpider: '길잡이', stoneBear: '추적자' }[scene]
      data.level = 25
      addToBag(data, 'ironShield')
      data.equipped.shield = data.gear.at(-1)!.id
      addToBag(data, 'quarryBlade')
      addToBag(data, 'sootSaber')
      data.equipped.weapon = data.gear.at(-1)!.id
      data.tile = { x: MERCHANT.x - 1, y: MERCHANT.y }
      if (scene !== 'equipment') {
        data.map = 'vault'
        const at = MAP_COMBAT.vault.spawns.find(s => s.kind === scene)!.at
        const approaches = [{ x: at.x - 3, y: at.y }, { x: at.x, y: at.y + 3 }, { x: at.x + 3, y: at.y }]
        data.tile = approaches.find(p => isMonsterWalkable(p, 'vault'))!
        data.gear[1].level = 40
      }
      data.hp = deriveStats(data).maxHp
      const traveler = new Traveler(page, store, new Map([[name, data]]), mobile)
      await traveler.join('http://127.0.0.1:' + server.port, name)
      const shot = (subject: string) => page.screenshot({ path: `docs/screens/ed12-${subject}-${mode}.png` })
      if (scene === 'equipment') {
        await page.locator('#inventory-toggle').click()
        const shield = page.locator('[data-slot="shield"]')
        assert.match(await shield.innerText(), /철 방패/)
        assert.equal(await page.locator('#gear-slots button').count(), 13)
        const shieldBox = await shield.boundingBox()
        const portrait = await page.locator('#gear-portrait').boundingBox()
        assert(shieldBox && portrait && shieldBox.x + shieldBox.width <= portrait.x)
        await shot('equipment')
        const row = page.locator('#item-list .item').filter({ hasText: '채석 대검' })
        await row.scrollIntoViewIfNeeded()
        assert.match(await row.innerText(), /작은 몹.*큰 몹.*공속 느림/s)
        assert.match(await row.innerText(), /교체.*공속 −12%p/s)
        await shot('compare')
        await row.getByRole('button').click()
        await shield.filter({ hasText: '양손 사용 중' }).waitFor()
        await page.locator('#inventory-close').click()
        await traveler.visitShop()
        const stock = page.locator('#shop-list .item').filter({ hasText: '연습 대검' })
        assert.match(await stock.innerText(), /큰 몹.*교체/s)
        await stock.evaluate(el => el.scrollIntoView({ block: 'center' }))
        await shot('shop')
      } else {
        for (let attempt = 0; attempt < 8; attempt++) {
          const target = traveler.state!.monsters.find(m => m.kind === scene)!
          const point = traveler.screen(target, scene)
          const y = point.y + (scene === 'silkSpider' ? 8 : scene === 'caveBat' ? -5 : 0)
          if (mobile) await page.touchscreen.tap(point.x, y)
          else await page.mouse.click(point.x, y)
          await page.waitForTimeout(140)
          if (await page.locator('#target-name').textContent() === MONSTERS[scene].name) break
        }
        await page.locator('#target-name').filter({ hasText: MONSTERS[scene].name }).waitFor({ timeout: 2000 })
        assert.equal(await page.locator('#target-kind').innerText(), [SIZE_NAMES[MONSTERS[scene].size], RACE_NAMES[MONSTERS[scene].race]].join(' · '))
        await shot(scene)
      }
      await page.close()
    }
  }
  assert.deepEqual(errors, [])
  console.log('PC·폰 방패 칸, 가방·상점 비교, 양손 잠금 및 새 몹 세 종류의 대상 정보 확인. 12장 저장.')
} finally {
  await browser.close()
  await server.close()
  await rm(dir, { recursive: true, force: true })
}
