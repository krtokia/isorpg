import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { accountId, limitPassword } from '../../shared/src/protocol.js'
import { AccountError, digest, writeJson } from './files.js'

const derive: (password: string, salt: string, length: number) => Promise<Buffer> = promisify(scrypt)
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000
interface Account { id: string; salt: string; hash: string }
interface Grant { owner: string; salt: string; expires: number }

function requiredId(input: string) {
  const id = accountId(input)
  if (!id) throw new AccountError('아이디는 한글·영문·숫자 2~16자로 입력하세요.')
  return id
}

async function hashPassword(password: string) {
  if (!password.length) throw new AccountError('비밀번호를 입력하세요.')
  const salt = randomBytes(16).toString('hex')
  const hash = await derive(limitPassword(password), salt, 64)
  return { salt, hash: hash.toString('hex') }
}

export class Accounts {
  private dir: string
  private sessions: string
  constructor(folder: string, private now = Date.now) {
    this.dir = join(folder, 'accounts')
    this.sessions = join(folder, 'sessions')
    for (const dir of [this.dir, this.sessions]) mkdirSync(dir, { recursive: true, mode: 0o700 })
  }

  private file(id: string) { return join(this.dir, digest(id) + '.json') }
  private account(id: string): Account { return JSON.parse(readFileSync(this.file(id), 'utf8')) }
  private seen(id: string) { return join(this.dir, digest(id) + '.seen') }

  async register(input: string, password: string) {
    const id = requiredId(input)
    const duplicate = () => { if (existsSync(this.file(id))) throw new AccountError('이미 사용 중인 아이디입니다.') }
    duplicate()
    const credentials = await hashPassword(password)
    duplicate() // Another registration may have completed while scrypt was running.
    writeJson(this.file(id), { id, ...credentials })
    return this.issue(id, credentials.salt)
  }

  async login(input: string, password: string) {
    const id = accountId(input)
    const invalid = new AccountError('아이디 또는 비밀번호가 틀렸습니다.')
    if (!id || !password || !existsSync(this.file(id))) throw invalid
    const { salt, hash } = this.account(id)
    const actual = await derive(limitPassword(password), salt, 64)
    if (!timingSafeEqual(actual, Buffer.from(hash, 'hex')) || this.account(id).salt !== salt) throw invalid
    return this.issue(id, salt)
  }

  async passwd(input: string, password: string) {
    const id = requiredId(input)
    if (!existsSync(this.file(id))) throw new AccountError('없는 아이디입니다.')
    writeJson(this.file(id), { id, ...await hashPassword(password) })
  }

  private issue(owner: string, salt: string) {
    const token = randomBytes(32).toString('hex')
    const now = this.now()
    writeJson(this.sessionFile(token), { owner, salt, expires: now + SESSION_MS })
    writeJson(this.seen(owner), now)
    return { owner, token }
  }

  private sessionFile(token: string) { return join(this.sessions, digest(token) + '.json') }

  use(token: string, recordVisit = false): string | undefined {
    if (!/^[a-f0-9]{64}$/.test(token)) return
    const file = this.sessionFile(token)
    if (!existsSync(file)) return
    const grant: Grant = JSON.parse(readFileSync(file, 'utf8'))
    const now = this.now()
    if (grant.expires <= now || this.account(grant.owner).salt !== grant.salt) {
      rmSync(file)
      return
    }
    grant.expires = now + SESSION_MS
    writeJson(file, grant)
    if (recordVisit) writeJson(this.seen(grant.owner), now)
    return grant.owner
  }

  revoke(token: string) { rmSync(this.sessionFile(token), { force: true }) }

  prune() {
    for (const name of readdirSync(this.sessions).filter(n => n.endsWith('.json'))) {
      const file = join(this.sessions, name)
      const grant: Grant = JSON.parse(readFileSync(file, 'utf8'))
      if (grant.expires <= this.now()) rmSync(file)
    }
  }

  list() {
    return readdirSync(this.dir).filter(name => name.endsWith('.json')).map(name => {
      const { id }: Account = JSON.parse(readFileSync(join(this.dir, name), 'utf8'))
      const file = this.seen(id)
      return { id, lastVisit: existsSync(file) ? Number(readFileSync(file, 'utf8')) : null }
    }).sort((a, b) => a.id.localeCompare(b.id, 'ko'))
  }
}

export class LoginLimit {
  private attempts = new Map<string, { pending: number; failures: number[]; tail: Promise<void> }>()
  constructor(private now = Date.now) {}

  async run<T>(ip: string, verify: () => Promise<T>) {
    const entry = this.attempts.get(ip) ?? { pending: 0, failures: [], tail: Promise.resolve() }
    this.attempts.set(ip, entry)
    entry.pending++
    const attempt = entry.tail.then(async () => {
      entry.failures = entry.failures.filter(at => at > this.now() - 60_000)
      if (entry.failures.length >= 10) throw new AccountError('로그인 시도가 많습니다. 1분 후 다시 시도하세요.')
      try {
        return await verify()
      } catch (error) {
        if (error instanceof AccountError) entry.failures.push(this.now())
        throw error
      }
    })
    entry.tail = attempt.then(() => {}, () => {})
    try {
      return await attempt
    } finally {
      entry.pending--
      if (!entry.pending && !entry.failures.length) this.attempts.delete(ip)
    }
  }

  prune() {
    for (const [ip, entry] of this.attempts) {
      if (!entry.pending && !entry.failures.some(at => at > this.now() - 60_000)) this.attempts.delete(ip)
    }
  }
}
