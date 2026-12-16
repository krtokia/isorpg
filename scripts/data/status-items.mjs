import { ITEMS, ITEM_IDS, SHOP_IDS, MAP_COMBAT, MONSTERS, isFieldBoss, monsterStats, experiencePotionChance } from '../../shared/src/content.ts'
import { GEAR_ITEMS, GEAR_TYPES } from '../../shared/src/gear.ts'
import { DROP_EXTENSIONS, STARTER_GEAR, RULES, CONSUMABLES, BOOKS, ITEM_DESCRIPTIONS, SPEED_BUFFS } from '../../shared/src/generated/tables.ts'
import { COMBAT } from '../../shared/src/combat.ts'
import { TROPHIES } from '../../shared/src/boss-gear.ts'
import { FIELD_BOSSES, ZONE_BY_ID } from '../../shared/src/zones.ts'
import { JOBS, SKILLS } from '../../shared/src/skills.ts'
import { STAT_NAMES } from '../../shared/src/stats.ts'
import { dungeonFloor, FLOORS } from '../../shared/src/floors.ts'
import { locations, named, percent, table } from './status-format.mjs'

export const itemName = id => named(ITEMS[id].name, id)

// Use the effective loot table for each spawned monster, including local-tier replacements.
function itemSources() {
  const drops = new Map(ITEM_IDS.map(id => [id, new Set()]))
  const sources = new Map(ITEM_IDS.map(id => [id, []]))
  for (const id of SHOP_IDS) sources.get(id).push('상점')
  for (const [job, kit] of Object.entries(STARTER_GEAR)) {
    for (const id of Object.values(kit)) sources.get(id).push(JOBS[job].name + ' 시작 장비')
  }
  for (const [map, { spawns }] of Object.entries(MAP_COMBAT)) {
    const floor = dungeonFloor(map)
    for (const kind of new Set(spawns.map(s => s.kind))) {
      for (const [id, chance, alternatives] of monsterStats(kind, map).loot) {
        if (!chance) continue
        if (kind === 'bandit_chief' && id === 'gold_earring') {
          sources.get(id).push('강도 소굴 ' + named(MONSTERS[kind].name,kind))
          continue
        }
        if (kind === floor?.boss && id === floor.bonusItem) {
          sources.get(id).push(`${floor.depth}층 ${named(floor.name, kind)}`)
          continue
        }
        if (!alternatives || RULES.original_share > 0) drops.get(id).add(map)
        if (!alternatives || RULES.original_share >= 1) continue
        const extra = floor && DROP_EXTENSIONS.find(r => r.item === id && r.minDepth <= floor.depth && floor.depth <= r.maxDepth)
        for (const alt of [...alternatives, ...(extra?.alternatives ?? [])]) drops.get(alt).add(map)
      }
      if (experiencePotionChance(kind, map) > 0) drops.get('experiencePotion').add(map)
      if (!floor && isFieldBoss(kind)) {
        const fb = FIELD_BOSSES[kind]
        const label = `${ZONE_BY_ID[fb.zone].name} ${named(MONSTERS[kind].name, kind)}`
        if (fb.bonusItem && fb.bonusChance > 0) sources.get(fb.bonusItem).push(label)
        if (fb.rareChance > 0) {
          for (const id of fb.rareItems) sources.get(id).push(label)
        }
        continue
      }
      if (!floor) continue
      const boss = kind === floor.boss
      const next = FLOORS[floor.depth]
      const ownChance = boss ? (next ? RULES.boss_stone : RULES.last_boss_stone) : RULES.mob_stone
      if (ownChance > 0) drops.get(floor.stone).add(map)
      if (next && (boss ? RULES.boss_next_stone : RULES.mob_next_stone) > 0) drops.get(next.stone).add(map)
      if (boss && RULES.trophy_chance > 0) {
        for (const id of TROPHIES[kind]) sources.get(id).push(`${floor.depth}층 ${named(floor.name, kind)}`)
      }
    }
  }
  for (const [id, maps] of drops) if (maps.size) sources.get(id).push(locations(maps) + ' 드랍')
  return id => sources.get(id).join(' · ') || '획득처 없음'
}

const bonuses = { ...STAT_NAMES, maxHp: '최대 HP', maxMp: '최대 MP', hpRegen: 'HP 회복', mpRegen: 'MP 회복',
  extraHit: '추가 타격', bagBonus: '가방 칸' }
