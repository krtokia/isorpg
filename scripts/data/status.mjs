import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { BAG_SLOTS, STACK_LIMIT, ITEMS, MONSTERS, MAP_COMBAT, monsterName, isBoss, isFieldBoss, monsterStats } from '../../shared/src/content.ts'
import { TROPHIES } from '../../shared/src/boss-gear.ts'
import { COMBAT, RACE_NAMES } from '../../shared/src/combat.ts'
import { FLOORS, dungeonFloor, PATTERN_NAMES } from '../../shared/src/floors.ts'
import { FIELD_BOSSES, ZONES, ZONE_BY_ID } from '../../shared/src/zones.ts'
import { ENHANCEMENT, GEAR_SLOTS, GEAR_ITEMS } from '../../shared/src/gear.ts'
import { BLESSING, GROWTH, LOCAL_TIER_IDS, RULES } from '../../shared/src/generated/tables.ts'
import { TOWN_NAME, MAPS, fieldZone, SIDE_SECTIONS, sideSection } from '../../shared/src/map.ts'
import { SIZE_NAMES } from '../../shared/src/melee.ts'
import { MORPHS } from '../../shared/src/morph.ts'
import { JOBS, SKILL_IDS, SKILLS, skillDescription } from '../../shared/src/skills.ts'
import { DEFAULT_AUTO } from '../../shared/src/auto.ts'
import { itemName, itemSections } from './status-items.mjs'
import { locations, named, percent, table } from './status-format.mjs'

const maps = Object.keys(MAPS)
const mobs = Object.keys(MONSTERS)
const jobs = Object.entries(JOBS)
const mobName = (kind, map) => named(monsterName(kind, map), kind)
const inMap = (kind, map) => MAP_COMBAT[map].spawns.some(s => s.kind === kind)

function overview() {
  const bossCount = mobs.filter(isBoss).length
  const fieldBossCount = mobs.filter(isFieldBoss).length
  const gearCount = Object.keys(GEAR_ITEMS).length
  const itemCount = Object.keys(ITEMS).length
  return table(['항목', '현재 구성'], [
    ['직업', `${jobs.length}개 · ${jobs.map(([id, j]) => named(j.name, id)).join(', ')}`],
    ['레벨', `상한 ${RULES.level_cap} · ${RULES.xp_knee}레벨까지 필요 경험치가 이차식으로 증가하고 이후 레벨마다 ×${RULES.xp_factor}`],
    ['장비', `${GEAR_SLOTS.length}칸 · 무기, 투구, 갑옷, 장갑, 각반, 부츠, 방패, 벨트, 목걸이, 양쪽 귀걸이·반지`],
    ['가방', `기본 ${BAG_SLOTS}칸 + 벨트 보너스. 미착용 장비는 사본당 1칸, 비장비는 종류당 1칸에 최대 ${STACK_LIMIT}개`],
    ['맵', `${named(TOWN_NAME + '·지상 ' + ZONES.length + '구역', 'field')} + 마녀의 저택 단층 + 강도 소굴 단층 + 바위 동굴 ${FLOORS.length}개 층`],
    ['몬스터', `일반 몹 ${mobs.length - bossCount}종 + 보스 ${bossCount}종 (지상 ${fieldBossCount} · 마녀 1 · 강도 두목 1 · 층 보스 ${FLOORS.length}) = ${mobs.length}종 · 고유 ID 기준`],
    ['아이템', `장비 ${gearCount}종 + 소모품·재료·책 ${itemCount - gearCount}종 = ${itemCount}종`],
  ])
}

