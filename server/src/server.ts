import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import WebSocket, { WebSocketServer } from 'ws'
import { TICK_MS } from '../../shared/src/content.js'
import { MAX_MESSAGE_BYTES, MAX_MESSAGES_PER_SECOND } from '../../shared/src/protocol.js'
import type { ServerMessage } from '../../shared/src/protocol.js'
import { Accounts, LoginLimit } from './accounts.js'
import { AccountError } from './files.js'
import { serveClient } from './http.js'
import { parseMessage } from './messages.js'
import type { OwnedCharacter } from './progress.js'
import { ProgressStore } from './progress.js'
import { World } from './world.js'

interface Session extends OwnedCharacter {
  id: string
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
  lootRandom?: () => number
  random?: () => number
}

export async function startServer(options: ServerOptions) {
  const store = new ProgressStore(options.dataDir)
  store.loadCharacters(true)
  const accounts = new Accounts(options.dataDir)
  accounts.prune()
  const loginLimit = new LoginLimit()
  const world = new World(options.random, options.lootRandom)
  const http = createServer()
  const clientDir = resolve('client')
  const clientDist = resolve(clientDir, 'dist')
  const vite = options.development
    ? await (await import('vite')).createServer({
        root: clientDir,
        server: { middlewareMode: true, hmr: { server: http },
          fs: { allow: [clientDir, resolve('shared/src'), resolve('node_modules')] } },
      })
    : undefined
  http.on('request', (request, response) => {
    if (vite) vite.middlewares(request, response)
    else void serveClient(clientDist, request, response)
  })

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false })
  http.on('upgrade', (request, socket, head) => {
    if (request.url === '/ws') {
      sockets.handleUpgrade(request, socket, head, ws => sockets.emit('connection', ws, request.socket.remoteAddress ?? 'unknown'))
    } else if (!vite) {
      socket.destroy()
    }
  })
  const sessions = new Map<string, Session>()
  const clients = new Map<WebSocket, { owner: string; token: string; player?: Session }>()
  const liveSockets = new Set<WebSocket>()

  function send(socket: WebSocket, message: ServerMessage) {
    if (socket.readyState !== WebSocket.OPEN) return
    if (socket.bufferedAmount > 256 * 1024) socket.terminate()
    else socket.send(JSON.stringify(message))
  }

  function save(session: Session) {
    const data = world.progress(session.id)
    if (!data) return
    store.write(session, data)
  }

  function saveSafely(session: Session) {
    try {
      save(session)
    } catch {
      console.error('진행 파일을 저장하지 못했습니다.')
    }
  }

  function removePlayer(session: Session) {
    const key = session.name.toLowerCase()
    if (sessions.get(key) !== session) return
    world.removePlayer(session.id)
    sessions.delete(key)
    const client = clients.get(session.socket)
    if (client) client.player = undefined
  }

  function disconnect(socket: WebSocket) {
    const player = clients.get(socket)?.player
    if (player) {
      saveSafely(player)
      removePlayer(player)
    }
    clients.delete(socket)
  }

  function signedOut(socket: WebSocket, text?: string) {
    disconnect(socket)
    send(socket, { type: 'signedOut', text })
  }

  function roster(socket: WebSocket, account: string, token?: string) {
    send(socket, { type: 'roster', account, characters: store.roster(account), token })
  }

  function enter(socket: WebSocket, character: OwnedCharacter): Session {
    const { name, owner } = character
    const key = name.toLowerCase()
    const old = sessions.get(key)
    if (old) save(old)
    const progress = store.read(name, owner)
    const showNotice = progress.statNoticePending
    if (showNotice) {
      progress.statNoticePending = false
      store.write(character, progress)
    }
    if (old) {
      removePlayer(old)
      old.socket.close(4001, '다른 곳에서 접속했습니다.')
    }
    const next = { ...character, socket, id: world.addPlayer(name, progress) }
    sessions.set(key, next)
    send(socket, { type: 'welcome', id: next.id, openStats: showNotice })
    if (progress.creationPending) send(socket, { type: 'notice', text: '상태창에서 생성 보너스를 배분하세요. 각 능력치는 기본값 포함 18까지 올릴 수 있습니다.' })
    return next
  }

  sockets.on('connection', (socket: WebSocket, ip: string) => {
    const recent: number[] = []
    let checking = false
    liveSockets.add(socket)
    socket.on('pong', () => liveSockets.add(socket))
    socket.on('error', () => {
      if (socket.readyState === WebSocket.OPEN) socket.terminate()
    })
    socket.on('close', () => {
      liveSockets.delete(socket)
      disconnect(socket)
    })
    socket.on('message', async (data, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return
      const now = performance.now()
      while (recent.length && recent[0] <= now - 1000) recent.shift()
      if (recent.length >= MAX_MESSAGES_PER_SECOND) {
        socket.close(1008, 'rate limit')
        return
      }
      recent.push(now)
      if (binary || checking) return
      const message = parseMessage(data.toString())
      if (!message) return
      try {
        const client = clients.get(socket)
        if (message.type === 'login' || message.type === 'register') {
          if (client) throw new AccountError('이미 로그인했습니다.')
          checking = true
          try {
            const grant = message.type === 'register'
              ? await accounts.register(message.id, message.password)
              : await loginLimit.run(ip, () => accounts.login(message.id, message.password))
            if (socket.readyState !== WebSocket.OPEN) { accounts.revoke(grant.token); return }
            clients.set(socket, grant)
            roster(socket, grant.owner, grant.token)
          } finally { checking = false }
          return
        }
        if (message.type === 'resume') {
          if (client) throw new AccountError('이미 로그인했습니다.')
          const owner = accounts.use(message.token, true)
          if (!owner) { signedOut(socket, '로그인이 만료되었습니다. 다시 로그인하세요.'); return }
          clients.set(socket, { owner, token: message.token })
          roster(socket, owner)
          return
        }
        if (!client) { signedOut(socket, '먼저 로그인하세요.'); return }
        const { owner, token, player } = client
        switch (message.type) {
          case 'logout':
            accounts.revoke(token)
            for (const [peer, grant] of clients) if (grant.token === token) signedOut(peer)
            return
          case 'leave':
          case 'createCharacter':
          case 'deleteCharacter':
          case 'enter': {
            if (accounts.use(token) !== owner) { signedOut(socket, '다시 로그인하세요.'); return }
            if (message.type === 'leave') {
              if (player) { save(player); removePlayer(player) }
            } else {
              if (player) throw new AccountError('먼저 캐릭터 선택으로 돌아가세요.')
              if (message.type === 'createCharacter') store.create(owner, message.name, message.job, message.allocation, message.slot)
              if (message.type === 'deleteCharacter') {
                const { name } = store.owned(owner, message.name)
                if (sessions.has(name.toLowerCase())) throw new AccountError('접속 중인 캐릭터입니다.')
                store.remove(owner, name, message.confirmation)
              }
              if (message.type === 'enter') {
                client.player = enter(socket, store.owned(owner, message.name))
                return
              }
            }
            roster(socket, owner)
            return
          }
          default:
            if (!player) return
            if (message.type === 'chat') {
              for (const other of sessions.values()) send(other.socket, { ...message, name: player.name })
            } else {
              const reply = world.input(player.id, message)
              if (reply) send(socket, reply)
            }
        }
      } catch (error) {
        send(socket, { type: 'error', text: error instanceof AccountError ? error.message : '저장 파일을 처리하지 못했습니다.' })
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
      if (session.socket.readyState !== WebSocket.OPEN) disconnect(session.socket)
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

  const renew = setInterval(() => {
    loginLimit.prune()
    for (const [socket, client] of clients) {
      if (!client.player) continue
      try {
        if (!accounts.use(client.token)) signedOut(socket, '다시 로그인하세요.')
      } catch {
        signedOut(socket, '세션 파일을 확인하지 못했습니다. 다시 로그인하세요.')
      }
    }
  }, 60_000)
  const prune = setInterval(() => {
    try { accounts.prune() } catch { console.error('만료 세션 파일을 정리하지 못했습니다.') }
  }, 24 * 60 * 60 * 1000)

  let shutdown: Promise<void> | undefined
  function close() {
    shutdown ??= (async () => {
      clearTimeout(timer)
      clearInterval(autosave)
      clearInterval(heartbeat)
      clearInterval(renew)
      clearInterval(prune)
      for (const session of sessions.values()) saveSafely(session)
      sessions.clear()
      clients.clear()
      for (const socket of sockets.clients) socket.terminate()
      const wsClosed = new Promise<void>(ready => sockets.close(() => ready()))
      const httpClosed = new Promise<void>((ready, reject) => http.close(error => error ? reject(error) : ready()))
      await Promise.all([wsClosed, httpClosed, vite?.close()])
    })()
    return shutdown
  }

  return { port: (http.address() as AddressInfo).port, close }
}
