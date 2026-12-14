import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generate } from './generate.mjs'
import { readTables } from './read.mjs'
import { validate } from './validate.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
try {
  const tables = readTables(join(root,'design/data'))
  validate(tables)
  if (!process.argv.includes('--check')) {
    const file = join(root,'shared/src/generated/tables.ts')
    const source = generate(tables)
    let previous
    try { previous = readFileSync(file,'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }
    if (source !== previous) {
      mkdirSync(dirname(file), { recursive: true })
      const tmp = file + '.' + process.pid + '.tmp'
      writeFileSync(tmp,source)
      renameSync(tmp,file)
    }
  }
  console.log(`게임 데이터 ${Object.keys(tables).length}개 표 검사 완료`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
