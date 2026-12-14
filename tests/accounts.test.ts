import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Accounts, LoginLimit, SESSION_MS } from '../server/src/accounts.js'
import { AccountError, digest } from '../server/src/files.js'
import { ProgressStore } from '../server/src/progress.js'
import { accountId } from '../shared/src/protocol.js'
import { parseMessage } from '../server/src/messages.js'

let dir: string
beforeEach(() => {
  mkdirSync('.scratch', { recursive: true })
  dir = mkdtempSync(resolve('.scratch/accounts-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const allocation = { strength: 3, vitality: 3, agility: 2, mana: 2, magic: 2 }

it('정규화한 아이디 하나만 등록하고 짧은 비밀번호도 개별 salt로 검증한다', async () => {
  const accounts = new Accounts(dir)
  const decomposed = '한Ab1'.normalize('NFD')
  expect(accountId(decomposed)).toBe('한ab1')
  for (const invalid of [' ', 'a', 'a!b', 'x'.repeat(17), ' abc', 'K!']) expect(accountId(invalid)).toBeNull()
  const registrations = await Promise.allSettled([accounts.register(decomposed, '1'), accounts.register('한ab1', '1')])
  expect(registrations.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected'])
  await accounts.register('다른계정', '1')
  const saved = (id: string) => JSON.parse(readFileSync(join(dir, 'accounts', digest(id) + '.json'), 'utf8'))
  const first = saved('한ab1'), second = saved('다른계정')
  expect(Object.keys(first).sort()).toEqual(['hash', 'id', 'salt'])
  expect(first.hash).toMatch(/^[a-f0-9]{128}$/)
  expect(first.hash === second.hash || first.salt === second.salt).toBe(false)
  await expect(accounts.login('한AB1', '1234')).rejects.toThrow('틀렸습니다')
  const session = await accounts.login('한AB1', '1')
  await accounts.passwd(decomposed, '1234')
  expect(accounts.use(session.token)).toBeUndefined()
  await expect(accounts.login('한AB1', '1')).rejects.toThrow('틀렸습니다')
  expect((await accounts.login(decomposed, '1234')).owner).toBe('한ab1')
  await expect(accounts.passwd(decomposed, '')).rejects.toThrow('입력하세요')
  await accounts.passwd(decomposed, ' '.repeat(128) + '끝')
  expect((await accounts.login(decomposed, ' '.repeat(128))).owner).toBe('한ab1')
})

it('세션은 재기동을 견디고 쓸 때마다 30일 연장되며 만료·폐기 이후에는 거절된다', async () => {
  let now = 1_000_000
  const accounts = new Accounts(dir, () => now)
  const { token } = await accounts.register('세션손님', 'a')
  const other = await accounts.login('세션손님', 'a')
  expect(token !== other.token).toBe(true)
  expect(readdirSync(join(dir, 'sessions')).some(file => file.includes(token))).toBe(false)
  now += SESSION_MS - 1
  const restarted = new Accounts(dir, () => now)
  expect(restarted.use(token, true)).toBe('세션손님')
  expect(restarted.list()).toEqual([{ id: '세션손님', lastVisit: now }])
  now += 2
  expect(restarted.use(other.token)).toBeUndefined()
  expect(restarted.use(token)).toBe('세션손님')
  now += SESSION_MS
  expect(restarted.use(token)).toBeUndefined()
  const fresh = await restarted.login('세션손님', 'a')
  restarted.revoke(fresh.token)
  expect(accounts.use(fresh.token)).toBeUndefined()
})

it('IP별 최근 1분간 실패 10회를 세고 동시 요청·연결 교체에도 제한을 적용한다', async () => {
  let now = 0
  const limiter = new LoginLimit(() => now)
  let checked = 0
  const fail = async () => { checked++; throw new AccountError('틀림') }
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => limiter.run('local', fail)))
  expect(results.filter(r => r.status === 'rejected')).toHaveLength(12)
  expect(checked).toBe(10)
  await expect(limiter.run('local', async () => true)).rejects.toThrow('1분')
  expect(await limiter.run('another', async () => true)).toBe(true)
  now += 60_000
  expect(await limiter.run('local', async () => true)).toBe(true)
})

it('네 칸과 전체 이름 중복을 검사하고 정확한 이름을 확인한 저장만 보관한다', () => {
  const store = new ProgressStore(dir)
  store.create('여행자', 'Cedar', 'keeper', allocation, 3)
  expect(() => store.create('여행자', '동일칸', 'keeper', allocation, 3)).toThrow('빈 캐릭터 칸')
  for (const name of ['마법사', '귤나무', '사과나무']) store.create('여행자', name, 'keeper', allocation)
  expect(() => store.create('여행자', '다섯째', 'weaver', allocation)).toThrow('가득')
  expect(() => store.create('손님', 'cedar', 'keeper', allocation)).toThrow('이름')
  expect(() => store.owned('손님', 'Cedar')).toThrow('이 계정')
  expect(() => store.remove('손님', 'Cedar', 'Cedar')).toThrow('이 계정')
  expect(() => store.remove('여행자', 'cedar', 'cedar')).toThrow('그대로')
  const reopened = new ProgressStore(dir)
  reopened.loadCharacters(true)
  expect(reopened.roster('여행자').map(c => c.name)).toEqual(['마법사', '귤나무', '사과나무', 'Cedar'])
  store.remove('여행자', 'cedar', 'Cedar')
  const archived = JSON.parse(readFileSync(join(dir, 'deleted', digest('cedar') + '.json'), 'utf8'))
  expect(archived).toMatchObject({ name: 'Cedar', owner: '여행자' })
  store.create('손님', 'Cedar', 'weaver', allocation)
  store.remove('손님', 'Cedar', 'Cedar')
  expect(readdirSync(join(dir, 'deleted'))).toHaveLength(2)
  expect(parseMessage('{"type":"join","name":"Cedar"}')).toBeUndefined()
})


it('계정 관리 명령이 캐릭터 수·마지막 접속을 표시하고 비밀번호를 재설정한다', async () => {
  const accounts = new Accounts(dir)
  const { token } = await accounts.register('관리시험', 'a')
  new ProgressStore(dir).create('관리시험', '관리기사', 'keeper', allocation)
  const command = (args: string[], input?: string) => spawnSync('npm', ['run', '--silent', 'account', '--', ...args], {
    input, encoding: 'utf8', env: { ...process.env, DATA_DIR: dir, npm_config_cache: resolve('.npm-cache') },
  })
  const list = command(['list'])
  expect(list.status).toBe(0)
  expect(list.stdout).toMatch(/관리시험\t1\t\d{4}-/)
  expect(command(['passwd', '관리시험'], '1234\n').status).toBe(0)
  expect(accounts.use(token)).toBeUndefined()
  expect((await accounts.login('관리시험', '1234')).owner).toBe('관리시험')
})

it("새 캐릭터는 직업별 가장 낮은 무기·방어구를 입고 시작한다", () => {
  const store = new ProgressStore(dir)
  store.create("주인", "새기사", "keeper", allocation)
  store.create("주인", "새법사", "weaver", allocation)
  const worn = (name: string) => {
    const p = store.read(name, "주인")
    return [p.equipped.weapon, p.equipped.armor].map(id => p.gear.find(g => g.id === id)?.item)
  }
  expect(worn("새기사")).toEqual(["bronzeSplinter", "pineVest"])
  expect(worn("새법사")).toEqual(["woodStaff", "robe"])
  expect(store.read("새기사", "주인").nextGearId).toBe(3)
})
