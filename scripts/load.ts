import { dungeonFloor, FLOORS } from '../shared/src/floors.js'
import { equipDestination, isTwoHanded } from '../shared/src/gear.js'
import type { GearId } from '../shared/src/gear.js'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import WebSocket from 'ws'
import { KEEPER_BUFFS } from '../shared/src/skills.js'
import { pointBudget, deriveStats } from '../shared/src/stats.js'
import { floorEntrance, floorPoint, isWalkable, MAPS } from '../shared/src/map.js'
import type { MapId, Point } from '../shared/src/map.js'
import type { Progress } from '../server/src/progress.js'
import { freshProgress, ProgressStore } from '../server/src/progress.js'
import { startServer } from '../server/src/server.js'
import type { TickMetrics } from '../server/src/server.js'
import type { ClientMessage, ServerMessage } from '../shared/src/protocol.js'

const botCount = 20
const duration = 60_000
const fieldSpawns: Point[] = [{ x: 39, y: 32 }, { x: 46, y: 32 }]

function scenario(index: number) {
  if (index === 16 || index === 17) return { map: 'manor' as const, tile: index === 16 ? { x: 16, y: 19 } : { x: 14, y: 8 },
    auto: index % 2 === 0, name: `부하${index + 1}` }
  if (index >= 18) return { map: 'hideout' as const, tile: index === 18 ? { x: 17, y: 21 } : { x: 14, y: 8 },
    auto: index % 2 === 0, name: `부하${index + 1}` }
  const floor = index < 2 ? undefined : FLOORS[(index - 2) % FLOORS.length]
  const map: MapId = floor?.map ?? 'field'
  const tile = floor ? (index % 2 === 0 ? floorPoint(floor, 8, 7) : floorEntrance(floor)) : fieldSpawns[index]
  return { map, tile, auto: index % 2 === 0, name: `부하${index + 1}` }
}

