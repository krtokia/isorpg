import { HIDEOUT_SPAWNS, MANOR_SPAWNS, BLESSING, CONSUMABLES, SPEED_BUFFS, FOOD_ITEMS, RULES, MONSTERS as monsters, LOCAL_TIER_IDS, SPAWNS, DROP_EXTENSIONS, SHOP_IDS } from './generated/tables.js'
import { COMBAT } from './combat.js'
import type { AttackType, Race } from './combat.js'
import type { MonsterSize } from './melee.js'
import { dungeonFloor, FLOORS, floorTable } from './floors.js'
import type { DungeonBoss } from './floors.js'
import { FIELD_BOSSES, ZONE_BY_ID } from './zones.js'
import type { FieldBossId, FieldZoneId } from './zones.js'
import { TROPHIES } from './boss-gear.js'
import { GEAR_ITEMS } from './gear.js'
import type { GearId } from './gear.js'
import { BOOKS, SKILLS } from './skills.js'
import type { SkillId } from './skills.js'
import type { MapId, Point } from './map.js'

export * from './gear.js'
export { SPEED_BUFFS, SHOP_IDS, FOOD_ITEMS }
export { HEAL_ITEMS, BUFF_ITEMS } from './generated/tables.js'

export const TICK_MS = RULES.tick_ms
export const PLAYER_STEP_MS = RULES.player_step_ms
export const PLAYER_ATTACK_MS = RULES.player_attack_ms
export const DROP_LIFETIME_MS = RULES.drop_lifetime_ms
export const POTION_COOLDOWN_MS = RULES.potion_cooldown_ms
export const RETURN_CAST_MS = RULES.return_cast_ms
export const QUICKBAR_KEYS = '1234567890'
export const QUICKBAR_SIZE = QUICKBAR_KEYS.length
export const BAG_SLOTS = RULES.bag_slots
export const STACK_LIMIT = RULES.stack_limit
export const BUFF_WARNING_MS = RULES.buff_warning_ms

export const BUFFS = {
  ...SPEED_BUFFS,
  poison: { duration: COMBAT.poisonDuration },
  experience: { duration: RULES.experience_duration },
  food_hp: { duration: RULES.food_hp_duration_ms, maxHp: RULES.food_hp_bonus },
  revive_cd: { duration: RULES.revive_stone_cooldown_ms },
} as const
export type BuffId = keyof typeof BUFFS
export type BuffTimes = Partial<Record<BuffId, number>>

export const ITEMS = { ...CONSUMABLES, ...GEAR_ITEMS, ...BOOKS } as const
export type ItemId = keyof typeof ITEMS
type ItemsOf<Filter> = { [Id in ItemId]: (typeof ITEMS)[Id] extends Filter ? Id : never }[ItemId]
export type WeaponId = ItemsOf<{ kind: 'gear'; slot: 'weapon' }>
export type ConsumableId = Exclude<ItemId, GearId>
export type Binding = ConsumableId | SkillId
export type ScrollId = ItemsOf<{ kind: 'enhance' }>
export type Inventory = Partial<Record<ItemId, number>>
export type Loot = { kind: 'gold'; amount: number } | { kind: 'item'; item: ItemId; amount: number }
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[]

export function isGear(item: ItemId): item is GearId {
  return ITEMS[item].kind === 'gear'
}

export function isScroll(item: ItemId): item is ScrollId {
  return ITEMS[item].kind === 'enhance'
}

export function isWard(scroll: ScrollId) { return scroll === 'ward_blade' || scroll === 'ward_coat' }
export function isBlessed(scroll: ScrollId) { return scroll === 'bless_blade' || scroll === 'bless_coat' }
export function scrollGain(scroll: ScrollId, random: () => number) {
  if (!isBlessed(scroll)) return 1
  const roll = random()
  let cumulative = 0
  for (const { gain, chance } of BLESSING) {
    cumulative += chance
    // Compare the decimal CSV boundary (0.6 + 0.3 has a binary rounding error).
    if (roll < Number(cumulative.toPrecision(15))) return gain
  }
  return BLESSING[BLESSING.length - 1].gain
}

export function scrollRange(scroll: ScrollId, level: number) {
  return isBlessed(scroll) ? `+${level + BLESSING[0].gain}~+${level + BLESSING[BLESSING.length - 1].gain}` : `+${level + 1}`
}

export function actionTimes(buffs: BuffTimes, now: number, bloodRush = false) {
  let stepMs: number = PLAYER_STEP_MS
  let attackMs: number = PLAYER_ATTACK_MS
  for (const buff of Object.keys(SPEED_BUFFS) as (keyof typeof SPEED_BUFFS)[]) {
    if (buff === 'spark' && bloodRush) {
      attackMs /= SKILLS.blood_rush.effect.attackSpeed
      continue
    }
    if ((buffs[buff] ?? 0) <= now) continue
    stepMs /= SPEED_BUFFS[buff].step
    attackMs /= SPEED_BUFFS[buff].attack
  }
  return { stepMs, attackMs }
}

