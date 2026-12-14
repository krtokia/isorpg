import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { addToBag } from '../server/src/bag.js'
import { ProgressStore, starterProgress } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { MAP_COMBAT, MONSTERS } from '../shared/src/content.js'
import type { MonsterKind } from '../shared/src/content.js'
import { equipDestination } from '../shared/src/gear.js'
import { isMonsterWalkable } from '../shared/src/map.js'
import { neighbors } from '../shared/src/path.js'
import { deriveStats } from '../shared/src/stats.js'
import { ZONES } from '../shared/src/zones.js'
import { Traveler } from './browser-traveler.js'

await mkdir('.scratch', { recursive: true })
await mkdir('docs/screens', { recursive: true })
const folder = await mkdtemp(resolve('.scratch/screens14-'))
const store = new ProgressStore(folder)
const server = await startServer({ port: 0, dataDir: folder, random: () => .5, lootRandom: () => .1 })
const browser = await chromium.launch()
const errors: Error[] = []

function prepChar(level: number, tile: { x: number; y: number }, job: 'keeper' | 'weaver' = 'keeper') {
  const data = starterProgress(job, job === 'keeper'
    ? { strength: 6, vitality: 6, agility: 0, magic: 0, mana: 0 }
    : { strength: 0, vitality: 2, agility: 0, magic: 6, mana: 4 })
  data.level = level
  data.tile = tile
  data.gear[0].item = job === 'keeper' ? 'sootSaber' : 'crystalStaff'
  data.gear[0].level = 6
  data.gear[1].item = 'basaltMantle'
  data.gear[1].level = 4
  for (const item of ['farmland_belt', 'forest_greaves', 'deadlands_ring'] as const) {
    addToBag(data, item)
    data.equipped[equipDestination(data.equipped, item)] = data.gear.at(-1)!.id
  }
  if (job === 'keeper') {
    addToBag(data, 'reflect_shield')
    data.equipped.shield = data.gear.at(-1)!.id
  } else {
    addToBag(data, 'mana_helm')
    data.equipped.helm = data.gear.at(-1)!.id
  }
  data.inventory = { rice_ball: 3, tree_sap: 5, revive_stone: 2, royalTonic: 30 }
  data.buffs = { food_hp: 480_000 }
  data.hp = deriveStats(data, 0).maxHp
  data.mp = deriveStats(data, 0).maxMp
  return data
}

