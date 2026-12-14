import { BOSS_GEAR, TROPHIES } from './generated/tables.js'
export { BOSS_GEAR, TROPHIES }

export function isTrophy(item: string): item is keyof typeof BOSS_GEAR { return Object.hasOwn(BOSS_GEAR, item) }
