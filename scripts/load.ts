import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import WebSocket from 'ws'
import { startServer } from '../server/src/server.js'
import type { TickMetrics } from '../server/src/server.js'
import type { ClientMessage, ServerMessage } from '../shared/src/protocol.js'

const botCount = 20
const duration = 60_000

function percentile(values: number[], quantile: number) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * quantile) - 1]
}

async function measureServer() {
  const samples: TickMetrics[] = []
  let cpu = process.cpuUsage()
  let started = performance.now()
  const server = await startServer({
    port: 0,
    dataDir: process.argv[3],
    onTick: metrics => samples.push(metrics),
  })
  process.on('message', command => {
    if (command === 'begin') {
      samples.length = 0
      started = performance.now()
      cpu = process.cpuUsage()
    }
    if (command === 'end') {
      const seconds = (performance.now() - started) / 1000
      const elapsed = process.cpuUsage(cpu)
      process.send?.({
        seconds, ticks: samples.length, cpuPercent: (elapsed.user + elapsed.system) / seconds / 10_000,
        delayP95: percentile(samples.map(x => x.delayMs), .95),
        delayMax: Math.max(...samples.map(x => x.delayMs)),
        workP95: percentile(samples.map(x => x.workMs), .95),
      })
    }
  })
  process.on('disconnect', () => void server.close())
  process.send?.(server.port)
}

async function runBots() {
  mkdirSync('.scratch', { recursive: true })
  const data = mkdtempSync(resolve('.scratch/load-'))
  const worker = fork(import.meta.filename, ['--server', data], { execArgv: ['--import', 'tsx'] })
  const sockets: WebSocket[] = []
  const timers: NodeJS.Timeout[] = []
  let states = 0
  try {
    const port = await Promise.race([
      once(worker, 'message').then(([message]) => Number(message)),
      once(worker, 'exit').then(() => { throw new Error('서버 시작 실패') }),
    ])
    await Promise.all(Array.from({ length: botCount }, (_, index) => new Promise<void>((joined, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
      sockets.push(socket)
      let state: Extract<ServerMessage, { type: 'state' }> | undefined
      let id = ''
      let turns = 0
      const send = (message: ClientMessage) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
      }
      socket.once('open', () => send({ type: 'join', name: `부하${index + 1}` }))
      socket.on('error', reject)
      socket.on('message', data => {
        const message: ServerMessage = JSON.parse(data.toString())
        if (message.type === 'welcome') {
          id = message.id
          joined()
        } else if (message.type === 'state') {
          states++
          state = message
        }
      })
      const act = () => {
        const player = state?.players.find(candidate => candidate.id === id)
        if (!player || !state) return
        turns++
        if (player.hp < player.maxHp * .45) send({ type: 'use', item: 'emberTonic' })
        if (turns % 6 === 0) {
          send({ type: 'move', x: 37 + (index + turns) % 9, y: 32 + index % 2 })
        } else if (state.drops.length && turns % 3 === 0) {
          send({ type: 'pickup', id: state.drops[(turns + index) % state.drops.length].id })
        } else {
          const monster = state.monsters[(Math.floor(turns / 6) + index) % state.monsters.length]
          if (monster) send({ type: 'attack', id: monster.id })
        }
      }
      timers.push(setTimeout(() => {
        act()
        timers.push(setInterval(act, 1000 + index * 13))
      }, index * 23))
    })))
    worker.send('begin')
    await new Promise<void>(ready => setTimeout(ready, duration))
    worker.send('end')
    const [metrics] = await once(worker, 'message')
    const connected = sockets.filter(socket => socket.readyState === WebSocket.OPEN).length
    if (connected !== botCount) throw new Error(`부하 중 연결 종료: ${connected}/${botCount}`)
    console.log(JSON.stringify({ bots: connected, snapshots: states, ...metrics }, null, 2))
  } finally {
    for (const timer of timers) clearTimeout(timer)
    for (const socket of sockets) socket.terminate()
    const exited = once(worker, 'exit')
    if (worker.connected) {
      worker.disconnect()
      await exited
    }
    rmSync(data, { force: true, recursive: true })
  }
}

await (process.argv[2] === '--server' ? measureServer() : runBots())
