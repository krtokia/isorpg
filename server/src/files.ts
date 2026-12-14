import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export class AccountError extends Error {}

export const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export function writeJson(file: string, value: unknown) {
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(value) + '\n', { mode: 0o600 })
  renameSync(temp, file)
}

export function archive(file: string, dir: string) {
  mkdirSync(dir, { recursive: true })
  const base = basename(file, '.json')
  let target = join(dir, base + '.json')
  for (let n = 2; existsSync(target); n++) target = join(dir, base + '-' + n + '.json')
  renameSync(file, target)
}
