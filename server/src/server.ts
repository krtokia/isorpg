import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import WebSocket, { WebSocketServer } from 'ws'
import { TICK_MS } from '../../shared/src/content.js'
import { MAX_MESSAGE_BYTES, MAX_MESSAGES_PER_SECOND } from '../../shared/src/protocol.js'
import type { ServerMessage } from '../../shared/src/protocol.js'
import { serveClient } from './http.js'
import { parseMessage } from './messages.js'
import { ProgressStore } from './progress.js'
import { World } from './world.js'

interface Session {
  id: string
  name: string
  socket: WebSocket
}

export interface TickMetrics {
  delayMs: number
  workMs: number
}

interface ServerOptions {
  port: number
  dataDir: string
  development?: boolean
  onTick?: (metrics: TickMetrics) => void
  random?: () => number
}

export async function startServer(options: ServerOptions) {
  const store = new ProgressStore(options.dataDir)
  const world = new World(options.random)
  const http = createServer()
  const clientDir = resolve('client')
  const clientDist = resolve(clientDir, 'dist')
  const vite = options.development
    ? await (await import('vite')).createServer({
        root: clientDir,
        server: { middlewareMode: true, hmr: { server: http } },
      })
    : undefined
  http.on('request', (request, response) => {
    if (vite) vite.middlewares(request, response)
    else void serveClient(clientDist, request, response)
  })

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false })
  http.on('upgrade', (request, socket, head) => {
    if (request.url === '/ws') {
      sockets.handleUpgrade(request, socket, head, ws => sockets.emit('connection', ws))
    } else if (!vite) {
      socket.destroy()
    }
  })
  const sessions = new Map<string, Session>()
  const liveSockets = new Set<WebSocket>()

  function send(socket: WebSocket, message: ServerMessage) {
    if (socket.readyState !== WebSocket.OPEN) return
    if (socket.bufferedAmount > 256 * 1024) socket.terminate()
    else socket.send(JSON.stringify(message))
  }

  function save(session: Session) {
    const data = world.progress(session.id)
    if (!data) return
    store.write(session.name, data)
  }

  function saveSafely(session: Session) {
    try {
      save(session)
    } catch {
      console.error('진행 파일을 저장하지 못했습니다.')
    }
  }

  function disconnect(session: Session) {
    const key = session.name.toLowerCase()
    if (sessions.get(key) !== session) return
    saveSafely(session)
    world.removePlayer(session.id)
    sessions.delete(key)
  }

  sockets.on('connection', (socket: WebSocket) => {
    let session: Session | undefined
    const recent: number[] = []
    let joinTimeout = setTimeout(() => socket.close(1008, 'name required'), 15_000)
    liveSockets.add(socket)
    socket.on('pong', () => liveSockets.add(socket))
    socket.on('error', () => {
      if (socket.readyState === WebSocket.OPEN) socket.terminate()
    })
    socket.on('close', () => {
      clearTimeout(joinTimeout)
      liveSockets.delete(socket)
      if (session) disconnect(session)
    })
    socket.on('message', (data, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return
      const now = performance.now()
      while (recent.length && recent[0] <= now - 1000) recent.shift()
      if (recent.length >= MAX_MESSAGES_PER_SECOND) {
        socket.close(1008, 'rate limit')
        return
      }
      recent.push(now)
      if (binary) return
      const message = parseMessage(data.toString())
      if (!message) return
      if (!session && message.type === 'join') {
        if (!message.name) {
          send(socket, { type: 'error', text: '이름은 한글·영문·숫자 2~12자로 입력하세요.' })
          return
        }
        const key = message.name.toLowerCase()
        const old = sessions.get(key)
        let showStatNotice = false
        try {
          if (message.chooseJob && !message.job && !old && !store.exists(message.name)) {
            send(socket, { type: 'chooseJob' })
            clearTimeout(joinTimeout)
            joinTimeout = setTimeout(() => socket.close(1008, 'job required'), 180_000)
            return
          }
          if (old) save(old)
          const progress = store.read(message.name, message.job)
          if (progress.statNoticePending) {
            showStatNotice = true
            progress.statNoticePending = false
            store.write(message.name, progress)
          }
          if (old) {
            world.removePlayer(old.id)
            old.socket.close(4001, 'name replaced')
          }
          session = { socket, id: world.addPlayer(message.name, progress), name: message.name }
        } catch {
          send(socket, { type: 'error', text: '진행 파일을 열 수 없습니다.' })
          return
        }
        sessions.set(key, session)
        clearTimeout(joinTimeout)
        send(socket, { type: 'welcome', id: session.id })
        if (showStatNotice) send(socket, { type: 'notice', text: '능력치가 생겼습니다. 상태창에서 포인트를 배분하세요. 첫 재분배는 무료입니다.' })
        return
      }
      if (!session || sessions.get(session.name.toLowerCase()) !== session || message.type === 'join') return
      if (message.type === 'chat') {
        for (const other of sessions.values()) send(other.socket, { ...message, name: session.name })
      } else {
        const reply = world.input(session.id, message)
        if (reply) send(socket, reply)
      }
    })
  })

  try {
    await new Promise<void>((ready, reject) => {
      http.once('error', reject)
      http.listen(options.port, '0.0.0.0', () => {
        http.off('error', reject)
        ready()
      })
    })
  } catch (error) {
    sockets.close()
    await vite?.close()
    throw error
  }

  const epoch = performance.now()
  let due = epoch + TICK_MS
  let timer: NodeJS.Timeout
  function tick() {
    const started = performance.now()
    if (started < due) {
      timer = setTimeout(tick, Math.ceil(due - started))
      return
    }
    for (const session of sessions.values()) {
      if (session.socket.readyState !== WebSocket.OPEN) disconnect(session)
    }
    world.tick(started - epoch)
    for (const session of sessions.values()) {
      const state = world.state(session.id)
      if (state) send(session.socket, state)
    }
    world.clearEvents()
    const finished = performance.now()
    options.onTick?.({ delayMs: started - due, workMs: finished - started })
    due += TICK_MS
    if (due < finished) due = finished + TICK_MS
    timer = setTimeout(tick, Math.ceil(due - finished))
  }
  timer = setTimeout(tick, TICK_MS)
  const autosave = setInterval(() => {
    for (const session of sessions.values()) saveSafely(session)
  }, 5000)
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!liveSockets.delete(socket)) socket.terminate()
      else if (socket.readyState === WebSocket.OPEN) socket.ping()
    }
  }, 15_000)

  let shutdown: Promise<void> | undefined
  function close() {
    shutdown ??= (async () => {
      clearTimeout(timer)
      clearInterval(autosave)
      clearInterval(heartbeat)
      for (const session of sessions.values()) saveSafely(session)
      sessions.clear()
      for (const socket of sockets.clients) socket.terminate()
      const wsClosed = new Promise<void>(ready => sockets.close(() => ready()))
      const httpClosed = new Promise<void>((ready, reject) => http.close(error => error ? reject(error) : ready()))
      await Promise.all([wsClosed, httpClosed, vite?.close()])
    })()
    return shutdown
  }

  return { port: (http.address() as AddressInfo).port, close }
}
