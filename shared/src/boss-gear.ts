import { BOSS_GEAR, FIELD_BOSS_GEAR, TROPHIES } from './generated/tables.js'
export { BOSS_GEAR, FIELD_BOSS_GEAR, TROPHIES }

export function isTrophy(item: string): item is keyof typeof BOSS_GEAR { return Object.hasOwn(BOSS_GEAR, item) }
export function isFieldBossGear(item: string): item is keyof typeof FIELD_BOSS_GEAR { return Object.hasOwn(FIELD_BOSS_GEAR, item) }
export function isRareGear(item: string): boolean { return item === 'gold_earring' || isTrophy(item) || isFieldBossGear(item) }
