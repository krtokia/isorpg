import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseCSV } from './csv.mjs'
import { schemas } from './schema.mjs'

const numeric = {
  number: Number.isFinite, integer: Number.isSafeInteger,
  positive: n => n > 0, nonnegative: n => n >= 0, probability: n => n >= 0 && n <= 1,
  uint: n => Number.isSafeInteger(n) && n >= 0, positiveInt: n => Number.isSafeInteger(n) && n > 0,
  hands: n => n === 1 || n === 2,
}
export const locations = new WeakMap()
export function fail(row, msg) { throw Error(`${locations.get(row)} ${msg}`) }
export function checkNumber(type, value, row, key) {
  if (!Number.isFinite(value) || !numeric[type](value)) fail(row, `${key} 숫자 범위 오류 (${type})`)
  return value
}
function cell(type, raw, row, key) {
  if (type.endsWith('?')) {
    if (!raw.trim()) return undefined
    type = type.slice(0, -1)
  }
  if (!raw.trim()) fail(row, `${key} 필수 칸이 비었습니다.`)
  if (type === 'text') return raw
  if (type === 'keys' || type === 'probabilities') {
    return raw.split('|').map(s => cell(type === 'keys' ? 'key' : 'probability', s, row, key))
  }
  if (Object.hasOwn(numeric, type)) {
    if (!/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) fail(row, `${key} 숫자가 필요합니다.`)
    return checkNumber(type, Number(raw), row, key)
  }
  if (type === 'bool' && ['true', 'false'].includes(raw)) return raw === 'true'
  if (type === 'color' && /^#[\da-f]{6}$/i.test(raw)) return raw
  if (['id', 'key'].includes(type) && /^[a-zA-Z0-9_]+$/.test(raw) && !Object.hasOwn(Object.prototype, raw)) return raw
  if (type.split('|').includes(raw) && !['bool','color','id','key'].includes(type)) return raw
  fail(row, `${key} 허용되지 않는 값 '${raw}' (${type})`)
}
export function readTables(dir) {
  const tables = {}
  for (const [table, schema] of Object.entries(schemas)) {
    const file = table + '.csv'
    let source
    try { source = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(join(dir, file))) }
    catch { throw Error(`${file}:1 UTF-8 파일을 읽을 수 없습니다.`) }
    const [header, ...lines] = parseCSV(source, file)
    const columns = header?.fields ?? []
    for (const key of columns) {
      if (!Object.hasOwn(schema, key)) throw Error(`${file}:1 모르는 열 '${key}'`)
      if (columns.indexOf(key) !== columns.lastIndexOf(key)) throw Error(`${file}:1 중복 열 '${key}'`)
    }
    for (const key of Object.keys(schema)) if (!columns.includes(key)) throw Error(`${file}:1 누락된 열 '${key}'`)
    tables[table] = lines.map(({ fields, line }) => {
      const row = {}
      locations.set(row, `${file}:${line}`)
      if (fields.length !== columns.length) fail(row, '열 개수가 첫 줄과 다릅니다.')
      columns.forEach((key, i) => {
        const value = cell(schema[key], fields[i], row, key)
        if (value !== undefined) row[key] = value
      })
      return row
    })
  }
  return tables
}
