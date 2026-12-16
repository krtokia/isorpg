import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import { MANOR, SPAWN } from '../shared/src/map.js'
import { Traveler } from './browser-traveler.js'
import { seeded } from './hideout-balance.js'
import { manorHunter } from './manor-balance.js'

const scenes = [
  ['entrance','죽음의 땅','field',{x:MANOR.at.x,y:MANOR.at.y+2}],
  ['garden','시든 정원','manor',{x:14,y:33}],
  ['library','서재','manor',{x:14,y:20}],
  ['gallery','갑옷 복도','manor',{x:13,y:11}],
  ['split','마녀의 방','manor',{x:33,y:7}],
  ['bless','축복','field',SPAWN],
  ['ward','보호','field',SPAWN],
  ['gear','장미 문장','manor',{x:9,y:36}],
] as const
await mkdir('.scratch',{ recursive:true })
const dir = await mkdtemp(resolve('.scratch/manor-screens-'))
const browser = await chromium.launch()
try {
  for (const phone of [false,true]) for (const [key,label,map,tile] of scenes) {
    const server = await startServer({ port:0, dataDir:dir, random:seeded(71) })
    const viewport = phone ? { width:390, height:844 } : { width:1280, height:800 }
    const page = await browser.newPage({ viewport,isMobile:phone,hasTouch:phone })
    const errors: Error[] = []
    page.on('pageerror',e => errors.push(e))
    try {
      const name = label.replaceAll(' ','') + (phone ? '정찰병' : '탐험가')
      const p = manorHunter('keeper',40,map,tile)
      if (key === 'gear') {
        for (const slot of ['armor','helm','gloves','greaves','boots','weapon'] as const) {
          const g = p.gear.find(g => g.id === p.equipped[slot])!
          g.item = slot === 'weapon' ? 'manor_blade' : `manor_${slot}`
        }
      }
      p.inventory.bless_blade = p.inventory.ward_coat = 1
      const traveler = new Traveler(page,new ProgressStore(dir),new Map([[name,p]]),phone)
      await traveler.join('http://127.0.0.1:' + server.port,name)
      if (key === 'split') {
        // Capture the live warning after the server replaces the original target.
        const end = Date.now() + 25000
        while (!traveler.state!.monsters.some(m => m.warning?.pattern === 'witch_split') && Date.now() < end) {
          await page.waitForTimeout(100)
        }
        assert.equal(traveler.state!.monsters.filter(m => m.warning?.pattern === 'witch_split').length,3)
        await page.waitForTimeout(250)
      } else if (key === 'bless' || key === 'ward') {
        await page.locator('#inventory-toggle').click()
        await page.getByRole('button',{ name:key === 'bless' ? '축복 무기 주문서 사용' : '보호 방어구 주문서 사용', exact:true }).click()
        const choices = page.locator('#selection-options')
        await choices.getByRole('button',{ name:key === 'bless' ? /사냥꾼의 장검/ : /판금갑옷/ }).click()
        const detail = await page.locator('#selection-detail').innerText()
        assert.match(detail,key === 'bless' ? /\+7~\+9.*50%[\s\S]*사라집니다/ : /\+5.*50%[\s\S]*유지됩니다/)
        const box = await page.locator('#selection').boundingBox()
        assert(box && box.x >= 0 && box.x+box.width <= viewport.width && box.y >= 0 && box.y+box.height <= viewport.height)
      } else {
        if (key !== 'gear') assert((await page.locator(key === 'entrance' ? '#area-name' : '#area-type').innerText()).includes(label))
        await page.waitForTimeout(200)
      }
      const place = await page.locator('.place').boundingBox()
      const actions = await page.locator('.top-actions').boundingBox()
      assert(place && actions && place.x + place.width <= actions.x)
      const path = `docs/screens/ed17-${key}-${phone ? 'phone' : 'desktop'}.png`
      await page.screenshot({ path })
      assert.deepEqual(errors,[])
      console.log(path)
    } finally {
      await page.close()
      await server.close()
    }
  }
} finally {
  await browser.close()
  await rm(dir,{ recursive:true,force:true })
}
