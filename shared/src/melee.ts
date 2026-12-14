export type MonsterSize = 'small' | 'large'
export const SIZE_NAMES = { small: '작은 몹', large: '큰 몹' } as const
export const WEAPON_FAMILIES = {
  dagger: { name: '단검', speed: 1.18, pace: '빠름', hands: 1 },
  sword: { name: '장검', speed: 1, pace: '보통', hands: 1 },
  greatsword: { name: '대검', speed: .88, pace: '느림', hands: 2 },
  mace: { name: '철퇴', speed: .88, pace: '느림', hands: 2 },
  axe: { name: '도끼', speed: .88, pace: '느림', hands: 2 },
} as const

export function melee(family: keyof typeof WEAPON_FAMILIES, small: number, large: number,
  pace?: { speed: number; pace: string }) {
  return { family, small, large, ...WEAPON_FAMILIES[family], ...pace }
}
