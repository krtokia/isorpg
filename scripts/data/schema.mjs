// A trailing ? means a blank cell omits the optional property.
const bonus = {
  strength: 'uint?', agility: 'uint?', vitality: 'uint?', magic: 'uint?', mana: 'uint?',
  maxHp: 'uint?', maxMp: 'uint?', hpRegen: 'uint?', mpRegen: 'uint?', crit: 'probability?',
  spellCrit: 'probability?', extraHit: 'uint?', undeadBonus: 'nonnegative?', mr: 'probability?',
  poisonResist: 'probability?', potionBonus: 'nonnegative?', bagBonus: 'uint?', hitBonus: 'probability?',
}
const gear = { id: 'id', order: 'positiveInt', name: 'text', icon: 'key', sell: 'uint', power: 'uint' }
const race = 'slime|beast|undead|poison|caster|construct|humanoid|plant'
const shape = 'mossling|thornback|cinderKnight|caveBat|silkSpider|stoneBear|skeletonSoldier|skeletonKnight|poisonToad|darkCaster'
  + '|scarecrow|tiller_machine|forest_wolf|goblin_slinger|treant|treant_root|zombie|skeleton_archer|necromancer|shield_trooper|spear_trooper|rebel_archer|bandit_blade|bandit_slinger|bandit_chief|imp|floating_tome|enchanted_armor|manor_witch'