function mapForm(index: number) {
  const { map } = scenario(index)
  return map === 'vault' ? 'archer' : map === 'hollow' ? 'skeleton' : 'slime'
}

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
  const store = new ProgressStore(data)
  const fixtures = new Map<string, Progress>()
  for (let index = 0; index < botCount; index++) {
    const { name, map, tile } = scenario(index)
    const level = Math.max(30, dungeonFloor(map)?.level ?? 30)
    const job = index % 4 < 2 ? 'keeper' : 'weaver'
    const attack = job === 'keeper' ? 'rattle' : 'spindle'
    const data = freshProgress(job)
    const primary = Math.floor(pointBudget(level) / 2)
    data.allocated[job === 'keeper' ? 'strength' : 'magic'] = primary
    data.allocated[job === 'keeper' ? 'vitality' : 'mana'] = pointBudget(level) - primary
    const blades = ['mithrilKnife', 'gladius', 'morningStar', 'silverAxe', 'damascus'] as const
    const weapon = job === 'keeper' ? blades[index % blades.length] : 'mageStaff'
    const kit: GearId[] = ['basaltMantle', weapon, 'chainHelm', 'chainGloves', 'chainGreaves', 'chainBoots',
      'vitalBelt', 'manaNecklace', 'redEarring', 'guardEarring', 'agilityRing', 'strengthRing']
    if (!isTwoHanded(weapon)) kit.push(job === 'keeper' ? 'ironShield' : 'buckler')
    for (const item of kit) {
      const id = data.nextGearId++
      data.gear.push({ id, item, level: item === 'basaltMantle' ? 35 : item === weapon ? 1 : 0 })
      data.equipped[equipDestination(data.equipped, item)] = id
    }
    const { maxHp, maxMp } = deriveStats({ ...data, level })
    const form = index % 3 === 0 ? mapForm(index) : null
    fixtures.set(name, { ...data, map, tile, level, skills: job === 'keeper' ? [attack, ...KEEPER_BUFFS] : [attack, 'haste'],
      lastMorph: form, hp: maxHp, mp: maxMp,
      autoSettings: { ...data.autoSettings, priority: [attack], pickup: 'gold',
        ...(job === 'keeper' && { keeperBuffs: [...KEEPER_BUFFS] }), maintainMorph: !!form, experience: index % 4 === 0 },
      inventory: { royalTonic: 99, pinewind: 2, experiencePotion: 1, ...(job === 'keeper' ? { flintPulse: 2 } : { manaStone: 2 }), morphScroll: 1 },
    })
  }
  const worker = fork(import.meta.filename, ['--server', data], { execArgv: ['--import', 'tsx'] })
  const sockets: WebSocket[] = []
  const timers: NodeJS.Timeout[] = []
  let measuring = false
  let states = 0
  const morphed = new Set<string>()
  const experienceBuffed = new Set<number>()
  let blocks = 0, criticals = 0, poisonTicks = 0, magicBolts = 0
  let autoStates = 0
  const casts = { rattle: 0, spindle: 0 }
  const observedMaps = new Map<number, MapId>()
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
      const { tile, auto, name } = scenario(index)
      const send = (message: ClientMessage) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
      }
      socket.once('open', () => send({ type: 'register', id: name, password: '1' }))
      socket.on('error', reject)
      socket.on('message', data => {
        const message: ServerMessage = JSON.parse(data.toString())
        if (message.type === 'error' || message.type === 'signedOut') { reject(new Error(message.text)); return }
        if (message.type === 'roster') {
          const fixture = fixtures.get(name)!
          if (message.characters.length === 0) send({ type: 'createCharacter', name, job: fixture.job, allocation: { strength: 3, vitality: 3, agility: 2, magic: 2, mana: 2 } })
          else {
            store.write({ name, owner: name.toLowerCase(), slot: 0 }, fixture)
            send({ type: 'enter', name })
          }
        }
        if (message.type === 'welcome') {
          id = message.id
          if (!auto && index % 3 === 0) send({ type: 'morph', form: mapForm(index) })
          if (auto) send({ type: 'autoToggle' })
          joined()
        } else if (message.type === 'state') {
          state = message
          if (!measuring) return
          states++
          if (message.self.buffs.experience) experienceBuffed.add(index)
          for (const player of message.players) if (player.morph) morphed.add(player.id)
          for (const e of message.events) {
            if (e.kind === 'hit' && e.target === id && e.blocked) blocks++
            if (e.kind === 'hit' && e.attacker === id && e.critical) criticals++
            if (e.kind === 'hit' && e.target === id && e.poison) poisonTicks++
            if (e.kind === 'skill' && e.target === id && e.skill === 'darkBolt') magicBolts++
            if (e.kind === 'skill' && e.caster === id && (e.skill === 'rattle' || e.skill === 'spindle')) casts[e.skill]++
          }
          if (message.self.auto.action) autoStates++
          observedMaps.set(index, message.map)
        }
      })
      const act = () => {
        const player = state?.players.find(candidate => candidate.id === id)
        if (auto || !player || !state) return
        turns++
        if (player.hp < player.maxHp * .75) send({ type: 'use', item: 'royalTonic' })
        if (turns % 6 === 0) {
          const target = { x: tile.x + (index + turns) % 5 - 2, y: tile.y + turns % 3 - 1 }
          if (isWalkable(target, state.map) && !MAPS[state.map].exits.some(exit => exit.at.x === target.x && exit.at.y === target.y)) {
            send({ type: 'move', ...target })
          }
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
    measuring = true
    worker.send('begin')
    await new Promise<void>(ready => setTimeout(ready, duration))
    measuring = false
    worker.send('end')
    const [metrics] = await once(worker, 'message')
    const connected = sockets.filter(socket => socket.readyState === WebSocket.OPEN).length
    if (connected !== botCount) throw new Error(`부하 중 연결 종료: ${connected}/${botCount}`)
    const maps: Partial<Record<MapId, number>> = {}
    for (const map of observedMaps.values()) maps[map] = (maps[map] ?? 0) + 1
    if (Object.keys(maps).length !== Object.keys(MAPS).length || !autoStates) throw new Error('던전 또는 자동사냥 봇의 상태를 수신하지 못했습니다.')
    if (!casts.spindle || !casts.rattle) throw new Error('직업별 스킬 시전 누락')
    if (morphed.size !== 7) throw new Error('변신 봇 수 불일치')
    if (experienceBuffed.size !== 5) throw new Error('경험치 물약 자동 유지 봇 수 불일치')
    console.log(JSON.stringify({ experienceBuffed: experienceBuffed.size, morphed: morphed.size, bots: connected, blocks, criticals, poisonTicks, magicBolts, casts, maps, snapshots: states, autoSnapshots: autoStates, ...metrics }, null, 2))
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