function mapTable() {
  const fieldRows = ZONES.map(zone => {
    const spawns = MAP_COMBAT.field.spawns.filter(s => fieldZone(s.at) === zone.id)
    const counts = new Map()
    for (const { kind } of spawns) counts.set(kind, (counts.get(kind) ?? 0) + 1)
    const spawnList = boss => [...counts].filter(([id]) => isBoss(id) === boss).map(([id, count]) => {
      const { size, race } = MONSTERS[id]
      return `${mobName(id, 'field')} · ${SIZE_NAMES[size]} / ${RACE_NAMES[race]} / ${count}`
    }).join('\n') || '—'
    return [named(zone.name, zone.id), `${zone.minLevel}~${zone.maxLevel}`, `×${zone.stats} / ×${zone.rewards}`,
      spawnList(false), spawnList(true), '—']
  })
  const floorRows = FLOORS.map(floor => {
    const map = floor.map
    const { stats, rewards, spawns } = MAP_COMBAT[map]
    const counts = new Map()
    for (const { kind } of spawns) counts.set(kind, (counts.get(kind) ?? 0) + 1)
    const spawnList = boss => [...counts].filter(([id]) => isBoss(id) === boss).map(([id, count]) => {
      const { size, race } = MONSTERS[id]
      return `${mobName(id, map)} · ${SIZE_NAMES[size]} / ${RACE_NAMES[race]} / ${count}`
    }).join('\n') || '—'
    return [named(MAPS[map].name, map), floor.level, `×${stats} / ×${rewards}`,
      spawnList(false), spawnList(true), itemName(floor.stone)]
  })
  return table(['맵·구역', '권장 Lv.', '능력치 / 보상', '일반 몹 · 크기 / 종족 / 마릿수', '보스 · 크기 / 종족 / 마릿수', '도착 이동석'],
    [...fieldRows, ...Object.entries(SIDE_SECTIONS).flatMap(([map, sections]) => sections.map(section => {
      const spawns = MAP_COMBAT[map].spawns.filter(s => sideSection(map,s.at).id === section.id)
      const list = boss => [...new Set(spawns.map(s => s.kind))].filter(id => isBoss(id) === boss)
        .map(id => `${mobName(id,map)} · ${SIZE_NAMES[MONSTERS[id].size]} / ${RACE_NAMES[MONSTERS[id].race]} / ${spawns.filter(s => s.kind === id).length}`).join('\n') || '—'
      return [MAPS[map].name + ' · ' + section.name, `${section.minLevel}~${section.maxLevel}`, '×1 / ×1', list(false), list(true), '—']
    })), ...floorRows])
}

function monsterTable() {
  return table(['일반 몹', '크기', '종족', '수치 기준 위치', 'HP', '공격', '방어', '특징', '고정 출현'],
    mobs.filter(id => !isBoss(id)).map(id => {
      const habitats = maps.filter(map => inMap(id, map))
      const first = habitats[0]
      const m = first ? monsterStats(id, first) : MONSTERS[id]
      const traits = []
      if (m.race === 'poison') traits.push('근접 중독')
      if (m.race === 'caster') traits.push(`마법탄 ${COMBAT.casterRange}칸`)
      if (m.race === 'undead') traits.push('언데드 추가 피해 대상')
      if (m.immobile) traits.push('고정형')
      if (m.packRadius) traits.push(`무리 어그로 ${m.packRadius}칸`)
      if (m.attackKind === 'ranged' && m.range) traits.push(`원거리 ${m.range}칸 (후퇴 없음)`)
      else if (m.range && m.range > 1) traits.push(`근접 사거리 ${m.range}칸`)
      if (m.frontReduction) traits.push(`정면 피해 −${percent(m.frontReduction)}`)
      if (m.slowMs) traits.push(`이동 둔화 ${m.slowMs / 1000}초`)
      if (!m.immobile && m.stepMs < MONSTERS.thornback.stepMs) traits.push(`빠른 이동 ${m.stepMs}ms/칸`)
      if (LOCAL_TIER_IDS.includes(id)) traits.push('현지형')
      const basis = first === 'field' && m.zone ? ZONE_BY_ID[m.zone].name
        : first ? locations(new Set([first])) : (id === 'treant_root' ? '나무정령 소환' : '미배치 원형')
      const place = habitats.map(map => map === 'field' && m.zone ? ZONE_BY_ID[m.zone].name : null).filter(Boolean)
      const dungeonFloors = locations(new Set(habitats.filter(map => map !== 'field')))
      const habitatText = [...place, dungeonFloors].filter(Boolean).join(', ') || '—'
      return [first ? mobName(id, first) : named(m.name, id), SIZE_NAMES[m.size], RACE_NAMES[m.race], basis,
        m.hp, m.attack, m.defense, traits.join(' · ') || '—', habitatText]
    }))
}

