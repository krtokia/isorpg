import legacy from './legacy-ids.json' with { type: 'json' }
import { ruleTypes } from './rule-types.mjs'
import { itemFields, effectFields } from './schema.mjs'
import { checkNumber, fail } from './read.mjs'

function unique(rows, key) {
  const set = new Set()
  for (const row of rows) {
    if (set.has(row[key])) fail(row, `${key} '${row[key]}' 중복`)
    set.add(row[key])
  }
  return set
}
function ref(row, key, ids) {
  for (const id of [row[key]].flat()) {
    if (!ids.has(id)) fail(row, `${key} 참조 '${id}'가 없습니다.`)
  }
}
function requireKeys(ids, required, table) {
  for (const id of required) if (!ids.has(id)) throw Error(`${table}.csv:1 필수 항목 '${id}' 누락`)
}
function variant(row, key, fields) {
  const required = fields[row[key]]
  for (const column of new Set(Object.values(fields).flat())) {
    if (required.includes(column) && row[column] === undefined) fail(row, `${key}=${row[key]} 필수 칸 '${column}'이 비었습니다.`)
    if (!required.includes(column) && row[column] !== undefined) fail(row, `${key}=${row[key]}에서 '${column}'은 빈 칸이어야 합니다.`)
  }
}
function validateSideMap(t, map, kinds, boss, required, levelCap, monsterIds) {
  const sections = t[map + '_sections']
  const spawns = t[map + '_spawns']
  requireKeys(unique(sections, 'id'), required, map + '_sections')
  if (!unique(sections, 'minY').has(0)) throw Error(map + '_sections.csv:1 첫 구간 좌표가 필요합니다.')
  for (const section of sections) {
    if (section.minY >= 40 || section.minLevel > section.maxLevel || section.maxLevel > levelCap) fail(section, '구간 좌표·권장 레벨 범위 오류')
  }
  const allowed = new Set(kinds)
  const packs = new Map()
  const occupied = new Set()
  for (const s of spawns) {
    ref(s, 'monster', monsterIds)
    ref(s, 'monster', allowed)
    const tile = s.x + ',' + s.y
    if (!s.x || !s.y || s.x >= 39 || s.y >= 39 || occupied.has(tile)) fail(s, '출현 좌표 범위 또는 중복 오류')
    occupied.add(tile)
    const section = sections.filter(r => r.minY <= s.y).sort((a,b) => b.minY - a.minY)[0]
    if (s.pack) {
      if (section.id === 'store' || s.monster === boss || (map === 'manor' && s.monster !== 'imp')) fail(s, '보초·두목은 단독 출현입니다.')
      const members = packs.get(s.pack) ?? []
      if (members.some(m => m !== section.id)) fail(s, '무리는 한 구간에 배치하세요.')
      packs.set(s.pack, [...members, section.id])
    }
  }
  for (const [id, members] of packs) if (members.length < 2 || members.length > (map === 'manor' ? 4 : 3)) fail(spawns.find(s => s.pack === id), '무리 크기 범위 오류')
  if (spawns.filter(s => s.monster === boss).length !== 1) throw Error(map + '_spawns.csv:1 보스는 한 명입니다.')
  for (const s of t.spawns) if (allowed.has(s.monster)) fail(s, map + '에만 배치하세요.')
}