const section = { name: 'text', minY: 'uint', minLevel: 'positiveInt', maxLevel: 'positiveInt', sight: 'uint', color: 'color' }
const packSpawn = { monster: 'key', x: 'uint', y: 'uint', pack: 'key?' }
export const schemas = {
  items: { id: 'id', name: 'text', kind: 'mana|heal|speed|experience|food|revive|material|morph|return|enhance|waystone|teleport|travel|book',
    icon: 'key', sell: 'uint', restore: 'uint?', heal: 'uint?', buff: 'key?', job: 'key?', slot: 'weapon|armor?',
    destination: 'key?', skill: 'key?', description: 'text?' },
  weapons: { ...gear, slot: 'weapon', family: 'key?', small: 'uint?', large: 'uint?', speed: 'positive?',
    pace: 'text?', hands: 'hands?', stun: 'bool?', safeLevel: 'uint?', ...bonus },
  armors: { ...gear, slot: 'helm|armor|gloves|greaves|boots|shield', block: 'probability?', heavy: 'bool?', job: 'weaver?', ...bonus, reflect: 'probability?' },
  accessories: { ...gear, slot: 'belt|necklace|earring|ring', ...bonus },
  families: { id: 'id', name: 'text', speed: 'positive', pace: 'text', hands: 'hands' },
  shop: { item: 'key', buy: 'uint' },
  zones: { id: 'id', name: 'text', minLevel: 'positiveInt', maxLevel: 'positiveInt', stats: 'positive', rewards: 'positive', boss: 'key', color: 'color' },
  field_bosses: { id: 'key', zone: 'key', pattern: 'plow_slam|root_heal|necro_ritual|shield_bash', warningMs: 'positiveInt', cooldownMs: 'uint',
    rareChance: 'probability', rareItems: 'keys', bonusItem: 'key?', bonusCount: 'positiveInt?', bonusChance: 'probability?' },
  monsters: { id: 'id', name: 'text', race, size: 'small|large', shape, tone: 'field|cave|crypt', hp: 'positiveInt',
    attack: 'nonnegative', defense: 'uint', attackMs: 'positiveInt', sight: 'uint', leash: 'uint', stepMs: 'positiveInt',
    respawnMs: 'positiveInt', xp: 'uint', gold: 'uint', goldChance: 'probability', slowMs: 'uint?', lootGroup: 'key', localTier: 'bool',
    zone: 'key?', localDefense: 'uint?', localAttackMs: 'positiveInt?', localStepMs: 'positiveInt?',
    localRespawnMs: 'positiveInt?', localSight: 'uint?', localLeash: 'uint?', range: 'positiveInt?', attackKind: 'melee|ranged|magic?', projectile: 'stone|arrow?',
    immobile: 'bool?', packRadius: 'uint?', frontReduction: 'probability?' },
  floors: { depth: 'positiveInt', map: 'id', name: 'text', level: 'positiveInt', stats: 'positive', rewards: 'positive',
    prefix: 'text', color: 'color', stone: 'key', boss: 'key' },
  bosses: { id: 'id', name: 'text', race, pattern: 'slam|volley|summon|rage|blink', hp: 'positiveInt', attack: 'nonnegative',
    defense: 'uint', stepMs: 'positiveInt', respawnMs: 'positiveInt', gold: 'uint', lootGroup: 'key', trophies: 'keys', bonusItem: 'key?', bonusChance: 'probability?' },
  hideout_sections: { id: 'store|camp|guard', ...section },
  hideout_spawns: packSpawn,
  manor_sections: { id: 'garden|library|gallery', ...section },
  manor_spawns: packSpawn,
  manor_layout: { feature: 'wall|shelf|effigy|bramble|candle|armor_stand|banner|chamber|entrance|stairsUp', x: 'uint', y: 'uint', endX: 'uint', endY: 'uint' },
  destinations: { id: 'id', category: 'hunt|dungeon|boss', name: 'text', map: 'key', x: 'uint', y: 'uint' },
  blessing: { gain: 'positiveInt', chance: 'probability' },
  spawns: { map: 'key', monster: 'key', x: 'uint', y: 'uint' },
  drops: { monster: 'key', item: 'key', chance: 'probability', alternatives: 'keys?', minCount: 'positiveInt?', maxCount: 'positiveInt?' },
  drop_extensions: { item: 'key', minDepth: 'positiveInt', maxDepth: 'positiveInt', alternatives: 'keys' },
  jobs: { id: 'id', name: 'text', range: 'positiveInt', strength: 'uint', agility: 'uint', vitality: 'uint', magic: 'uint',
    mana: 'uint', hpBase: 'positiveInt', mpBase: 'positiveInt', hpGrowth: 'uint', mpGrowth: 'uint', defenseGrowth: 'nonnegative',
    primaryFactor: 'positive', weapon: 'key', armor: 'key' },
  skills: { id: 'id', job: 'key', name: 'text', level: 'positiveInt', mp: 'uint', cast: 'uint', cooldown: 'uint', range: 'uint',
    target: 'mob|self|ground', effect: 'strike|wave|stun|slow|ward|heal|haste|blink|regen|rush', power: 'positive?', radius: 'uint?',
    duration: 'positiveInt?', stat: 'attack|defense|strength?', bonus: 'uint?', fraction: 'probability?', moveSpeed: 'positive?', availability: 'retired|rare?',
    interval: 'positiveInt?', attackSpeed: 'positive?', leech: 'probability?', drain: 'probability?', hpFloor: 'probability?',
    material: 'key?', cost: 'positiveInt?' },
  morphs: { id: 'id', name: 'text', level: 'positiveInt', moveSpeed: 'positive', attackSpeed: 'positive', attack: 'integer',
    defense: 'integer', hit: 'probability', evade: 'probability', naturalWeapon: 'uint?', range: 'positiveInt',
    skills: 'bool', magic: 'integer', spellPower: 'positive' },
  buffs: { id: 'id', step: 'positive', attack: 'positive', duration: 'positiveInt' },
  enhancement: { id: 'weapon|armor', safe: 'uint', bonus: 'uint', chances: 'probabilities' },
  rules: { id: 'id', value: 'number', meaning: 'text' },
}

export const itemFields = { heal: ['heal'], mana: ['restore'], speed: ['buff'], experience: ['buff'], food: ['buff'],
  revive: [], enhance: ['slot'], waystone: ['destination'], book: ['skill'], material: [], morph: [], return: [], teleport: [], travel: [] }
export const effectFields = { strike: ['power'], wave: ['power', 'radius'], stun: ['power', 'duration'],
  slow: ['power', 'duration'], ward: ['stat', 'bonus', 'duration'], heal: ['fraction'], haste: ['moveSpeed'], blink: [],
  regen: ['duration', 'interval', 'fraction'], rush: ['duration', 'interval', 'attackSpeed', 'leech', 'drain', 'hpFloor', 'material', 'cost'] }
