import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { Accounts } from './accounts.js'
import { AccountError } from './files.js'
import { ProgressStore } from './progress.js'

async function readPassword() {
  const terminal = !!process.stdin.isTTY
  const silent = new Writable({ write(_chunk, _encoding, done) { done() } })
  const lines = createInterface({ input: process.stdin, output: silent, terminal })
  lines.on('SIGINT', () => lines.close())
  try {
    if (terminal) process.stderr.write('새 비밀번호: ')
    for await (const line of lines) return line
    throw new AccountError('비밀번호 입력이 취소되었습니다.')
  } finally {
    lines.close()
    if (terminal) process.stderr.write('\n')
  }
}

try {
  const dir = process.env.DATA_DIR ?? './data'
  const [command, id] = process.argv.slice(2)
  const accounts = new Accounts(dir)
  if (command === 'list') {
    const store = new ProgressStore(dir)
    store.loadCharacters()
    console.log('아이디\t캐릭터 수\t마지막 접속')
    for (const { id, lastVisit } of accounts.list()) {
      console.log([id, store.characters(id).length, lastVisit ? new Date(lastVisit).toISOString() : '—'].join('\t'))
    }
  } else if (command === 'passwd' && id) {
    await accounts.passwd(id, await readPassword())
    console.log('비밀번호를 변경했습니다.')
  } else throw new AccountError('사용법: npm run account -- list 또는 passwd <아이디>')
} catch (error) {
  console.error(error instanceof AccountError ? error.message : '계정 파일을 처리하지 못했습니다.')
  process.exitCode = 1
}