export function validate(t) {
  const gear = [...t.weapons, ...t.armors, ...t.accessories]
  const items = [...t.items, ...gear]
  const monsters = [...t.monsters, ...t.bosses]
  const ids = {
    items: unique(items, 'id'), monsters: unique(monsters, 'id'), maps: unique(t.floors, 'map'),
    skills: unique(t.skills, 'id'), morphs: unique(t.morphs, 'id'), jobs: unique(t.jobs, 'id'),
  }
  if (ids.maps.has('manor')) fail(t.floors.find(f => f.map === 'manor'), '저택은 독립 맵입니다.')
  if (ids.maps.has('hideout')) fail(t.floors.find(f => f.map === 'hideout'), '소굴은 독립 맵입니다.')
  if (ids.maps.has('field')) fail(t.floors.find(r => r.map === 'field'), '지상 맵 ID 중복')
  ids.maps.add('field')
  const sources = { items: [items,'id','items'], monsters: [monsters,'id','monsters'], maps: [t.floors,'map','floors'],
    skills: [t.skills,'id','skills'], morphs: [t.morphs,'id','morphs'], jobs: [t.jobs,'id','jobs'] }
  for (const [group, [rows, key, table]] of Object.entries(sources)) {
    for (const r of rows) if (/[A-Z]/.test(r[key]) && !legacy[group].includes(r[key])) fail(r, '새 ID에는 소문자·숫자·밑줄만 허용합니다.')
    requireKeys(ids[group], legacy[group], table)
  }
  for (const name of ['buffs','families','enhancement','rules','zones']) {
    unique(t[name], 'id')
    for (const r of t[name]) if (/[A-Z]/.test(r.id)) fail(r, '새 ID에는 소문자·숫자·밑줄만 허용합니다.')
  }
  const gearIds = new Set(gear.map(g => g.id))
  const consumableIds = new Set(t.items.map(i => i.id))
  unique(gear, 'order')
  const families = new Set(t.families.map(f => f.id))
  for (const w of t.weapons) {
    if (w.family) ref(w, 'family', families)
    for (const key of ['small','large']) if (!!w.family !== (w[key] !== undefined)) fail(w, `근접 계열과 ${key}는 함께 입력하세요.`)
    if (!w.family && [w.speed,w.pace,w.hands].some(v => v !== undefined)) fail(w, '공속·손 설정에는 근접 계열이 필요합니다.')
  }
  const rules = Object.fromEntries(t.rules.map(r => [r.id, r]))
  const types = new Map(Object.entries(ruleTypes).flatMap(([type, keys]) => keys.map(k => [k, type])))
  requireKeys(new Set(Object.keys(rules)), types.keys(), 'rules')
  for (const r of t.rules) {
    if (!types.has(r.id)) fail(r, `모르는 공식 계수 '${r.id}'`)
    checkNumber(types.get(r.id), r.value, r, r.id)
  }
  if (rules.soft_second.value < rules.soft_first.value) fail(rules.soft_second, '둘째 상한은 첫 상한 이상이어야 합니다.')
  const maxDepth = t.floors.length
  for (const prefix of ['mob','boss']) {
    const base = rules[prefix + '_potion_base'], step = rules[prefix + '_potion_depth']
    if (base.value + step.value * maxDepth > 1) fail(step, '마지막 층 경험치 물약 확률이 1을 초과합니다.')
  }

  const buffs = new Set(t.buffs.map(b => b.id))
  requireKeys(buffs, ['wind','spark','gleam'], 'buffs')
  requireKeys(new Set(t.enhancement.map(r => r.id)), ['weapon','armor'], 'enhancement')
  const books = t.items.filter(i => i.kind === 'book')
  const stones = t.items.filter(i => i.kind === 'waystone')
  for (const i of t.items) {
    variant(i,'kind',itemFields)
    if (['material','return','enhance','revive','teleport','travel'].includes(i.kind) && !i.description) fail(i,'고정 설명 description 칸이 비었습니다.')
    if (i.job) ref(i,'job',ids.jobs)
    if (i.kind === 'speed') ref(i,'buff',buffs)
    if (i.kind === 'experience' && i.buff !== 'experience') fail(i, '경험치 물약 buff 값은 experience입니다.')
    if (i.kind === 'food' && i.buff !== 'food_hp') fail(i, '음식 버프 buff 값은 food_hp입니다.')
    if (i.kind === 'book') {
      ref(i,'skill',ids.skills)
      if (i.id !== 'book_' + i.skill) fail(i, '책 ID는 book_과 스킬 ID로 구성합니다.')
    }
    if (i.kind === 'waystone') ref(i,'destination',ids.maps)
  }
  requireKeys(unique(books,'skill'), ids.skills, 'items')
  for (const job of t.jobs) {
    ref(job,'weapon',new Set(t.weapons.map(i => i.id)))
    ref(job,'armor',new Set(t.armors.filter(i => i.slot === 'armor').map(i => i.id)))
  }
  for (const skill of t.skills) {
    ref(skill,'job',ids.jobs)
    variant(skill,'effect',effectFields)
    if (skill.material) ref(skill, 'material', consumableIds)
    if (skill.interval && skill.duration % skill.interval) fail(skill, '지속 시간은 틱 간격의 배수여야 합니다.')
  }
  for (const r of [...t.skills,...t.morphs,...t.floors]) if (r.level > rules.level_cap.value) fail(r, '레벨이 최고 레벨을 초과합니다.')
  unique(t.shop,'item')
  for (const r of t.shop) ref(r,'item',ids.items)

  const zoneIds = new Set(t.zones.map(z => z.id))
  const monsterIds = new Set(t.monsters.map(m => m.id))
  const fieldBossIds = unique(t.field_bosses, 'id')
  for (const z of t.zones) {
    if (z.minLevel > z.maxLevel || z.maxLevel > rules.level_cap.value) fail(z, '구역 권장 레벨 범위 오류')
    ref(z, 'boss', fieldBossIds)
  }
  requireKeys(unique(t.zones, 'boss'), fieldBossIds, 'zones')
  const rareGearIds = new Set()
  for (const fb of t.field_bosses) {
    ref(fb, 'id', monsterIds)
    ref(fb, 'zone', zoneIds)
    if (t.zones.find(z => z.id === fb.zone).boss !== fb.id) fail(fb, '구역의 보스 연결이 일치하지 않습니다.')
    ref(fb, 'rareItems', gearIds)
    for (const id of fb.rareItems) {
      if (rareGearIds.has(id)) fail(fb, `지상 보스 희귀 장비 '${id}' 중복`)
      rareGearIds.add(id)
    }
    const hasBonus = fb.bonusItem !== undefined
    if (hasBonus !== (fb.bonusCount !== undefined) || hasBonus !== (fb.bonusChance !== undefined)) {
      fail(fb, 'bonusItem·bonusCount·bonusChance는 함께 입력해야 합니다.')
    }
    if (hasBonus) ref(fb, 'bonusItem', consumableIds)
  }
  for (const m of t.monsters) {
    if (m.zone) ref(m, 'zone', zoneIds)
  }

  const bosses = new Set(t.bosses.map(r => r.id))
  const stoneIds = new Set(stones.map(r => r.id))
  unique(t.floors,'depth')
  for (const f of t.floors) {
    if (f.depth > maxDepth) fail(f,'층 번호는 1부터 연속이어야 합니다.')
    ref(f,'boss',bosses)
    ref(f,'stone',stoneIds)
    if (stones.find(i => i.id === f.stone).destination !== f.map) fail(f,'층 이동석 목적지가 맵과 다릅니다.')
  }
  requireKeys(unique(t.floors,'boss'), bosses, 'floors')
  requireKeys(unique(t.floors,'stone'), stoneIds, 'floors')
  for (const s of t.spawns) {
    ref(s,'map',ids.maps)
    ref(s,'monster',ids.monsters)
    const size = s.map === 'field' ? 96 : 40
    if (s.x >= size || s.y >= size) fail(s,`출현 좌표는 0~${size - 1}입니다.`)
    if (bosses.has(s.monster) && !t.floors.some(f => f.map === s.map && f.boss === s.monster)) fail(s,'해당 층의 보스가 아닙니다.')
    if (fieldBossIds.has(s.monster) && s.map !== 'field') fail(s,'지상 보스는 field에만 배치합니다.')
  }
  validateSideMap(t, 'hideout', ['bandit_blade','bandit_slinger','bandit_chief'], 'bandit_chief', ['store','camp','guard'], rules.level_cap.value, monsterIds)
  validateSideMap(t, 'manor', ['imp','floating_tome','enchanted_armor','manor_witch'], 'manor_witch', ['garden','library','gallery'], rules.level_cap.value, monsterIds)
  const landmarks = ['entrance','chamber','stairsUp']
  for (const key of landmarks) if (t.manor_layout.filter(r => r.feature === key).length !== 1) throw Error('manor_layout.csv:1 필수 지점 ' + key)
  for (const r of t.manor_layout) {
    const limit = r.feature === 'entrance' ? 95 : 39
    if (r.feature === 'entrance' && ((r.x === r.endX) === (r.y === r.endY))) fail(r,'입구 길은 도로까지 한 축으로 연결하세요.')
    if (r.feature === 'stairsUp' && Math.abs(r.x-r.endX) + Math.abs(r.y-r.endY) !== 1) fail(r,'계단 도착 칸은 바로 옆에 두세요.')
    if (!r.x || !r.y || r.x > r.endX || r.y > r.endY || r.endX >= limit || r.endY >= limit) fail(r,'저택 지형 좌표 범위 오류')
  }
  const chamber = t.manor_layout.find(r => r.feature === 'chamber')
  const inside = (x,y,r) => x >= r.x && x <= r.endX && y >= r.y && y <= r.endY
  const obstacles = t.manor_layout.filter(r => !landmarks.includes(r.feature))
  const stairs = t.manor_layout.find(r => r.feature === 'stairsUp')
  if (obstacles.some(r => inside(stairs.x,stairs.y,r) || inside(stairs.endX,stairs.endY,r))) fail(stairs,'계단과 도착 칸이 막혔습니다.')
  for (const s of t.manor_spawns) {
    if (obstacles.some(r => inside(s.x,s.y,r)) || inside(s.x,s.y,stairs)) fail(s,'출현 지점이 막혔습니다.')
    if (inside(s.x,s.y,chamber) !== (s.monster === 'manor_witch')) fail(s,'마녀의 방 배치 오류')
  }
  const travelMaps = new Set(['field','hideout','manor',...ids.maps])
  unique(t.destinations, 'id')
  for (const d of t.destinations) {
    ref(d, 'map', travelMaps)
    const size = d.map === 'field' ? 96 : 40
    if (!d.x || !d.y || d.x >= size - 1 || d.y >= size - 1) fail(d, '목적지 좌표 범위 오류')
  }
  const gains = unique(t.blessing, 'gain')
  requireKeys(gains, [1,2,3], 'blessing')
  if (gains.size !== 3 || t.blessing.some((r,i) => r.gain !== i + 1) || Math.abs(t.blessing.reduce((s,r) => s + r.chance,0) - 1) > 1e-12)
    throw Error('blessing.csv:1 증가폭 순서 또는 확률 합계 오류')
  const groups = new Set(t.drops.map(r => r.monster))
  const trophies = new Set()
  for (const b of t.bosses) {
    if ((b.bonusItem === undefined) !== (b.bonusChance === undefined)) fail(b, 'bonusItem·bonusChance는 함께 입력해야 합니다.')
    if (b.bonusItem) ref(b, 'bonusItem', consumableIds)
    ref(b,'trophies',gearIds)
    if (b.trophies.length !== 3) fail(b,'전용품 세 개가 필요합니다.')
    for (const id of b.trophies) {
      if (trophies.has(id)) fail(b,`전용품 '${id}' 중복`)
      trophies.add(id)
    }
  }
  for (const d of t.drops) {
    ref(d,'monster',ids.monsters)
    ref(d,'item',ids.items)
    if (d.maxCount > rules.stack_limit.value || (d.maxCount > 1 && (gearIds.has(d.item) || d.alternatives))) fail(d,'드랍 수량은 비장비 스택 범위여야 합니다.')
    if ((d.minCount === undefined) !== (d.maxCount === undefined) || d.minCount > d.maxCount) fail(d,'드랍 수량 범위 오류')
    if (d.alternatives) ref(d,'alternatives',gearIds)
  }
  for (const m of monsters) ref(m,'lootGroup',groups)
  for (const [index,d] of t.drop_extensions.entries()) {
    ref(d,'item',gearIds)
    ref(d,'alternatives',gearIds)
    if (d.minDepth > d.maxDepth || d.maxDepth > maxDepth) fail(d,'대체품 적용 층 범위 오류')
    if (t.drop_extensions.slice(0,index).some(r => r.item === d.item && r.maxDepth >= d.minDepth && r.minDepth <= d.maxDepth)) fail(d,'대체품 적용 층 중복')
  }
}
