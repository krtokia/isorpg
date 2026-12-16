import { mkdirSync, mkdtempSync, readFileSync, rmSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { World } from '../server/src/world.js'
import { ProgressStore, freshProgress } from '../server/src/progress.js'
import { digest } from '../server/src/files.js'
import { earringChance, experiencePotionChance, isBoss, MAP_COMBAT, MONSTERS, rollLoot } from '../shared/src/content.js'
import { dungeonFloor, FLOORS } from '../shared/src/floors.js'
import { distance, exitAt, floorEntrance, HIDEOUT, inChiefRoom, isWalkable, MAPS, samePoint, SPAWN } from '../shared/src/map.js'
import type { Point } from '../shared/src/map.js'
import { findPath } from '../shared/src/path.js'
import { chiefFight, hunter, hunt, seeded } from '../scripts/hideout-balance.js'
import { RULES } from '../shared/src/generated/tables.js'

function advance(world: World, start: number, end: number) {
  for (let t = start; t <= end; t += 100) world.tick(t)
}
function encounter(tile: Point) {
  const world = new World(seeded(71))
  const id = world.addPlayer('탐험가',hunter('keeper',23,'hideout',tile))
  const mobs = [...world['area']('hideout').monsters.values()]
  return { world, id, mobs }
}

describe('강도 소굴 이동·저장', () => {
  it('필드 입구를 밟아 입장하고 바로 옆에 나와 양쪽에서 기다려도 튕기지 않는다', () => {
    const world = new World(seeded(42))
    const out = MAPS.hideout.exits[0]
    const id = world.addPlayer('정찰병',{ ...freshProgress(), tile: out.arrival })
    world.input(id,{type:'move',...HIDEOUT.at})
    advance(world,100,2000)
    expect(world.progress(id)).toMatchObject({map:'hideout',tile:exitAt(HIDEOUT.at,'field')!.arrival})
    world.input(id,{type:'move',...out.at})
    advance(world,2100,5000)
    expect(world.progress(id)).toMatchObject({map:'field',tile:out.arrival})
    expect(distance(out.arrival,HIDEOUT.at)).toBe(1)
  })

  it('b8113de에서 기록한 15판 저장을 그대로 읽고 소굴 안에서 저장한 뒤 새 서버에 재접속한다', () => {
    mkdirSync('.scratch',{ recursive:true })
    const dir = mkdtempSync('.scratch/ed16-save-')
    try {
      const path = 'tests/fixtures/edition15-keeper.json'
      const { name, owner, slot, ...before } = JSON.parse(readFileSync(path,'utf8'))
      copyFileSync(path,join(dir,digest(name.toLowerCase())+'.json'))
      const store = new ProgressStore(dir)
      expect(store.read(name,owner)).toEqual(before)
      const { world,id } = encounter({x:15,y:8})
      const saved = world.progress(id)!
      store.write({name,owner,slot},saved)
      world.removePlayer(id)
      const after = new World(seeded(20))
      const again = after.addPlayer(name,new ProgressStore(dir).read(name,owner))
      expect(after.progress(again)).toMatchObject({map:'hideout',tile:saved.tile,gear:saved.gear,equipped:saved.equipped})
    } finally { rmSync(dir,{recursive:true,force:true}) }
  })

  it('소굴에서 사망·귀환석은 마을, 기존 층 이동석은 원래 층 입구로 보낸다', () => {
    for (const item of ['homeSeal','waystone1','waystone2'] as const) {
      const world = new World(seeded(12))
      const id = world.addPlayer('여행자',{...freshProgress(),map:'hideout',tile:{x:4,y:37},inventory:{[item]:1}})
      world.input(id,{type:'use',item})
      advance(world,100,RULES.return_cast_ms+500)
      const floor = FLOORS.find(f => f.stone === item)
      expect(world.progress(id)).toMatchObject({map:floor?.map ?? 'field',tile:floor ? floorEntrance(floor) : SPAWN,inventory:{}})
      expect(world.progress(id)!.inventory[item]).toBeUndefined()
    }
    const world = new World(() => .8)
    const id = world.addPlayer('신참',{...freshProgress(),hp:1,map:'hideout',tile:{x:6,y:32}})
    world.tick(100)
    expect(world.progress(id)).toMatchObject({map:'field',tile:SPAWN})
    expect(dungeonFloor('hideout')).toBeUndefined()
    expect(FLOORS.map(f => f.depth)).toEqual([1,2,3,4,5,6,7,8,9,10])
    expect(rollLoot('bandit_chief',()=>0,'hideout').some(l => l.kind === 'item' && l.item.startsWith('waystone'))).toBe(false)
  })

  it('두목의 추격 한도 밖으로 세 구간의 모든 일반 출현점까지 이어진다', () => {
    const spawns = MAP_COMBAT.hideout.spawns
    expect(new Set(spawns.map(s => s.kind))).toEqual(new Set(['bandit_blade','bandit_slinger','bandit_chief']))
    const [chief] = spawns.filter(s => isBoss(s.kind))
    expect(spawns.filter(s=>isBoss(s.kind))).toHaveLength(1)
    for (const mob of spawns.filter(s => s !== chief)) {
      const path = findPath(exitAt(HIDEOUT.at,'field')!.arrival,mob.at,p =>
        isWalkable(p,'hideout') && !inChiefRoom(p) && distance(p,chief.at) > MONSTERS.bandit_chief.leash)
      expect(path).not.toBeNull()
    }
  })
})

describe('소굴 교전', () => {
  it('창고 보초를 공격해도 다음 보초는 자기 자리에 남는다', () => {
    const {world,id,mobs} = encounter({x:6,y:32})
    const sentry = mobs.find(m => samePoint(m.home,{x:7,y:32}))!
    world.input(id,{type:'attack',id:sentry.id})
    advance(world,100,600)
    expect(sentry.hp).toBeLessThan(sentry.spec.hp)
    expect(mobs.filter(m => m.target === id)).toEqual([sentry])
    expect(mobs.filter(m=>m!==sentry).every(m=>samePoint(m.home,m.tile) && !m.step)).toBe(true)
  })
  it.each([
    [{x:11,y:24}, [undefined]],
    [{x:17,y:23}, ['mid_fire']],
    [{x:4,y:1}, ['west_watch']],
    [{x:5,y:8}, ['west_watch','west_gate']],
  ] as const)('실제 배치 %j에서 지정 무리 전체만 반응한다', (tile, packs) => {
    const {world,id,mobs} = encounter(tile)
    world.tick(100)
    const active = mobs.filter(m => m.target === id)
    expect(new Set(active.map(m=>m.pack))).toEqual(new Set(packs))
    if (packs[0]) expect(active).toEqual(mobs.filter(m=>packs.some(pack=>pack===m.pack)))
    else expect(active).toHaveLength(1)
  })
  it('숙영지에서 서쪽 벽을 따라 북쪽까지 걸으면 한 경계조만 반응한다', () => {
    const {world,id,mobs} = encounter({x:1,y:16})
    world.input(id,{type:'move',x:1,y:1})
    const alerted = new Set<string | undefined>()
    for (let t = 100; t <= 6500; t += 100) {
      world.tick(t)
      for (const mob of mobs) if (mob.target === id) alerted.add(mob.pack)
    }
    expect(world.progress(id)!.tile).toEqual({x:1,y:1})
    expect(alerted).toEqual(new Set(['west_gate']))
  })
  it('돌팔매꾼은 한 칸 앞에서도 연속으로 돌을 쏘고 후퇴하지 않는다', () => {
    const {world,id,mobs} = encounter({x:15,y:34})
    const slinger = mobs.find(m=>samePoint(m.home,{x:16,y:34}))!
    advance(world,100,2800)
    expect(slinger.tile).toEqual(slinger.home)
    expect(slinger.step).toBeUndefined()
    expect(world.state(id)!.events.filter(e=>e.kind==='skill' && e.caster===slinger.id && e.target===id && e.skill==='stone').length).toBeGreaterThanOrEqual(2)
  })
  it('자동사냥은 기본 설정으로 두목을 목표로 잡지 않는다', () => {
    const {world,id,mobs} = encounter({x:34,y:7})
    const chief = mobs.find(m=>m.kind==='bandit_chief')!
    world.input(id,{type:'autoToggle'})
    world.tick(100)
    expect(world.state(id)!.self.auto.settings.boss).toBe(false)
    expect(world.state(id)!.self.auto.target).not.toBe(chief.id)
    expect(chief.hp).toBe(chief.spec.hp)
  })
  it.each([
    ['등 뒤가 비면 바로 등 뒤', {x:34,y:7}, 0, {x:33,y:7}],
    ['등 뒤가 벽이면 빈 이웃 칸', {x:38,y:7}, 4, undefined],
  ] as const)('두목은 예고 없이 순간이동한 뒤 사방 칼을 예고한다: %s', (_, tile, direction, expected) => {
    for (const flee of [false,true]) {
      const {world,id,mobs} = encounter(tile)
      const player = world['players'].get(id)!
      const chief = mobs.find(m=>m.kind==='bandit_chief')!
      player.attackAt = chief.attackAt = Infinity
      chief.tile = {x:tile.x + (direction ? -1 : 1),y:tile.y}
      player.direction = direction
      world.tick(100)
      chief.boss!.readyAt = 200
      chief.target = id
      world.clearEvents()
      world.tick(200)
      const warning = chief.boss!.cast!.warning
      expect(warning).toEqual({pattern:'knife_fan',at:chief.tile,radius:RULES.bandit_knives_radius})
      expect(world.state(id)!.events.some(e=>e.kind==='bossCast' && e.pattern==='blink')).toBe(true)
      expect(distance(chief.tile,player.tile)).toBe(1)
      expect(isWalkable(chief.tile,'hideout')).toBe(true)
      if (expected) expect(chief.tile).toEqual(expected)
      if (flee) world.input(id,{type:'move',x:tile.x,y:tile.y + 4})
      const thrown = 200 + RULES.bandit_knives_warning_ms
      world.clearEvents()
      advance(world,300,thrown - 100)
      expect(world.state(id)!.events.some(e=>e.kind==='bossCast')).toBe(false)
      world.tick(thrown)
      const events = world.state(id)!.events
      expect(events.some(e=>e.kind==='bossCast' && e.pattern==='knife_fan')).toBe(true)
      expect(events.some(e=>e.kind==='hit' && e.attacker===chief.id && e.target===id)).toBe(!flee)
      expect(chief.boss!.readyAt).toBe(thrown + RULES.bandit_knives_cooldown)
    }
  })
  it.each(['keeper','weaver'] as const)('%s 봇은 세 구간에서 사냥하고 두목의 바닥 예고를 이동으로 피한다', job => {
    for (const [level,x,y] of [[13,12,32],[18,17,21],[23,15,8]]) {
      const run = hunt(job,level,'hideout',{x,y},17)
      expect(run.kills).toBeGreaterThan(0)
      expect(run.gold).toBeGreaterThan(0)
      expect(run.deaths).toBe(0)
    }
    const fight = chiefFight(job,true,17)
    expect(fight).toMatchObject({won:true,gold:MONSTERS.bandit_chief.gold})
    expect(fight.warnings).toBeGreaterThan(0)
    expect(chiefFight(job,false,17).won).toBe(false)
  })
})

describe('처치 시 금귀걸이', () => {
  it.each([0,1,2])('처치자 귀걸이 %i개, 반사·일반 처치 모두 마지막 장착 상태만 적용한다', copies => {
    for (const reflect of [false,true]) {
      const world = new World(()=>.15,()=>.0525)
      const p = hunter('keeper',25,'hideout',{x:34,y:7})
      const gearId = p.nextGearId++
      p.gear.push({item:'reflect_shield',id:gearId,level:0})
      p.equipped.shield = gearId
      const id = world.addPlayer('처치자',p)
      const witness = world.addPlayer('동료',{...p,tile:{x:38,y:9}})
      const player = world['players'].get(id)!
      const other = world['players'].get(witness)!
      const area = world['area']('hideout')
      const chief = [...area.monsters.values()].find(m=>m.kind==='bandit_chief')!
      // During combat another player wears a pair. Change the killer's gear after the first hit.
      for (const wearer of [player,other]) for (const slot of ['earring','earringRight'] as const) {
        const id = wearer.nextGearId++
        wearer.gear.push({item:'gold_earring',id,level:0})
        wearer.equipped[slot] = id
      }
      world.input(id,{type:'attack',id:chief.id})
      world.tick(100)
      expect(chief.hp).toBeLessThan(chief.spec.hp)
      if (copies < 2) world.input(id,{type:'equip',gearId:player.equipped.earring!})
      if (!copies) world.input(id,{type:'equip',gearId:player.equipped.earringRight!})
      chief.hp = 1
      chief.attackAt = reflect ? 0 : Infinity
      player.attackAt = reflect ? Infinity : 0
      world.clearEvents()
      world.tick(200)
      expect(chief.hp).toBe(0)
      expect(world.state(id)!.events.some(e=>e.kind==='hit' && e.reflect)).toBe(reflect)
      expect(player.gold - p.gold).toBe(MONSTERS.bandit_chief.gold)
      expect(other.gold).toBe(p.gold)
      expect([...area.drops.values()].filter(d=>d.view.kind==='item' && d.view.item==='gold_earring')).toHaveLength(copies ? 1 : 0)
    }
  })

  it('주문서·고유품의 상대 확률과 상한, 보스 장비 풀의 조건부 비율을 유지한다', () => {
    expect(earringChance(.05,true)).toBeCloseTo(.055)
    expect(earringChance(.99,true)).toBe(1)
    for (const [kind,map,pool] of [
      ['cinderKnight','field',['reflect_shield','mana_helm']],
      ['vaultKnight','vault',['nightBlade','nightPlate','nightClasp']],
    ] as const) {
      for (const wearing of [false,true]) {
        const chance = earringChance(.24,wearing)
        pool.forEach((item,i) => {
          for (const pos of [.01,.99]) {
            const loot = rollLoot(kind,()=>chance*(i+pos)/pool.length,map,wearing)
            expect(loot).toContainEqual({kind:'item',item,amount:1})
          }
        })
        expect(rollLoot(kind,()=>chance,map,wearing).some(l=>l.kind==='item' && pool.some(id=>id===l.item))).toBe(false)
      }
    }
    for (const [item,chance] of MONSTERS.bandit_blade.loot) {
      const eligible = item==='bladeScript' || item==='coatScript'
      const get = (wearing:boolean) => rollLoot('bandit_blade',()=>chance*1.05,'hideout',wearing).some(l=>l.kind==='item' && l.item===item)
      expect(get(false)).toBe(false)
      expect(get(true)).toBe(eligible)
    }
  })
  it('기술서·물약·금화·일반 장비·이동석 추첨은 그대로다', () => {
    for (const [map,kind] of [['vault','vaultKnight'],['field','cinderKnight'],['hollow','sootMoss']] as const) {
      const ordinary = (wearing:boolean,roll:number) => rollLoot(kind,()=>roll,map,wearing)
        .filter(l=>l.kind==='gold' || !['bladeScript','coatScript','reflect_shield','mana_helm','nightBlade','nightClasp','nightPlate'].some(id=>id===l.item))
      for (const roll of [0,.003,.029,.031,experiencePotionChance(kind,map)*1.05,.105,.251,.99])
        expect(ordinary(true,roll)).toEqual(ordinary(false,roll))
    }
  })
})