export type MonsterShape = 'mossling' | 'thornback' | 'cinderKnight' | 'caveBat' | 'silkSpider' | 'stoneBear'
  | 'skeletonSoldier' | 'skeletonKnight' | 'poisonToad' | 'darkCaster'
  | 'scarecrow' | 'tiller_machine' | 'forest_wolf' | 'goblin_slinger' | 'treant' | 'treant_root'
  | 'zombie' | 'skeleton_archer' | 'necromancer' | 'shield_trooper' | 'spear_trooper' | 'rebel_archer'
  | 'imp' | 'floating_tome' | 'enchanted_armor' | 'manor_witch'
  | 'bandit_blade' | 'bandit_slinger' | 'bandit_chief'

interface MonsterSpec {
  race: Race
  size: MonsterSize
  slowMs?: number
  name: string
  shape: MonsterShape
  tone: 'field' | 'cave' | 'crypt'
  hp: number
  attack: number
  defense: number
  attackMs: number
  sight: number
  leash: number
  stepMs: number
  respawnMs: number
  xp: number
  gold: number
  goldChance: number
  loot: readonly (readonly [ItemId, number, (readonly GearId[] | null)?, number?, number?])[]
  zone?: FieldZoneId
  localDefense?: number
  localAttackMs?: number
  localStepMs?: number
  localRespawnMs?: number
  localSight?: number
  localLeash?: number
  range?: number
  attackKind?: AttackType
  projectile?: 'stone' | 'arrow'
  immobile?: boolean
  packRadius?: number
  frontReduction?: number
}

export const MONSTERS = monsters satisfies Record<string, MonsterSpec>
const localTiers = new Set<string>(LOCAL_TIER_IDS)

export type MonsterKind = keyof typeof MONSTERS

export function isFieldBoss(kind: MonsterKind): kind is FieldBossId {
  return Object.hasOwn(FIELD_BOSSES, kind)
}

export function isDungeonBoss(kind: MonsterKind): kind is DungeonBoss {
  return Object.hasOwn(TROPHIES, kind)
}

export function isBoss(kind: MonsterKind): boolean {
  return kind === 'manor_witch' || kind === 'bandit_chief' || isFieldBoss(kind) || isDungeonBoss(kind)
}

export function monsterName(kind: MonsterKind, map: MapId) {
  const f = dungeonFloor(map)
  if (f && f.depth > 2) {
    if (kind === 'flintMoss') return f.prefix + ' 슬라임'
    if (kind === 'basaltTusk') return f.prefix + ' 멧돼지'
  }
  return MONSTERS[kind].name
}

type Spawn = { kind: MonsterKind; at: Point; pack?: string }

export const MAP_COMBAT: Record<MapId, { stats: number; rewards: number; spawns: readonly Spawn[] }> = {
  field: { stats: 1, rewards: 1, spawns: SPAWNS.field },
  manor: { stats: 1, rewards: 1, spawns: MANOR_SPAWNS },
  hideout: { stats: 1, rewards: 1, spawns: HIDEOUT_SPAWNS },
  ...floorTable(FLOORS.map(f => [f.map, { stats: f.stats, rewards: f.rewards, spawns: SPAWNS[f.map] }] as const)),
}

export function monsterStats(kind: MonsterKind, map: MapId) {
  const spec: MonsterSpec = MONSTERS[kind]
  let habitat = spec
  const floor = dungeonFloor(map)
  if (floor && localTiers.has(kind)) {
    const large = spec.size === 'large'
    habitat = floor.depth === 1 ? (large ? MONSTERS.shaleTusk : MONSTERS.sootMoss)
      : (large ? MONSTERS.basaltTusk : MONSTERS.flintMoss)
  }
  const zone = map === 'field' && spec.zone ? ZONE_BY_ID[spec.zone] : undefined
  const stats = floor ? MAP_COMBAT[map].stats : (zone && !isFieldBoss(kind) ? zone.stats : 1)
  const rewards = floor ? MAP_COMBAT[map].rewards : (zone && !isFieldBoss(kind) ? zone.rewards : 1)
  const local = habitat !== spec
  const extraDefense = local ? (spec.localDefense ?? spec.defense) : 0
  return {
    ...spec,
    loot: habitat.loot,
    attackMs: local ? spec.localAttackMs ?? spec.attackMs : spec.attackMs,
    stepMs: local ? spec.localStepMs ?? spec.stepMs : spec.stepMs,
    respawnMs: local ? spec.localRespawnMs ?? spec.respawnMs : spec.respawnMs,
    sight: local ? spec.localSight ?? spec.sight : spec.sight,
    leash: local ? spec.localLeash ?? spec.leash : spec.leash,
    hp: Math.round(habitat.hp * stats),
    attack: Math.round(habitat.attack * stats),
    defense: Math.round((habitat.defense + extraDefense) * stats),
    xp: Math.round(habitat.xp * rewards),
    gold: Math.round(habitat.gold * rewards),
  }
}

export const LEVEL_CAP = RULES.level_cap

export function legacyXpNeeded(level: number): number {
  return 30 + (level - 1) * 22 + Math.max(0, level - 37) ** 2 * 8
}

