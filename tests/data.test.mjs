import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { snapshotJson } from '../scripts/data-snapshot.ts'
import { SHOP_IDS } from '../shared/src/content.ts'
import { readTables } from '../scripts/data/read.mjs'
import { validate } from '../scripts/data/validate.mjs'
import { parseCSV } from '../scripts/data/csv.mjs'

let root, dir
beforeEach(() => {
  mkdirSync('.scratch', { recursive: true })
  root = mkdtempSync('.scratch/data-test-')
  dir = join(root, 'design/data')
  cpSync('design/data', dir, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('752a6de의 전체 수치·추첨 순서·상점·레벨표를 유지한다', () => {
  const before = readFileSync('tests/fixtures/edition13-data.json', 'utf8')
  expect(snapshotJson()).toBe(before)
  expect(SHOP_IDS).toEqual(JSON.parse(before).shop)
})

function edit(file, before, after) {
  const path = join(dir,file + '.csv')
  const source = readFileSync(path,'utf8')
  expect(source).toContain(before)
  writeFileSync(path,source.replace(before,after))
}
const check = () => validate(readTables(dir))
it.each([
  ['shop','waystone1,8','dewInk,8',/shop.csv:3.*중복/],
  ['shop','waystone1,8','missing,8',/shop.csv:2.*참조/],
  ['drops','mossling,emberTonic','missing,emberTonic',/drops.csv:2.*참조/],
  ['drops','leatherHelm|','not_gear|',/drops.csv:4.*참조/],
  ['drops','emberTonic,0.25','emberTonic,1.1',/drops.csv:2.*범위/],
  ['spawns','field,mossling','field,missing',/spawns.csv:2.*참조/],
  ['spawns','field,mossling','missing,mossling',/spawns.csv:2.*참조/],
  ['floors','waystone1,poolCrown','waystone1,missing',/floors.csv:2.*참조/],
  ['bosses','poolDiadem|','missing|',/bosses.csv:2.*참조/],
  ['jobs','bronzeSplinter,pineVest','woodStaff,not_armor',/jobs.csv:2.*참조/],
  ['monsters',',25,4,0,',',-5,4,0,',/monsters.csv:2.*범위/],
  ['shop','waystone1,8','waystone1,무한',/shop.csv:2.*숫자/],
  ['shop','waystone1,8','waystone1,',/shop.csv:2.*필수/],
  ['shop','item,buy','item',/shop.csv:1.*누락/],
  ['shop','item,buy','item,buy,memo',/shop.csv:1.*모르는 열/],
  ['items','waystone1,1층 이동석','newStone,1층 이동석',/items.csv:2.*ID/],
  ['skills','strike,1.9','strike,',/skills.csv:2.*필수/],
])('%s 오류는 물리 줄 번호로 보고한다 (%s)', (file, before, after, message) => {
  edit(file,before,after)
  expect(check).toThrow(message)
})

it('BOM·CRLF·쉼표·따옴표·셀 안의 줄바꿈을 읽고 다음 행의 줄을 센다', () => {
  edit('items','id,name','\uFEFFid,name')
  edit('items','1층 이동석','"첫 층,\r\n""이동석"""')
  const tables = readTables(dir)
  expect(tables.items[0].name).toBe('첫 층,\r\n"이동석"')
  validate(tables)
  edit('items','waystone2,2층 이동석','waystone1,2층 이동석')
  expect(check).toThrow(/items.csv:4.*중복/)
  expect(() => parseCSV('id,name\r\n1,"미완성','표.csv')).toThrow(/표.csv:2.*따옴표/)
})

it('dev·build·test가 수정한 CSV를 먼저 검사하고 새 TS를 생성한다', () => {
  cpSync('scripts/data',join(root,'scripts/data'),{ recursive: true })
  cpSync('shared/src',join(root,'shared/src'),{ recursive: true, filter: path => !path.endsWith('/generated') })
  const { scripts } = JSON.parse(readFileSync('package.json','utf8'))
  const generated = 'shared/src/generated/tables.ts'
  // Exercise the real game API after each hook without starting a watcher or nested test suite.
  writeFileSync(join(root,'verify.mjs'), `
    import assert from 'node:assert/strict'
    import { ITEMS, monsterStats } from './shared/src/content.ts'
    import { SKILLS } from './shared/src/skills.ts'
    assert.equal(ITEMS.waystone1.buy, 19)
    assert.equal(ITEMS.fineTonic.heal, 65)
    assert.equal(monsterStats('skeletonSoldier', 'field').hp, 31)
    assert.equal(SKILLS.splitCoal.effect.power, 2.1)
  `)
  for (const name of ['dev','build','test']) scripts[name] = 'node --import tsx verify.mjs'
  writeFileSync(join(root,'package.json'),JSON.stringify({ private: true, type: 'module', scripts }))
  const options = { cwd: root, encoding: 'utf8' }
  edit('shop','waystone1,8','waystone1,19')
  edit('items','finePotion,3,,60','finePotion,3,,65')
  edit('monsters',',field,25,4,0,',',field,31,4,0,')
  edit('skills','strike,1.9','strike,2.1')
  for (const name of ['dev','build','test']) {
    rmSync(join(root,generated),{ force: true })
    execFileSync('npm',['run',name],options)
  }
  edit('shop','waystone1,19','waystone1,-10')
  const failed = spawnSync('npm',['run','build'],options)
  expect(failed.status).not.toBe(0)
  expect(failed.stderr).toMatch(/shop.csv:2.*범위/)
}, 30000)
