import { startServer } from './server.js'

const port = Number(process.env.PORT ?? 8790)
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('PORT는 1~65535 사이의 정수여야 합니다.')

const server = await startServer({
  port,
  dataDir: process.env.DATA_DIR ?? './data',
  development: process.argv.includes('--dev'),
})

console.log(`잔불의 변방 · http://0.0.0.0:${server.port}`)
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.close().catch(error => {
    console.error(error)
    process.exitCode = 1
  }))
}
