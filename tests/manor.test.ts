import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { World } from '../server/src/world.js'
import { ProgressStore, freshProgress } from '../server/src/progress.js'
import { digest } from '../server/src/files.js'
import { autoTargets } from '../server/src/auto.js'
import { DEFAULT_AUTO } from '../shared/src/auto.js'
import { MAP_COMBAT } from '../shared/src/content.js'
import { dungeonFloor, FLOORS } from '../shared/src/floors.js'
import { RULES } from '../shared/src/generated/tables.js'
import { distance, exitAt, fieldZone, floorEntrance, getTile, inWitchRoom, isMonsterWalkable, isWalkable, MANOR, MAPS, sideSection, SPAWN } from '../shared/src/map.js'
import { findPath } from '../shared/src/path.js'
import { deriveStats } from '../shared/src/stats.js'
import { hunts, manorHunter, manorHunt, witchFight } from '../scripts/manor-balance.js'
import { seeded } from '../scripts/hideout-balance.js'

const entrance = exitAt(MANOR.at,'field')!
const exit = MAPS.manor.exits[0]
function ticks(world: World, from: number, to: number) {
  for (let t = from; t <= to; t += RULES.tick_ms) world.tick(t)
}
function room(seed = 71) {
  const w = new World(seeded(seed))
  const p = manorHunter('keeper',40,'manor',{x:33,y:8})
  p.inventory.homeSeal = 1
  const id = w.addPlayer('여행자',p)
  const area = w['area']('manor'), player = area.players.get(id)!
  const boss = [...area.monsters.values()].find(m => m.kind === 'manor_witch')!
  return { w,area,player,boss,id }
}
function split(seed = 71) {
  const encounter = room(seed)
  const { w,area,boss,id,player } = encounter
  w.tick(100)
  w.input(id,{type:'attack',id:boss.id})
  player.cast = { skill:'rattle', id:boss.id, until:10000 }
  const old = boss.id
  boss.boss!.readyAt = 200
  w.tick(200)
  const figures = [...area.monsters.values()].filter(m => m.kind === 'manor_witch')
  return { ...encounter, old, figures, decoys:figures.filter(m => m !== boss) }
}

describe('저택 이동과 저장',() => {
  it('제단과 출현점 밖에서 도로에 연결되고 모든 일반 출현점까지 방 밖으로 걸을 수 있다',() => {
    expect(fieldZone(MANOR.at)).toBe('deadlands')
    expect(getTile({x:80,y:17})?.feature).toBe('shrine')
    for (let y = MANOR.at.y; y <= 14; y++) {
      const point = {x:MANOR.at.x,y}
      expect(getTile(point)?.ground).toBe('path')
      expect(isWalkable(point)).toBe(true)
      expect(MAP_COMBAT.field.spawns.some(s => distance(s.at,point) === 0)).toBe(false)
    }
    for (const s of MAP_COMBAT.manor.spawns) {
      expect(isMonsterWalkable(s.at,'manor')).toBe(true)
      if (s.kind !== 'manor_witch') expect(findPath(entrance.arrival,s.at,p => !inWitchRoom(p) && isMonsterWalkable(p,'manor'))).not.toBeNull()
    }
    expect(dungeonFloor('manor')).toBeUndefined()
    expect(FLOORS.map(f => f.depth)).toEqual([1,2,3,4,5,6,7,8,9,10])
  })

  it('16판 실물 형식의 저장·새 저택 저장·재접속과 양방향 입구 대기를 보존한다',() => {
    const dir = mkdtempSync('.scratch/manor-save-')
    try {
      const fixture = 'tests/fixtures/edition16-keeper.json'
      const {name,owner,slot,...p} = JSON.parse(readFileSync(fixture,'utf8'))
      copyFileSync(fixture,join(dir,digest(name.toLowerCase())+'.json'))
      const store = new ProgressStore(dir)
      expect(store.read(name,owner)).toEqual(p)
      const w = new World(seeded(17))
      const id = w.addPlayer(name,{...p,map:'field',tile:exit.arrival})
      w.input(id,{type:'move',...MANOR.at})
      ticks(w,100,2000)
      const saved = w.progress(id)!
      expect(saved).toMatchObject({map:'manor',tile:entrance.arrival})
      store.write({name,owner,slot},saved)
      w.removePlayer(id)
      const again = new World(seeded(23)), next = again.addPlayer(name,new ProgressStore(dir).read(name,owner))
      ticks(again,100,1000)
      expect(again.progress(next)).toMatchObject({map:'manor',tile:entrance.arrival,gear:saved.gear})
      again.input(next,{type:'move',...exit.at})
      ticks(again,1100,3000)
      expect(again.progress(next)).toMatchObject({map:'field',tile:exit.arrival})
    } finally { rmSync(dir,{recursive:true,force:true}) }
  })

  it.each(['homeSeal','waystone5','waystone8'] as const)('%s를 쓰면 기존 도착 칸에 선다',item => {
    const w = new World(seeded(73))
    const id = w.addPlayer('여행자',{...freshProgress(),map:'manor',tile:entrance.arrival,inventory:{[item]:1}})
    w.input(id,{type:'use',item})
    ticks(w,100,RULES.return_cast_ms+300)
    const f = FLOORS.find(f => f.stone === item)
    expect(w.progress(id)).toMatchObject({map:f?.map ?? 'field',tile:f ? floorEntrance(f) : SPAWN, inventory:{}})
  })

  it('임프의 배치 무리가 함께 반응하고 고서는 인접한 상대에게도 마법탄을 쏜다',() => {
    const w = new World(seeded(17))
    const id = w.addPlayer('정원기사',manorHunter('keeper',32,'manor',{x:8,y:32}))
    w.tick(100)
    const area = w['area']('manor')
    expect([...area.monsters.values()].filter(m => m.target === id).map(m => m.pack)).toEqual(['west','west'])
    const tome = [...area.monsters.values()].find(m => m.kind === 'floating_tome')!
    const p = area.players.get(id)!
    p.tile = {x:tome.tile.x+1,y:tome.tile.y}
    ticks(w,200,2100)
    expect(tome.tile).toEqual(tome.home)
    expect(tome.step).toBeUndefined()
    expect(area.events.filter(e => e.kind === 'skill' && e.skill === 'darkBolt' && e.caster === tome.id).length).toBeGreaterThanOrEqual(2)
  })
})

