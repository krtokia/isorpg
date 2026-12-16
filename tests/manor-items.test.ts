import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { addToBag } from '../server/src/bag.js'
import { World } from '../server/src/world.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { parseMessage } from '../server/src/messages.js'
import { enhancementChance, emptyEquipment, ITEMS, MONSTERS, rollLoot, SHOP_IDS } from '../shared/src/content.js'
import type { ScrollId } from '../shared/src/content.js'
import { MERCHANT } from '../shared/src/map.js'

function setup(scroll: ScrollId, level: number, rolls: number[]) {
  const world = new World(() => .8)
  const slot = ITEMS[scroll].slot
  const item = slot === 'weapon' ? 'manor_blade' : 'manor_armor'
  const p = freshProgress()
  const id = world.addPlayer('강화공',{...p, gear:[{id:1,item,level}],equipped:{...emptyEquipment(),[slot]:1},inventory:{[scroll]:1}})
  const rng = vi.fn(() => {
    if (!rolls.length) throw Error('예상하지 않은 추가 추첨')
    return rolls.shift()!
  })
  world['random'] = rng
  const input = { type:'enhance',scroll,gearId:1,level,confirmRisk:true } as const
  const act = () => world.input(id,input)
  return {world,id,slot,rng,input,act}
}

describe('주문서 서버 판정',() => {
  it.each(['bladeScript','coatScript','bless_blade','bless_coat','ward_blade','ward_coat'] as const)('%s의 안전선·위험 경계·소모·장착을 보존한다',scroll => {
    const safe = ITEMS[scroll].slot === 'weapon' ? 6 : 4
    const blessed = scroll.startsWith('bless'), ward = scroll.startsWith('ward')
    for (const [level,roll,success] of [[safe-1,.99,true],[safe,.499999,true],[safe,.5,false]] as const) {
      const rolls = [...(level < safe ? [] : [roll]), ...(success && blessed ? [.9] : [])]
      const count = rolls.length
      const {world,id,slot,rng,act} = setup(scroll,level,rolls)
      act()
      expect(rng).toHaveBeenCalledTimes(count)
      const p = world.progress(id)!
      expect(p.inventory[scroll]).toBeUndefined()
      if (success || ward) {
        expect(p.gear[0].level).toBe(level + (success ? blessed ? 3 : 1 : 0))
        expect(p.equipped[slot]).toBe(1)
      } else {
        expect(p.gear).toHaveLength(0)
        expect(p.equipped[slot]).toBeNull()
      }
      const event = world.state(id)!.events.find(e => e.kind === 'enhance')
      expect(event).toMatchObject({success})
      if (!success && event?.kind === 'enhance') expect(event.text).toMatch(ward ? /주문서만 소모/ : /사라졌습니다/)
    }
  })

  it.each([[0,1],[.5999999,1],[.6,2],[.8999999,2],[.8999999999999999,2],[.9,3],[.9999999,3]])('축복 증가폭의 경계 %s → +%s', (roll,gain) => {
    const {world,id,act} = setup('bless_blade',5,[roll])
    act()
    expect(world.progress(id)!.gear[0].level).toBe(5+gain)
  })

  it('개별 안전선과 위조·재전송·다른 종류의 주문서를 서버에서 검증한다',() => {
    const {world,id,input,rng} = setup('bless_blade',7,[.999])
    const gear = world['players'].get(id)!.gear[0]
    gear.item = 'damascus'
    expect(enhancementChance('weapon',7,'damascus')).toBe(1)
    expect(enhancementChance('weapon',8,'damascus')).toBe(.5)
    for (const bad of [{...input,level:6},{...input,gearId:9},{...input,confirmRisk:false},
      {...input,scroll:'ward_blade' as const},{...input,scroll:'bless_coat' as const}]) {
      expect(world.input(id,bad)?.type).toBe('notice')
    }
    expect(rng).not.toHaveBeenCalled()
    expect(parseMessage(JSON.stringify({...input,scroll:'manaStone'}))).toBeUndefined()
    const packet = parseMessage(JSON.stringify({...input,success:true,gain:999}))
    expect(packet).toEqual(input)
    world.input(id,input)
    expect(world.progress(id)!.gear).toHaveLength(0)
    expect(world.input(id,input)?.type).toBe('notice')
    expect(rng).toHaveBeenCalledTimes(1)
  })

  it('특수 주문서는 상점에서 살 수 없고 보유한 주문서는 팔 수 있다',() => {
    for (const scroll of ['bless_blade','bless_coat','ward_blade','ward_coat'] as const) {
      const world = new World(() => .8), p = freshProgress()
      const id = world.addPlayer('상점손님',{...p,tile:MERCHANT,inventory:{[scroll]:1},gold:999})
      world.input(id,{type:'shopOpen'})
      world.tick(100)
      expect(SHOP_IDS).not.toContain(scroll)
      world.input(id,{type:'buy',item:scroll})
      expect(world.progress(id)!.inventory[scroll]).toBe(1)
      world.input(id,{type:'sell',item:scroll})
      expect(world.progress(id)!.gold).toBe(999+ITEMS[scroll].sell)
      expect(world.progress(id)!.inventory[scroll]).toBeUndefined()
    }
  })
})