function bossTable() {
  const fieldRow = zone => {
    const id = zone.boss
    const m = monsterStats(id, 'field')
    const fb = FIELD_BOSSES[id]
    const rewards = [
      fb.bonusItem ? `${itemName(fb.bonusItem)} ×${fb.bonusCount} (${percent(fb.bonusChance)})` : null,
      ...fb.rareItems.map(item => `${itemName(item)} (${percent(fb.rareChance / fb.rareItems.length)})`),
    ].filter(Boolean).join('\n') || '—'
    const patternText = fb.pattern === 'necro_ritual'
      ? `${named(PATTERN_NAMES.necro_ritual, 'necro_ritual')} · ${named(PATTERN_NAMES.necro_aoe, 'necro_aoe')}`
      : named(PATTERN_NAMES[fb.pattern], fb.pattern)
    return [`${zone.name} (Lv.${zone.minLevel}~${zone.maxLevel})`, mobName(id, 'field'), RACE_NAMES[m.race],
      patternText, m.hp, m.attack, m.defense, m.respawnMs / 1000 + '초', rewards]
  }
  const floorRow = floor => {
    const id = floor.boss
    const m = monsterStats(id, floor.map)
    return [floor.depth + '층', mobName(id, floor.map), RACE_NAMES[m.race],
      named(PATTERN_NAMES[floor.pattern], floor.pattern), m.hp, m.attack, m.defense,
      m.respawnMs / 1000 + '초', [...TROPHIES[id].map(itemName),
        ...(floor.bonusItem ? [`${itemName(floor.bonusItem)} (${percent(floor.bonusChance)})`] : [])].join('\n')]
  }
  return table(['위치', '보스', '종족', '패턴', 'HP', '공격', '방어', '재출현', '전용·보스 보상'],
    [...ZONES.map(fieldRow), ['마녀의 저택 · 마녀의 방', mobName('manor_witch','manor'), RACE_NAMES.caster,
      PATTERN_NAMES.witch_split, MONSTERS.manor_witch.hp, MONSTERS.manor_witch.attack, MONSTERS.manor_witch.defense,
      MONSTERS.manor_witch.respawnMs / 1000 + '초', '보호·축복 주문서, 장미 문장 장비와 무기'], ['강도 소굴 · 두목 방', mobName('bandit_chief','hideout'), RACE_NAMES.humanoid,
      `${PATTERN_NAMES.blink} + ${named(PATTERN_NAMES.knife_fan,'knife_fan')}`, MONSTERS.bandit_chief.hp, MONSTERS.bandit_chief.attack, MONSTERS.bandit_chief.defense,
      MONSTERS.bandit_chief.respawnMs / 1000 + '초', `금화 주머니 ${MONSTERS.bandit_chief.gold}금화 · ${MONSTERS.bandit_chief.loot.map(([id,chance]) => itemName(id) + ' (' + percent(chance) + ')').join(', ')}`],
      ...FLOORS.map(floorRow)])
}