describe('마녀 분신',() => {
  it('표적과 시전을 풀고 새 ID를 부여하며 본체의 순서와 세 자리가 달라진다',() => {
    const indexes = new Set<number>(), spots = new Set<string>()
    for (let seed = 1; seed <= 15; seed++) {
      const {w,id,player,area,boss,old,figures} = split(seed)
      expect(figures).toHaveLength(3)
      expect(area.monsters.has(old)).toBe(false)
      expect(player.intent).toBeUndefined()
      expect(player.cast).toBeUndefined()
      expect(new Set(figures.map(f => JSON.stringify(f.tile))).size).toBe(3)
      for (const m of figures) expect(inWitchRoom(m.tile) && isMonsterWalkable(m.tile,'manor')).toBe(true)
      const views = w.state(id)!.monsters.filter(m => m.kind === 'manor_witch')
      expect(views.filter(m => m.shadowless)).toHaveLength(2)
      expect(views.every(m => m.hp === boss.hp && m.maxHp === boss.spec.hp && m.warning?.pattern === 'witch_split')).toBe(true)
      expect(autoTargets(figures,player.tile,DEFAULT_AUTO,() => true)).toEqual([])
      indexes.add(views.findIndex(m => !m.shadowless))
      spots.add(JSON.stringify(boss.tile))
    }
    expect(indexes.size).toBe(3)
    expect(spots.size).toBeGreaterThan(3)
  })

  it('가짜는 한 번 터지고 보상이 없으며 본체를 맞히면 나머지가 사라지고 2초간 멈춘다',() => {
    const {w,player,boss,area,decoys} = split()
    const xp = player.xp, hp = player.hp
    player.tile = decoys[0].tile
    w['random'] = () => .8
    const deal = (mob: typeof boss) => w['damageMonster'](player,mob,area,40,'magic',deriveStats(player))
    deal(decoys[0])
    expect(player.hp).toBeLessThan(hp)
    expect(player.xp).toBe(xp)
    expect(area.monsters.has(decoys[0].id)).toBe(false)
    expect(area.monsters.has(decoys[1].id)).toBe(true)
    expect(area.drops.size).toBe(0)
    expect(area.events.some(e => e.kind === 'death')).toBe(false)
    deal(boss)
    expect(area.monsters.has(decoys[1].id)).toBe(false)
    expect(boss.boss!.cast).toBeUndefined()
    expect(boss.stunnedUntil).toBe(200+RULES.witch_open_ms)
    area.events.length = 0
    ticks(w,300,boss.stunnedUntil-100)
    expect(area.events.some(e => e.kind === 'hit' && e.attacker === boss.id)).toBe(false)
  })

  it.each([false,true])('시간 초과 시 남은 세 원에서 동시에 폭발하고 바닥 이동으로 회피한다 (%s)',dodge => {
    const {w,player,boss,area,figures,id} = split()
    player.tile = boss.tile
    player.hp = deriveStats(player).maxHp
    w['random'] = () => .8
    if (dodge) {
      const safe = MAPS.manor.ground.flatMap((row,y) => row.map((_,x) => ({x,y}))).filter(p =>
        inWitchRoom(p) && isWalkable(p,'manor') && figures.every(f => Math.hypot(p.x-f.tile.x,p.y-f.tile.y) > RULES.witch_radius))
        .sort((a,b) => distance(a,player.tile)-distance(b,player.tile))[0]
      expect(safe).toBeDefined()
      w.input(id,{type:'move',...safe})
    }
    const before = player.hp
    area.events.length = 0
    ticks(w,300,200+RULES.witch_warning_ms)
    expect(area.events.filter(e => e.kind === 'bossCast' && e.pattern === 'witch_split')).toHaveLength(3)
    expect(player.map).toBe('manor')
    expect(player.hp > 0).toBe(true)
    expect(player.hp === before).toBe(dodge)
    expect(area.monsters.has(boss.id)).toBe(true)
  })

  it('두 명 중 한 명이 떠나도 남은 사냥꾼에게 분신 기한을 적용하고 방 밖 피해를 차단한다',() => {
    const {w,area,boss,id,decoys} = split()
    const other = w.addPlayer('동료',manorHunter('keeper',40,'manor',boss.tile))
    w.removePlayer(id)
    expect(decoys.every(m => area.monsters.has(m.id))).toBe(true)
    ticks(w,300,200+RULES.witch_warning_ms)
    expect(decoys.some(m => area.monsters.has(m.id))).toBe(false)
    const player = area.players.get(other)!
    player.tile = {x:26,y:7}
    const hp = boss.hp
    w['damageMonster'](player,boss,area,500,'magic',deriveStats(player))
    expect(boss.hp).toBe(hp)
  })

  it.each(['귀환','전멸','접속 종료','마녀 처치'])('%s 직후 분신이 남지 않는다',action => {
    const {w,id,player,boss,area,decoys} = split()
    if (action === '귀환') {
      w.input(id,{type:'use',item:'homeSeal'})
      ticks(w,300,300+RULES.return_cast_ms)
    } else if (action === '전멸') w['loseHp'](player,player.hp)
    else if (action === '접속 종료') w.removePlayer(id)
    else w['damageMonster'](player,boss,area,boss.hp*2,'magic',deriveStats(player))
    if (action === '전멸' || action === '귀환') expect(w.progress(id)).toMatchObject({map:'field',tile:SPAWN})
    expect(decoys.some(m => area.monsters.has(m.id))).toBe(false)
    expect(boss.boss!.cast).toBeUndefined()
    if (action === '마녀 처치') {
      expect(boss.hp).toBe(0)
      expect(boss.respawnAt).toBe(200+180000)
    }
  })

  it('범위 주문이 본체와 가짜에 함께 닿으면 본체 판정을 먼저 처리한다',() => {
    const {w,id,area,player,boss,decoys} = split()
    player.job = 'weaver'
    player.skills = ['scatter']
    player.mp = 200
    player.quickbar[0] = 'scatter'
    player.tile = {x:32,y:7}
    boss.tile = {x:32,y:8}
    for (const m of decoys) m.tile = {x:33,y:8}
    expect(w.input(id,{type:'quickUse',slot:0,id:decoys[0].id})).toBeUndefined()
    ticks(w,300,1400)
    expect(boss.hp).toBeLessThan(boss.spec.hp)
    expect(decoys.some(m => area.monsters.has(m.id))).toBe(false)
    expect(area.events.some(e => e.kind === 'bossCast' && e.pattern === 'witch_split')).toBe(false)
  })

  it.each(['진짜','가짜'])('반사 경로도 %s 타격 규칙을 따른다',label => {
    const {w,player,area,boss,decoys} = split()
    player.gear.find(g => g.id === player.equipped.shield)!.item = 'reflect_shield'
    const rolls = [.95,.5,0]
    w['random'] = () => rolls.shift() ?? .85
    const target = label === '진짜' ? boss : decoys[0]
    w['damagePlayer'](target,player,150,'melee')
    expect(area.events.some(e => e.kind === 'hit' && e.reflect)).toBe(true)
    expect(area.monsters.has(decoys[0].id)).toBe(false)
    expect(area.monsters.has(decoys[1].id)).toBe(label === '가짜')
    expect(area.drops.size).toBe(0)
  })
})

it.each(['keeper','weaver'] as const)('%s 봇이 세 구간과 마녀전을 실제 서버에서 진행한다',job => {
  for (const [level,map,tile] of hunts.filter(h => h[1] === 'manor')) {
    expect(sideSection('manor',tile).minLevel).toBeLessThanOrEqual(level)
    expect(manorHunt(job,level,map,tile,37,1).kills).toBeGreaterThan(0)
  }
  const fight = witchFight(job,true,37)
  expect(fight.won).toBe(true)
  expect(fight.splits).toBeGreaterThan(0)
  expect(witchFight(job,false,37).won).toBe(false)
})
