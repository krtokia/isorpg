import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { Traveler } from './browser-traveler.js'
import { hunter } from './hideout-balance.js'

const scenes = [
  ['store','창고',13,10,33,'약탈품 창고'],
  ['camp','숙영',18,23,23,'안쪽 숙영지'],
  ['guard','경계',23,10,8,'두목 방 앞'],
  ['chief','두목',25,37,7,'두목 방'],
] as const
await mkdir('.scratch', { recursive: true })
const browser = await chromium.launch()
const dir = await mkdtemp(resolve('.scratch/hideout-screens-'))
try {
  for (const phone of [false,true]) for (const [key,label,level,x,y,section] of scenes) {
    const server = await startServer({ port: 0, dataDir: dir })
    const page = await browser.newPage({ viewport: phone ? { width:390, height:844 } : { width:1280, height:800 }, isMobile: phone, hasTouch: phone })
    const errors: Error[] = []
    page.on('pageerror', error => errors.push(error))
    try {
      const name = label + (phone ? '정찰병' : '탐험가')
      const p = hunter(key === 'chief' ? 'weaver' : 'keeper',level,'hideout',{ x,y })
      if (key === 'store') p.gear.push({ id: p.nextGearId++, item: 'gold_earring', level: 0 })
      const traveler = new Traveler(page,new ProgressStore(dir),new Map([[name,p]]),phone)
      await traveler.join('http://127.0.0.1:' + server.port,name)
      assert.equal(await page.locator('#area-name').textContent(),'강도 소굴')
      assert((await page.locator('#area-type').textContent())?.includes(section))
      const place = await page.locator('.place').boundingBox()
      const actions = await page.locator('.top-actions').boundingBox()
      assert(place && actions && place.x + place.width <= actions.x)
      if (key === 'chief') {
        const boss = traveler.state!.monsters.find(m => m.kind === 'bandit_chief')!
        await traveler.attack(boss)
        await traveler.wait(s => s.monsters.some(m => m.kind === 'bandit_chief' && m.warning?.pattern === 'knife_fan'),'칼 뿌리기 예고')
        await page.waitForTimeout(170)
        assert((await page.locator('#target-kind').textContent())?.includes('예고'))
      } else {
        await page.waitForTimeout(350)
      }
      const path = 'docs/screens/ed16-' + key + (phone ? '-phone.png' : '-desktop.png')
      await page.screenshot({ path })
      if (key === 'store') {
        await page.locator('#inventory-toggle').click()
        const earring = page.locator('#inventory li').filter({ hasText: '금귀걸이' })
        assert.match(await earring.innerText(), /강화 주문서·보스 고유 장비 드랍 확률 상대 \+10% \(중복 안 됨\)/)
      }
      assert.deepEqual(errors,[])
      console.log(path)
    } finally {
      await page.close()
      await server.close()
    }
  }
} finally {
  await browser.close()
  await rm(dir,{ recursive:true, force:true })
}