const rates = { crit: '물리 치명타', spellCrit: '마법 치명타', undeadBonus: '언데드 피해', mr: 'MR',
  poisonResist: '중독 저항', potionBonus: '물약 회복량', hitBonus: '명중', block: '기사 막기', reflect: '막기 반사' }
function traits(g, id) {
  const result = []
  for (const [key, name] of Object.entries(bonuses)) if (g[key]) result.push(`${name} +${g[key]}`)
  for (const [key, name] of Object.entries(rates)) if (g[key]) result.push(`${name} +${percent(g[key])}`)
  if (id === 'gold_earring') result.push(`강화 주문서·보스 고유 장비 드랍 확률 상대 +${percent(RULES.gold_earring_bonus)} (중복 안 됨) · 일반·축복 적용, 보호 제외`)
  if (g.job || g.heavy) result.push(JOBS[g.job ?? 'keeper'].name + ' 전용')
  if (g.stun) result.push(`기절 ${percent(COMBAT.stunChance)} · ${COMBAT.stunMs / 1000}초 (보스 면역)`)
  if (g.safeLevel !== undefined) result.push('안전 강화 +' + g.safeLevel)
  return result.join(' · ') || '—'
}

function useDescription(id) {
  const item = ITEMS[id]
  if (ITEM_DESCRIPTIONS[id]) return ITEM_DESCRIPTIONS[id]
  switch (item.kind) {
    case 'heal': return `HP ${item.heal} 회복`
    case 'mana': return `MP ${item.restore} 회복`
    case 'morph': return `${RULES.morph_duration_ms / 60000}분간 변신`
    case 'waystone': return dungeonFloor(item.destination).depth + '층 입구로 이동'
    case 'experience': return `${RULES.experience_duration / 60000}분간 처치 경험치 ×${RULES.experience_multiplier}`
    case 'food': return `${RULES.food_hp_duration_ms / 60000}분간 최대 HP +${RULES.food_hp_bonus}`
    case 'speed': {
      const buff = SPEED_BUFFS[item.buff]
      return `${item.job ? JOBS[item.job].name + ' 전용 · ' : ''}${buff.duration / 60000}분간 이동 ×${buff.step} · 공속 ×${buff.attack}`
    }
    case 'book': {
      const skill = SKILLS[item.skill]
      return `${JOBS[skill.job].name} Lv.${skill.level} · ${named(skill.name, item.skill)} 습득`
    }
  }
}

export function itemSections() {
  const source = itemSources()
  const gear = Object.entries(GEAR_ITEMS)
  const worn = (slots) => table(['부위', '이름', '방어', '특성', '획득처'], slots.flatMap(slot =>
    gear.filter(([, g]) => g.slot === slot).map(([id, g]) => [GEAR_TYPES[slot].name, itemName(id), g.power, traits(g, id), source(id)])))
  return [
    '## 장비', '### 무기', '공격 수치는 미강화 기준이다. 지팡이는 두 크기에 같은 공격력을 쓴다.',
    table(['이름', '계열', '손', '작은 몹 / 큰 몹', '공속', '특성', '획득처'],
      gear.filter(([, g]) => g.slot === 'weapon').map(([id, g]) => {
        const m = g.melee
        return [itemName(id), m ? named(m.name, m.family) : '지팡이', m?.hands === 2 ? '양손' : '한손',
          `${m?.small ?? g.power} / ${m?.large ?? g.power}`, `${m?.pace ?? '보통'} ×${m?.speed ?? 1}`, traits(g, id), source(id)]
      })),
    '### 방어구', worn(['helm', 'armor', 'gloves', 'greaves', 'boots']),
    '### 장신구', worn(['belt', 'necklace', 'earring', 'ring']), '### 방패', worn(['shield']),
    '## 소모품·상점', '### 소모품·재료·책',
    table(['이름', '용도', '획득처'], [...Object.keys(CONSUMABLES), ...Object.keys(BOOKS)].map(id =>
      [itemName(id), useDescription(id), source(id)])),
    '### 마을 상점', table(['판매 목록 (화면 순서)', '구매 금화'], SHOP_IDS.map(id => [itemName(id), ITEMS[id].buy])),
  ]
}