describe('저택 드랍',() => {
  it.each([0,.34,.67,.99999])('마력석 묶음의 수량 추첨 %s',roll => {
    const rolls = [.99,.99,0,roll,.99]
    expect(rollLoot('imp',() => rolls.shift()!,'manor')).toContainEqual({kind:'item',item:'manaStone',amount:3+Math.floor(3*roll)})
    expect(rolls).toHaveLength(0)
    expect(rollLoot('mossling',() => 0).filter(d => d.kind === 'item').every(d => d.amount === 1)).toBe(true)
  })
  it('금귀걸이가 마녀의 축복 확률만 올리고 보호와 새 일반 장비는 그대로 추첨한다',() => {
    for (const [index,[item,chance]] of MONSTERS.manor_witch.loot.entries()) {
      const drop = (wearing: boolean) => {
        let n = 0
        return rollLoot('manor_witch',() => n++ === index ? chance*1.05 : .9999,'manor',wearing)
          .some(d => d.kind === 'item' && d.item === item)
      }
      expect(drop(false)).toBe(false)
      expect(drop(true)).toBe(item === 'bless_blade' || item === 'bless_coat')
    }
  })
  it('흑기사 일반 장비만 상향하고 두 주문서·고유품·기술서 확률을 보존한다',() => {
    const pool = MONSTERS.cinderKnight.loot
    expect(pool).toContainEqual(['basaltBrand',.3333,['damascus','zweihander','silverAxe','morningStar','abyssKnife']])
    expect(pool).toContainEqual(['basaltMantle',.1833,['plateHelm','plateGloves','plateGreaves','plateBoots']])
    expect(pool).toContainEqual(['crystalStaff',.12])
    for (const id of ['bladeScript','coatScript']) expect(pool).toContainEqual([id,.04])
    expect(JSON.stringify(pool)).not.toMatch(/manor_|duskBrand|ashMail|mageStaff/)
    expect(rollLoot('cinderKnight',() => .0299)).toContainEqual({kind:'item',item:'book_blood_rush',amount:1})
    expect(rollLoot('cinderKnight',() => .03)).not.toContainEqual({kind:'item',item:'book_blood_rush',amount:1})
  })
})

it('저택 장비 8종을 가방에 담아 장착·저장·복원·판매하고 주문서와 마력석 묶음도 보존한다',() => {
  const dir = mkdtempSync('.scratch/manor-kit-')
  try {
    const store = new ProgressStore(dir)
    const p = freshProgress()
    p.tile = MERCHANT
    const items = ['manor_armor','manor_helm','manor_gloves','manor_greaves','manor_boots','manor_blade','manor_greatblade','manor_staff'] as const
    for (const item of items) expect(addToBag(p,item)).toBe(true)
    for (const item of ['ward_coat','bless_blade'] as const) expect(addToBag(p,item)).toBe(true)
    expect(addToBag(p,'manaStone',5)).toBe(true)
    const w = new World(() => .8), id = w.addPlayer('장미기사',p)
    for (const item of items) {
      w.input(id,{type:'equip',item})
      const saved = w.progress(id)!
      const gear = saved.gear.find(g => g.item === item)!
      expect(saved.equipped[ITEMS[item].slot]).toBe(gear.id)
    }
    const saved = w.progress(id)!, name = '장미기사', owner = '검증계정'
    store.write({name,owner,slot:0},saved)
    const loaded = new ProgressStore(dir).read(name,owner)
    expect(loaded).toMatchObject({gear:saved.gear,equipped:saved.equipped,inventory:saved.inventory})
    w.input(id,{type:'shopOpen'})
    w.tick(100)
    const greatblade = saved.gear.find(g => g.item === 'manor_greatblade')!
    w.input(id,{type:'sell',gearId:greatblade.id})
    expect(w.progress(id)!.gold).toBe(saved.gold + ITEMS.manor_greatblade.sell)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})
