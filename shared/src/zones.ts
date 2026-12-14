import { FIELD_BOSSES, ZONES } from './generated/tables.js'
export { FIELD_BOSSES, ZONES }

export type FieldZone = typeof ZONES[number]
export type FieldZoneId = FieldZone['id']
export type FieldBossId = keyof typeof FIELD_BOSSES
export type FieldBossPattern = typeof FIELD_BOSSES[FieldBossId]['pattern'] | 'necro_aoe'

export const ZONE_BY_ID = Object.fromEntries(ZONES.map(z => [z.id, z])) as Record<FieldZoneId, FieldZone>

export const FIELD_PATTERN_NAMES: Record<FieldBossPattern, string> = {
  plow_slam: '쟁기 내려찍기',
  root_heal: '뿌리 자가치유',
  necro_ritual: '부하 되살리기',
  necro_aoe: '사령 광역마법',
  shield_bash: '방패 정면 강타',
}