export function xpNeeded(level: number): number {
  const n = Math.min(level, RULES.xp_knee) - 1
  return (RULES.xp_base + RULES.xp_linear * n + RULES.xp_quadratic * n ** 2) * RULES.xp_factor ** Math.max(0, Math.min(level, LEVEL_CAP - 1) - RULES.xp_knee)
}

const compactXp = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 2 })
export function formatXp(xp: number) {
  return compactXp.format(xp)
}

export function gainXp(level: number, xp: number, amount: number): { level: number; xp: number } {
  if (level >= LEVEL_CAP) return { level: LEVEL_CAP, xp: 0 }
  xp += amount
  while (level < LEVEL_CAP && xp >= xpNeeded(level)) {
    xp -= xpNeeded(level)
    level++
  }
  return { level, xp: level >= LEVEL_CAP ? 0 : xp }
}

export function deathXpLoss(xp: number): number {
  return xp > 0 ? Math.max(1, Math.floor(xp * RULES.death_xp_loss)) : 0
}

export function rollDamage(power: number, random: () => number, missChance: number = RULES.default_miss): number {
  if (random() < missChance) return 0
  return Math.max(1, power + Math.floor(random() * RULES.damage_spread) - RULES.damage_offset)
}

export function experiencePotionChance(kind: MonsterKind, map: MapId) {
  const depth = dungeonFloor(map)?.depth ?? 0
  return isBoss(kind) ? RULES.boss_potion_base + RULES.boss_potion_depth * depth
    : RULES.mob_potion_base + RULES.mob_potion_depth * depth
}

export function earringChance(base: number, wearing: boolean) {
  return wearing ? Math.min(1, base * (1 + RULES.gold_earring_bonus)) : base
}

export function rollLoot(kind: MonsterKind, random: () => number, map: MapId = 'field', wearingGoldEarring = false): Loot[] {
  const { gold, goldChance, loot: items } = monsterStats(kind, map)
  const floor = dungeonFloor(map)
  const loot: Loot[] = []
  // A guaranteed reward skips the probability roll.
  if (gold > 0 && (goldChance === 1 || random() < goldChance)) loot.push({ kind: 'gold', amount: gold })
  for (const [item, baseChance, alternatives, minCount = 1, maxCount = minCount] of items as MonsterSpec['loot']) {
    const eligible = (isScroll(item) && !isWard(item)) || (kind === 'bandit_chief' && item === 'gold_earring')
    const chance = earringChance(baseChance, eligible && wearingGoldEarring)
    const roll = random()
    if (roll < chance) {
      const fraction = roll / chance
      let pool: readonly GearId[] | undefined = alternatives ?? undefined
      if (floor && pool) {
        const extra = DROP_EXTENSIONS.find(r => r.item === item && r.minDepth <= floor.depth && r.maxDepth >= floor.depth)
        if (extra) pool = [...pool, ...extra.alternatives]
      }
      const share = RULES.original_share
      const chosen = pool && fraction >= share ? pool[Math.floor((fraction - share) / (1 - share) * pool.length)] : item
      loot.push({ kind: 'item', item: chosen, amount: minCount === maxCount ? minCount : minCount + Math.floor(random() * (maxCount - minCount + 1)) })
    }
  }
  if (!floor && isFieldBoss(kind)) {
    const fb = FIELD_BOSSES[kind]
    if ('bonusItem' in fb && fb.bonusItem && fb.bonusCount && fb.bonusChance) {
      if (fb.bonusChance === 1 || random() < fb.bonusChance) {
        loot.push({ kind: 'item', item: fb.bonusItem, amount: fb.bonusCount })
      }
    }
    if (fb.rareChance > 0 && fb.rareItems.length > 0) {
      const roll = random()
      const chance = earringChance(fb.rareChance, wearingGoldEarring)
      if (roll < chance) {
        const index = Math.min(fb.rareItems.length - 1, Math.floor(roll / (chance / fb.rareItems.length)))
        loot.push({ kind: 'item', item: fb.rareItems[index], amount: 1 })
      }
    }
  }
  if (floor) {
    const boss = kind === floor.boss
    const next = FLOORS.at(floor.depth)
    const stoneChance = boss ? (next ? RULES.boss_stone : RULES.last_boss_stone) : RULES.mob_stone
    if (random() < stoneChance) loot.push({ kind: 'item', item: floor.stone, amount: 1 })
    if (next && random() < (boss ? RULES.boss_next_stone : RULES.mob_next_stone)) loot.push({ kind: 'item', item: next.stone, amount: 1 })
    if (boss) {
      const roll = random()
      const chance = earringChance(RULES.trophy_chance, wearingGoldEarring)
      if (roll < chance) {
        const trophies = TROPHIES[floor.boss]
        const index = Math.floor(roll / (chance / trophies.length))
        loot.push({ kind: 'item', item: trophies[index], amount: 1 })
      }
    }
  }
  if (random() < experiencePotionChance(kind, map)) loot.push({ kind: 'item', item: 'experiencePotion', amount: 1 })
  return loot
}
