// Project normalized CSV rows into the public shapes used by the client and server.
import { effectFields } from './schema.mjs'

function pick(row, keys) { return Object.fromEntries(keys.map(k => [k, row[k]])) }
function index(rows, project) { return Object.fromEntries(rows.map(r => [r.id, project(r)])) }
function group(rows, key, project) {
  return Object.fromEntries(Object.entries(Object.groupBy(rows, r => r[key])).map(([id, group]) => [id, group.map(project)]))
}
export function generate(t) {
  const prices = new Map(t.shop.map(r => [r.item, r.buy]))
  const buy = id => prices.get(id) ?? null
  const rules = index(t.rules.filter(r => !r.id.startsWith('combat_')), r => r.value)
  const families = index(t.families, ({ id, ...spec }) => spec)
  const gear = [...t.weapons,...t.armors,...t.accessories].sort((a,b) => a.order - b.order)
  const gearItems = index(gear, ({ id, order, family, small, large, speed, pace, hands, ...spec }) => {
    const item = { kind: 'gear', ...spec, buy: buy(id) }
    if (family) item.melee = { family, small, large, ...families[family],
      speed: speed ?? families[family].speed, pace: pace ?? families[family].pace, hands: hands ?? families[family].hands }
    return item
  })
  const itemSpec = ({ id, description, ...spec }) => ({ ...spec, buy: buy(id) })
  const loot = group(t.drops,'monster',r => r.minCount ? [r.item,r.chance,r.alternatives ?? null,r.minCount,r.maxCount] : r.alternatives ? [r.item,r.chance,r.alternatives] : [r.item,r.chance])
  const monsters = index(t.monsters, ({ id, localTier, lootGroup, ...m }) => ({ ...m, loot: loot[lootGroup] }))
  const bossById = new Map(t.bosses.map(r => [r.id,r]))
  const dungeonBossBase = {
    size: 'large', shape: 'cinderKnight',
    attackMs: rules.boss_attack_ms, sight: rules.boss_sight, leash: rules.boss_leash,
    xp: rules.boss_xp, goldChance: 1,
  }
  const floors = [...t.floors].sort((a,b) => a.depth - b.depth).map(({ name, ...f }) => {
    const b = bossById.get(f.boss)
    monsters[b.id] = { ...dungeonBossBase, name: b.name, race: b.race, tone: f.depth === 1 ? 'cave' : 'crypt',
      hp: b.hp / f.stats, attack: b.attack / f.stats, defense: b.defense / f.stats, stepMs: b.stepMs,
      respawnMs: b.respawnMs, gold: b.gold, loot: b.bonusItem ? [...loot[b.lootGroup], [b.bonusItem, b.bonusChance]] : loot[b.lootGroup] }
    return { ...f, ...pick(b,['name','pattern','hp','attack','defense','stepMs','bonusItem','bonusChance']) }
  })
  const combatKey = k => k.slice('combat_'.length).replace(/_([a-z])/g, (_, c) => c.toUpperCase())
  const sections = rows => [...rows].sort((a,b) => b.minY - a.minY)
  const packs = rows => rows.map(({ monster, x, y, pack }) => ({ kind: monster, at: { x, y }, pack }))
  const tables = {
    FAMILIES: families, GEAR: gearItems,
    CONSUMABLES: index(t.items.filter(i => i.kind !== 'book'),itemSpec),
    BOOKS: index(t.items.filter(i => i.kind === 'book'),itemSpec),
    ITEM_DESCRIPTIONS: index(t.items.filter(i => i.description),r => r.description),
    HEAL_ITEMS: t.items.filter(i => i.kind === 'heal').map(i => i.id),
    BUFF_ITEMS: t.items.filter(i => i.kind === 'speed').map(i => i.id),
    FOOD_ITEMS: t.items.filter(i => i.kind === 'food').map(i => i.id),
    SHOP_IDS: t.shop.map(r => r.item),
    TROPHIES: index(t.bosses,r => r.trophies),
    ZONES: t.zones,
    HIDEOUT_SECTIONS: sections(t.hideout_sections),
    HIDEOUT_SPAWNS: packs(t.hideout_spawns),
    MANOR_SECTIONS: sections(t.manor_sections), MANOR_SPAWNS: packs(t.manor_spawns),
    MANOR_LAYOUT: t.manor_layout, BLESSING: t.blessing,
    DESTINATIONS: index(t.destinations, ({ id, x, y, ...spec }) => ({ ...spec, at: { x, y } })),
    FIELD_BOSSES: index(t.field_bosses, ({ id, ...fb }) => fb),
    FLOORS: floors,
    MAP_NAMES: Object.fromEntries(t.floors.map(r => [r.map,r.name])),
    MONSTERS: monsters, LOCAL_TIER_IDS: t.monsters.filter(r => r.localTier).map(r => r.id),
    SPAWNS: Object.fromEntries(['field',...floors.map(f => f.map)].map(map => [map,
      t.spawns.filter(r => r.map === map).map(r => ({ kind: r.monster, at: { x: r.x, y: r.y } }))])),
    DROP_EXTENSIONS: t.drop_extensions,
    JOBS: index(t.jobs,r => pick(r,['name','range'])),
    BASE_STATS: index(t.jobs,r => pick(r,['strength','agility','vitality','magic','mana'])),
    GROWTH: index(t.jobs,r => pick(r,['hpBase','mpBase','hpGrowth','mpGrowth','defenseGrowth','primaryFactor'])),
    STARTER_GEAR: index(t.jobs,r => pick(r,['weapon','armor'])),
    SKILLS: index(t.skills,r => ({ ...pick(r,['job','name','level','mp','cast','cooldown','range','target','availability']),
      price: buy('book_' + r.id), effect: { kind: r.effect, ...pick(r,effectFields[r.effect]) } })),
    MORPHS: index(t.morphs,({ id, ...form }) => ({ ...form, naturalWeapon: form.naturalWeapon ?? null })),
    SPEED_BUFFS: index(t.buffs,({ id,...buff }) => buff),
    ENHANCEMENT: index(t.enhancement,({ id,...spec }) => spec),
    RULES: rules,
    COMBAT: Object.fromEntries(t.rules.filter(r => r.id.startsWith('combat_')).map(r => [combatKey(r.id),r.value])),
  }
  const declarations = Object.entries(tables).map(([name,value]) =>
    `export const ${name} = ${JSON.stringify(value,null,2)} as const\n`)
  const trophies = t.bosses.flatMap(b => b.trophies)
  declarations.push('export const BOSS_GEAR = {\n' + trophies.map(id => `  ${JSON.stringify(id)}: GEAR[${JSON.stringify(id)}],`).join('\n') + '\n} as const\n')
  const fieldBossGear = t.field_bosses.flatMap(b => b.rareItems)
  declarations.push('export const FIELD_BOSS_GEAR = {\n' + fieldBossGear.map(id => `  ${JSON.stringify(id)}: GEAR[${JSON.stringify(id)}],`).join('\n') + '\n} as const\n')
  return '// CSV에서 자동 생성. 직접 고치지 마세요. npm run data\n' + declarations.join('\n')
}