try {
  // 1. Capture all 4 zones (desktop) + Farmland & Outpost on phone
  const zoneCaptures: { id: string; tile: { x: number; y: number }; target: MonsterKind; name: string; mobile?: boolean }[] = [
    { id: 'zone-farmland', tile: { x: 46, y: 29 }, target: 'scarecrow', name: '경작정찰' },
    { id: 'zone-forest', tile: { x: 27, y: 58 }, target: 'forest_wolf', name: '숲정찰' },
    { id: 'zone-deadlands', tile: { x: 35, y: 14 }, target: 'zombie', name: '사령정찰' },
    { id: 'zone-outpost', tile: { x: 70, y: 53 }, target: 'shield_trooper', name: '주둔정찰' },
    { id: 'farmland', tile: { x: 46, y: 29 }, target: 'scarecrow', name: '폰경작', mobile: true },
  ]

  for (const cap of zoneCaptures) {
    const mobile = !!cap.mobile
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile })
    page.setDefaultTimeout(8000)
    page.on('pageerror', e => errors.push(e))
    const data = prepChar(28, cap.tile, cap.id === 'zone-deadlands' ? 'weaver' : 'keeper')
    const traveler = new Traveler(page, store, new Map([[cap.name, data]]), mobile)
    await traveler.join('http://127.0.0.1:' + server.port, cap.name)

    // Verify area name & recommended level shown in HUD
    const areaText = await page.locator('#area-name').innerText()
    assert(areaText.includes('Lv.'), `권장 레벨 누락: ${areaText}`)
    assert(await page.locator('#food-time').isVisible(), '주먹밥 버프 배지 미표시')

    // Click nearby zone monster so target card shows race/size/recommended level
    const mob = traveler.state!.monsters.find(m => m.kind === cap.target)
    if (mob) {
      const pt = traveler.screen(mob, cap.target)
      if (mobile) await page.touchscreen.tap(pt.x, pt.y)
      else await page.mouse.click(pt.x, pt.y)
      await page.waitForTimeout(350)
    }
    const mode = mobile ? 'phone' : 'desktop'
    await page.screenshot({ path: `docs/screens/ed14-${cap.id}-${mode}.png` })
    await page.close()
  }

  // 2. Capture Rewards Bag/Equipment Modal (desktop)
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(8000)
    page.on('pageerror', e => errors.push(e))
    const data = prepChar(28, { x: 31, y: 32 }, 'keeper')
    addToBag(data, 'mana_helm')
    const traveler = new Traveler(page, store, new Map([['보상확인', data]]), false)
    await traveler.join('http://127.0.0.1:' + server.port, '보상확인')
    await page.locator('#inventory-toggle').click()
    await page.waitForTimeout(250)
    await page.screenshot({ path: 'docs/screens/ed14-rewards-desktop.png' })
    await page.close()
  }

  // 3. Capture all 4 boss telegraph scenes + stun (desktop & phone)
  const bossScenes: { boss: MonsterKind; file: string; waitFor: 'warning' | 'treant_heal' | 'stun'; mobile?: boolean; name: string }[] = [
    { boss: 'tiller_machine', file: 'ed14-boss-tiller-desktop.png', waitFor: 'warning', name: '기계도전' },
    { boss: 'tiller_machine', file: 'ed14-boss-tiller-phone.png', waitFor: 'warning', mobile: true, name: '폰기계' },
    { boss: 'treant', file: 'ed14-boss-treant-desktop.png', waitFor: 'treant_heal', name: '정령도전' },
    { boss: 'necromancer', file: 'ed14-boss-necromancer-desktop.png', waitFor: 'warning', name: '강령도전' },
    { boss: 'cinderKnight', file: 'ed14-boss-cinder-desktop.png', waitFor: 'warning', name: '흑기도전' },
    { boss: 'cinderKnight', file: 'ed14-stun-desktop.png', waitFor: 'stun', name: '기절확인' },
    { boss: 'cinderKnight', file: 'ed14-stun-phone.png', waitFor: 'stun', mobile: true, name: '폰기절' },
  ]

  for (const scene of bossScenes) {
    const mobile = !!scene.mobile
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile })
    page.setDefaultTimeout(10000)
    page.on('pageerror', e => errors.push(e))
    const spawn = MAP_COMBAT.field.spawns.find(s => s.kind === scene.boss)!.at
    const stand = neighbors(spawn, p => isMonsterWalkable(p, 'field'))[0]
    const data = prepChar(50, stand, 'keeper')
    data.quickbar = ['rice_ball', 'tree_sap', 'royalTonic', null, null, null]
    const traveler = new Traveler(page, store, new Map([[scene.name, data]]), mobile)
    await traveler.join('http://127.0.0.1:' + server.port, scene.name)

    const boss = traveler.state!.monsters.find(m => m.kind === scene.boss)!
    // Click boss so target card is visible (and for treant, drop HP to trigger root_heal)
    const pt = traveler.screen(boss, scene.boss)
    if (mobile) await page.touchscreen.tap(pt.x, pt.y)
    else await page.mouse.click(pt.x, pt.y)

    if (scene.waitFor === 'warning') {
      await traveler.wait(
        s => s.monsters.some(m => m.kind === scene.boss && !!m.warning),
        `${scene.boss} 예고 대기`,
        15000,
      )
      await page.waitForTimeout(160)
    } else if (scene.waitFor === 'treant_heal') {
      // Wait until treant HP drops below 55% and summons treant_root / enters healing
      await traveler.wait(
        s => s.monsters.some(m => m.kind === 'treant_root') || s.monsters.some(m => m.kind === 'treant' && !!m.healing),
        '나무정령 뿌리 치유 대기',
        30000,
      )
      await page.waitForTimeout(160)
    } else if (scene.waitFor === 'stun') {
      await traveler.wait(
        s => (s.self.stunnedMs ?? 0) > 200,
        '흑기사 기절 대기',
        18000,
      )
      await page.waitForTimeout(120)
      assert(await page.locator('#stun-badge').isVisible(), '기절 HUD 배지 미표시')
    }

    await page.screenshot({ path: `docs/screens/${scene.file}` })
    await page.close()
  }

  assert.deepEqual(errors, [])
  console.log(`14판 캡처 ${zoneCaptures.length + 1 + bossScenes.length}장 완료 (오류 0건 · 구역 ${ZONES.length}곳 · 보스 4종 · 기절 · 폰 화면)`)
} finally {
  await browser.close()
  await server.close()
  await rm(folder, { recursive: true, force: true })
}
