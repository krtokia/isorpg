import { FLOORS } from '../../shared/src/floors.ts'

export const named = (name, id) => `${name} (${id})`
export const percent = value => Number((value * 100).toFixed(8)) + '%'

export function table(headers, rows) {
  const cell = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\r\n?|\n/g, '<br>')
  const line = cells => '| ' + cells.map(cell).join(' | ') + ' |'
  return [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n')
}

// Keep repeated locations short, preserving gaps such as “2·4~5층”.
export function locations(maps) {
  const ranges = []
  for (const { map, depth } of FLOORS) {
    if (!maps.has(map)) continue
    const last = ranges.at(-1)
    if (last && last[1] === depth - 1) last[1] = depth
    else ranges.push([depth, depth])
  }
  const floors = ranges.map(([a, b]) => a === b ? a : `${a}~${b}`).join('·')
  return [maps.has('field') && '지상', floors && floors + '층', maps.has('hideout') && '강도 소굴', maps.has('manor') && '마녀의 저택'].filter(Boolean).join(', ')
}
