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

it('17판 기준 전체 수치·추첨 순서·상점·레벨표를 유지한다', () => {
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
  ['manor_spawns','imp,9,32,west','imp,10,32,west',/manor_spawns.csv:3.*중복/],
  ['manor_layout','shelf,4,16,9,16','shelf,4,16,40,16',/manor_layout.csv:.*범위/],
  ['blessing','2,0.3','2,0.4',/blessing.csv:.*합계/],
  ['drops','manaStone,0.12,,3,5','manaStone,0.12,,6,5',/drops.csv:.*수량/],
  ['hideout_spawns','bandit_blade,7,32,','bandit_blade,7,32,chain',/hideout_spawns.csv:2.*단독/],
  ['hideout_spawns','bandit_slinger,16,34,','bandit_slinger,7,32,',/hideout_spawns.csv:4.*중복/],
  ['hideout_sections','camp,안쪽 숙영지,15,15,20','camp,안쪽 숙영지,15,21,20',/hideout_sections.csv:3.*범위/],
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
  ['monsters',',320,47,8,',',-5,47,8,',/monsters.csv:2.*범위/],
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

const doc = 'design/현황.md'
function prepareProject(command) {
  cpSync('scripts/data',join(root,'scripts/data'),{ recursive: true })
  cpSync('shared/src',join(root,'shared/src'),{ recursive: true, filter: path => !path.endsWith('/generated') })
  const { scripts } = JSON.parse(readFileSync('package.json','utf8'))
  for (const name of ['dev', 'build', 'test']) scripts[name] = command
  writeFileSync(join(root, 'package.json'), JSON.stringify({ private: true, type: 'module', scripts }))
  const options = { cwd: root, encoding: 'utf8' }
  const git = (...args) => execFileSync('git', ['-c', 'user.name=시험', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], options)
  git('init', '--quiet')
  return { options, git }
}

it('dev·build·test가 수정한 CSV를 먼저 검사하고 새 TS를 생성한다', () => {
  const { options, git } = prepareProject('node --import tsx verify.mjs')
  const generated = 'shared/src/generated/tables.ts'
  // Exercise the real game API after each hook without starting a watcher or nested test suite.
  writeFileSync(join(root,'verify.mjs'), `
    import assert from 'node:assert/strict'
    import { ITEMS, monsterStats } from './shared/src/content.ts'
    import { SKILLS } from './shared/src/skills.ts'
    assert.equal(ITEMS.waystone1.buy, 19)
    assert.equal(ITEMS.fineTonic.heal, 65)
    assert.equal(monsterStats('skeletonSoldier', 'field').hp, 331)
    assert.equal(SKILLS.splitCoal.effect.power, 2.1)
  `)
  edit('shop','waystone1,8','waystone1,19')
  edit('items','finePotion,3,,60','finePotion,3,,65')
  edit('monsters',',field,320,47,8,',',field,331,47,8,')
  edit('skills','strike,1.9','strike,2.1')
  for (const name of ['dev','build','test']) {
    if (name === 'test') {
      git('add', doc)
      git('commit', '-qm', '현황')
    }
    rmSync(join(root,generated),{ force: true })
    execFileSync('npm',['run',name],options)
  }
  edit('shop','waystone1,19','waystone1,-10')
  const failed = spawnSync('npm',['run','build'],options)
  expect(failed.status).not.toBe(0)
  expect(failed.stderr).toMatch(/shop.csv:2.*범위/)
}, 30000)

it('현황을 결정적으로 생성하고 빌드 후에도 작업 사본 및 커밋 불일치를 검출한다', () => {
  const { options, git } = prepareProject('node --version')
  const statusPath = join(root, doc)
  edit('shop','waystone1,8','waystone1,19')
  edit('items','finePotion,3,,60','finePotion,3,,65')
  edit('bosses','물웅덩이 여왕','"늪의|여왕"')
  git('add', 'design/data')
  git('commit', '-qm', 'CSV')
  execFileSync('npm', ['run', 'build'], options)
  const expectStale = () => {
    const run = spawnSync('npm', ['test'], options)
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain('현황.md 를 다시 생성해 커밋하라')
  }
  const first = readFileSync(statusPath, 'utf8')
  expect(first).toContain('| 1층 이동석 (waystone1) | 19 |')
  expect(first).toContain('| 고급 물약 (fineTonic) | HP 65 회복 |')
  expect(first).toContain('늪의\\|여왕 (poolCrown)')
  expect(first).toMatch(/미스릴 단검 .*1~4층 드랍/)
  expect(first).toMatch(/은도끼 .*지상, 5~10층, 마녀의 저택 드랍/)
  rmSync(statusPath)
  execFileSync('npm', ['run', 'status'], options)
  expect(readFileSync(statusPath, 'utf8')).toBe(first)
  expectStale()
  git('add', doc)
  git('commit', '-qm', '현황')
  execFileSync('npm', ['test'], options)
  writeFileSync(statusPath, '수동 수정')
  expectStale()
  expect(readFileSync(statusPath, 'utf8')).toBe('수동 수정')
  edit('shop','waystone1,19','waystone1,20')
  execFileSync('npm', ['run', 'data'], options)
  expect(readFileSync(statusPath, 'utf8')).toContain('| 1층 이동석 (waystone1) | 20 |')
  expectStale()
}, 30000)
