import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { addToBag } from '../server/src/bag.js'
import { ProgressStore, starterProgress } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { RACE_NAMES } from '../shared/src/combat.js'
import { MAP_COMBAT, MONSTERS } from '../shared/src/content.js'
import { equipDestination } from '../shared/src/gear.js'
import { isMonsterWalkable } from '../shared/src/map.js'
import { SIZE_NAMES } from '../shared/src/melee.js'
import { neighbors } from '../shared/src/path.js'
import { deriveStats } from '../shared/src/stats.js'
import { Traveler } from './browser-traveler.js'

await mkdir('.scratch', { recursive: true })
const folder = await mkdtemp(resolve('.scratch/screens13-'))
const store = new ProgressStore(folder)
let criticalScene = false, seed = 41
const server = await startServer({ port: 0, dataDir: folder, random: () => {
  if (!criticalScene) return .2
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed < 2 ** 31 ? .001 : .5
} })
const browser = await chromium.launch()
const errors: Error[] = []
const maps = { poisonToad: 'vault', skeletonSoldier: 'grotto3', darkCaster: 'grotto4', skeletonKnight: 'grotto6' } as const
try {
  for (const mobile of [false, true]) {
    const mode = mobile ? 'phone' : 'desktop'
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
    for (const scene of ['skeletonKnight', 'equipment', 'poisonToad', 'skeletonSoldier', 'darkCaster'] as const) {
      criticalScene = false
      seed = 41
      const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile })
      page.setDefaultTimeout(6000)
      page.on('pageerror', e => errors.push(e))
      const data = starterProgress('keeper', { strength: 6, vitality: 6, agility: 0, magic: 0, mana: 0 })
      data.level = 34
      const name = (mobile ? '달' : '해') + (scene === 'equipment' ? '장비상' : MONSTERS[scene].name.replaceAll(' ', '') + '정찰')
      if (scene === 'equipment') {
        for (const item of ['mithrilKnife', 'abyssKnife', 'gladius', 'damascus', 'rapier', 'zweihander', 'morningStar', 'silverAxe'] as const) addToBag(data, item)
        for (const item of ['plateHelm','leatherGloves','chainGreaves','plateBoots','squareShield','hideBelt','lifeNecklace',
          'redEarring','copperEarring','guardRing','strengthRing'] as const) {
          addToBag(data, item)
          data.equipped[equipDestination(data.equipped, item)] = data.gear.at(-1)!.id
        }
        data.equipped.weapon = data.gear.find(g => g.item === 'rapier')!.id
        data.gear[1].item = 'basaltMantle'
      } else {
        data.map = maps[scene]
        const camp = MAP_COMBAT[data.map].spawns.find(s => s.kind === scene)!.at
        data.tile = neighbors(camp, t => isMonsterWalkable(t, data.map))[0]
        data.gear[0].item = scene === 'skeletonKnight' ? 'silverAxe' : 'morningStar'
        data.gear[1].item = 'basaltMantle'
        data.gear[1].level = 4
      }
      data.hp = deriveStats(data).maxHp
      const traveler = new Traveler(page, store, new Map([[name, data]]), mobile)
      await traveler.join('http://127.0.0.1:' + server.port, name)
      const shot = (subject: string) => page.screenshot({ path: `docs/screens/ed13-${subject}-${mode}.png` })
      if (scene === 'equipment') {
        await page.locator('#inventory-toggle').click()
        const slots = page.locator('#gear-slots button')
        assert.equal(await slots.count(), 13)
        assert.match(await page.locator('#bag-space').innerText(), /\/44$/)
        assert.match(await slots.nth(0).innerText(), /레이피어/)
        const cells = await slots.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()))
        for (const [i, a] of cells.entries()) {
          assert(a.left >= 0 && a.right <= viewport.width && a.top >= 0 && a.bottom <= viewport.height)
          assert(cells.slice(i + 1).every(b => a.right <= b.left || a.left >= b.right || a.top >= b.bottom || a.bottom <= b.top))
        }
        await shot('equipment')
        for (const [section, label] of [['blades','글라디우스'], ['heavy','모닝스타']]) {
          await page.locator('#item-list .item').filter({ has: page.getByText(label, { exact: true }) })
            .evaluate(el => el.scrollIntoView({ block: 'center' }))
          await shot(section)
        }
        await page.locator('#inventory-close').click()
        await page.locator('#stat-toggle').click()
        await page.locator('#stat-dialog').getByText('마법 치명타', { exact: true }).waitFor()
        await shot('stats')
      } else {
        const target = traveler.state!.monsters.find(m => m.kind === scene)!
        for (let attempt = 0; attempt < 8; attempt++) {
          const current = traveler.state!.monsters.find(m => m.id === target.id)!
          const point = traveler.screen(current, scene)
          const y = point.y + (scene === 'poisonToad' ? 7 : -8)
          if (mobile) await page.touchscreen.tap(point.x, y)
          else await page.mouse.click(point.x, y)
          await page.waitForTimeout(170)
          if (await page.locator('#target-name').textContent() === MONSTERS[scene].name) break
        }
        assert.equal(await page.locator('#target-name').innerText(), MONSTERS[scene].name)
        assert.equal(await page.locator('#target-kind').innerText(), SIZE_NAMES[target.size] + ' · ' + RACE_NAMES[target.race])
        if (scene === 'poisonToad') await page.locator('#poison-time').waitFor()
        if (scene === 'skeletonKnight') {
          // Bias the seeded rolls for the capture only. Wait for a real hit on the selected target.
          criticalScene = true
          await traveler.wait(s => s.events.some(e => e.kind === 'hit' && e.critical && e.target === target.id), '은도끼 치명타', 15000)
          await page.waitForTimeout(100)
        }
        await shot(scene)
      }
      await page.close()
    }
  }
  assert.deepEqual(errors, [])
  console.log('PC·폰 13칸·가방·무기·상태창·새 몹 4종의 대상 정보·독·치명타 16장 확인')
} finally {
  await browser.close()
  await server.close()
  await rm(folder, { recursive: true, force: true })
}