function ruleSections() {
  const r = RULES
  return [
    '## 규칙 요약', '### 능력치와 경험치',
    `생성 때 힘·민첩·체력·마력·마나에 ${r.creation_points}점을 배분한다. 이때 각 능력치는 직업 기본값 포함 ${r.creation_cap}까지 올릴 수 있다. ${r.first_stat_level}레벨부터 레벨마다 1점을 받는다.`,
    `유효 능력치는 첫 ${r.soft_first}점 전부, 이후 ${r.soft_second}점까지 증가분의 1/${r.soft_mid_divisor}, 그 위 증가분의 1/${r.soft_high_divisor}을 합한다. HP는 체력, MP는 마나의 유효값 S를 쓴다. 최대치는 ⌊기본값 + ${r.resource_factor}S + (레벨−1) × (직업 성장값 + ⌊S/${r.growth_divisor}⌋)⌋에 장비의 최대치 보너스를 더한다.`,
    table(['직업', '기본 HP / MP', '레벨당 HP / MP 성장값'], jobs.map(([id, j]) => {
      const g = GROWTH[id]
      return [named(j.name, id), `${g.hpBase} / ${g.mpBase}`, `${g.hpGrowth} / ${g.mpGrowth}`]
    })),
    `다음 레벨 필요 경험치는 Lv.${r.xp_knee}까지 n = 현재 레벨−1일 때 ${r.xp_base} + ${r.xp_linear}n + ${r.xp_quadratic}n²이다. 이후 직전 필요량의 ${r.xp_factor}배씩 증가하며 Lv.${r.level_cap}에서 성장이 끝난다.`,
    '### 전투',
    table(['판정', '적용 규칙'], [
      ['크기·공속', `기사 근접 공격은 대상 크기에 맞는 무기 공격을 쓴다. 기본 공격 간격 ${r.player_attack_ms}ms를 민첩·가속·변신·무기 공속 배율로 나누며 최소 ${r.min_attack_ms}ms다. 마법 기본 공격에는 무기 공속을 적용하지 않는다.`],
      ['추가 타격·언데드·치명타', `근접 명중 시 고정 추가 타격을 더하고, 언데드면 전용 보너스를 곱한다. 마지막에 치명타 ×${COMBAT.critMultiplier}를 적용한다. 물리는 유효 민첩, 마법은 유효 마력에 따라 확률이 오르며 상한은 각각 ${percent(COMBAT.critCap)}, ${percent(COMBAT.spellCritCap)}다.`],
      ['중독', `일반 독 종족의 근접 피해에 ${percent(COMBAT.poisonChance)} × (1−중독 저항) 확률로 걸린다. ${COMBAT.poisonDuration / 1000}초간 ${COMBAT.poisonInterval / 1000}초마다 최대 HP의 ${percent(COMBAT.poisonHpFraction)} 피해를 받으며 중첩되지 않는다.`],
      ['MR·막기·반사', `술사 마법탄은 방어의 ${percent(COMBAT.casterArmorFactor)}를 적용한다. MR은 방어 계산 뒤 마법 피해를 최대 ${percent(COMBAT.mrCap)} 줄인다. 방패는 근접 평타를 막으며 마법사의 막기 확률은 기사 기준 ×${r.mage_block_factor}, 상한은 ${percent(r.block_cap)}다. 반사 방패로 막기 성공 시 들어온 물리 피해의 반사 비율만큼 공격자에게 되돌린다. 양손 무기를 들면 방패를 해제한다.`],
      ['정면 방패·기절', `방패병은 바라보는 정면 3방향(±45°) 피격 피해를 크게 줄이며 측면·후면은 정상 피해를 받는다. 몹의 기절 공격에 맞으면 지속 시간 동안 이동·공격·물약·스킬이 모두 중단된다.`],
      ['음식 버프·부활의 돌', `주먹밥은 ${r.food_hp_duration_ms / 60000}분간 최대 HP를 +${r.food_hp_bonus} 높이며 재사용 시 시간만 갱신한다. 부활의 돌 소지 중 사망하면 사망 처리 전에 1개를 소모해 제자리에서 최대 HP의 ${percent(r.revive_stone_hp_fraction)}로 즉시 부활하며 ${r.revive_stone_cooldown_ms / 1000}초간 재발동하지 않는다.`],
    ]),
    '### 강화', `안전선까지 확정 성공한다. 일반·축복은 위험 강화 실패 시 장비가 사라지고 보호는 단계를 유지한다. 축복은 성공 시 ${BLESSING.map(r => '+' + r.gain + ' (' + percent(r.chance) + ')').join(' · ')} 중 한 번 추첨한다. 장신구는 강화할 수 없다. 개별 안전선은 무기 표의 특성에 표시했다.`,
    table(['대상', '기본 안전선', '+1당 증가', '안전선 다음 단계부터 성공률 (마지막 값 유지)'],
      Object.entries(ENHANCEMENT).map(([type, e]) => [type === 'weapon' ? '무기' : '방어구·방패',
        '+' + e.safe, (type === 'weapon' ? '공격 +' : '방어 +') + e.bonus, e.chances.map(percent).join(' → ')])),
    '### 변신과 스킬',
    `변신 주문서로 레벨에 맞는 모습을 골라 ${r.morph_duration_ms / 60000}분간 유지한다. 모습마다 이동·공속·사거리와 스킬 허용 여부가 다르다. 맨몸 변신은 장착 무기 대신 고유 공격력을 쓴다.`,
    table(['변신 모습', '필요 Lv.', '무기', '스킬'], Object.entries(MORPHS).map(([id, m]) =>
      [named(m.name, id), m.level, m.naturalWeapon === null ? '장착 무기' : '맨몸 +' + m.naturalWeapon, m.skills ? '가능' : '제한'])),
    table(['스킬', '직업', '습득 Lv.', 'MP', '효과'], SKILL_IDS.map(id => {
      const s = SKILLS[id]
      return [named(s.name, id), JOBS[s.job].name, s.level, s.mp, skillDescription(id)]
    })),
    '### 자동사냥',
    `시작점을 중심으로 기본 ${DEFAULT_AUTO.radius}칸 안에서 사냥하고 ${DEFAULT_AUTO.pickupRadius}칸 안의 드랍을 줍는다. 보스 포함, 공격 스킬 우선순위, 가속·변신 유지 등을 설정할 수 있다. 기본값은 HP ${DEFAULT_AUTO.healHp}% 미만에서 물약 사용, ${DEFAULT_AUTO.returnHp}% 미만에 물약이 없거나 가방이 차면 귀환석 사용이다. 직접 조작·사망·접속 종료 시 멈춘다.`,
  ]
}

function render() {
  return [
    'design/data 에서 자동 생성, 직접 고치지 말 것', '# 게임 현황', '## 한눈에', overview(),
    '## 맵·층', `${TOWN_NAME}은 지상 (field)의 안전지대다. 표의 마릿수는 소환수를 제외한 고정 출현 지점 수다. 배율은 일반 몹 능력치와 경험치·금화 순이다.`,
    mapTable(), '## 몹', 'HP·공격·방어는 가장 얕은 고정 출현지에서 만나는 값이다. 현지형 몹은 동굴에서 같은 크기의 현지 슬라임·멧돼지 HP·공격·드랍을 쓰고 방어는 현지값에 고유값을 더한다. HP·공격·방어는 층 배율을 곱해 반올림한다. 층별 화면 이름은 맵·층 표에 있다.',
    monsterTable(), '## 보스', `HP·공격·방어는 출현 위치의 최종값이다. 지상 보스는 구역별 소모품과 희귀 장비를, 층 보스는 처치 시 ${percent(RULES.trophy_chance)} 확률로 전용품 하나를 균등 추첨한다.`,
    bossTable(), ...itemSections(), ...ruleSections(),
    '## 기획이 바꿀 때 참고',
    table(['변경 대상', '수정 위치', '작업 범위'], [
      ['이름·수치·가격', 'design/data의 직업·몹·장비·아이템 표, shop.csv, rules.csv 등', 'CSV에서 기존 값 수정'],
      ['지상 구역·보스', 'zones.csv, field_bosses.csv, monsters.csv, spawns.csv, drops.csv', 'CSV에서 구역 권장 레벨·배율·보스 보상·출현 수정'],
      ['마녀의 저택', 'destinations.csv, manor_sections.csv, manor_spawns.csv, manor_layout.csv, blessing.csv, drops.csv, rules.csv', '구간·출현·지형·분신·강화·드랍'],
      ['강도 소굴', 'hideout_sections.csv, hideout_spawns.csv, monsters.csv, drops.csv, rules.csv', '구간·무리 배치·보상과 두목 칼 뿌리기 수치'],
      ['층 테마·보스 교체', 'floors.csv, bosses.csv, spawns.csv, items.csv', 'CSV에서 층 이름·접두어·배율, 기존 패턴·보스·이동석 연결 및 출현을 함께 수정'],
      ['드랍·전리품', 'drops.csv, drop_extensions.csv, bosses.csv, field_bosses.csv', 'CSV에서 기본 드랍·층별 대체품·보스 전용품 수정'],
      ['새 패턴·스킬 동작·전투 규칙', 'shared/src, server/src', '개발에서 판정·행동과 시험 추가'],
      ['새 화면·외형·맵 지형', 'client/src, shared/src/map.ts', '개발에서 UI·렌더링·벽·계단·이동 경로 구현'],
    ]),
  ].join('\n\n') + '\n'
}

const root = new URL('../../', import.meta.url)
const path = 'design/현황.md'
const file = fileURLToPath(new URL(path, root))
const expected = render()
let current
try { current = readFileSync(file, 'utf8') } catch (e) { if (e.code !== 'ENOENT') throw e }
if (process.argv.includes('--check')) {
  // prepare/build may already have refreshed the working copy. Check HEAD as well.
  let committed
  try { committed = execFileSync('git', ['show', 'HEAD:./' + path], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) }
  catch { /* Missing document or commit. */ }
  if (expected !== current || expected !== committed) {
    console.error('현황.md 를 다시 생성해 커밋하라 (npm run status)')
    process.exitCode = 1
  }
} else if (expected !== current) {
  const tmp = file + '.' + process.pid + '.tmp'
  writeFileSync(tmp, expected)
  renameSync(tmp, file)
}
