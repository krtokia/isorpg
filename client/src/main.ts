import { RACE_NAMES } from '../../shared/src/combat.js'
import { SIZE_NAMES } from '../../shared/src/melee.js'
import { FIRST_STAT_LEVEL } from '../../shared/src/stats.js'
import { dungeonFloor, PATTERN_NAMES } from '../../shared/src/floors.js'
import { StatsUi } from './stats-ui.js'
import { SKILLS } from '../../shared/src/skills.js'
import type { SkillId } from '../../shared/src/skills.js'
import { EntryUi } from './entry-ui.js'
import Phaser from 'phaser'
import { formatXp, isBoss, LEVEL_CAP, monsterName, MONSTERS, QUICKBAR_KEYS } from '../../shared/src/content.js'
import { areaName, FIELD_MAP, fieldZone, isSideMap, sideSection, inWitchRoom, inChiefRoom, TOWN_NAME } from '../../shared/src/map.js'
import { ZONE_BY_ID } from '../../shared/src/zones.js'
import type { MapId } from '../../shared/src/map.js'
import type { ClientMessage, LobbyMessage, ServerMessage } from '../../shared/src/protocol.js'
import { AutoUi } from './auto-ui.js'
import { ItemsUi } from './items-ui.js'
import { Renderer } from './render/renderer.js'
import './style.css'
import { blockBrowserZoom } from './no-zoom.js'

blockBrowserZoom()

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

const entry = element('entry')
const gameInterface = element('interface')
const chatInput = element<HTMLInputElement>('chat-input')
const chatLines = element('chat-lines')
let socket: WebSocket | undefined
let ownId: string | undefined
let targetId: string | undefined
let pending: { slot: number; skill: SkillId } | undefined
const prompt = element('aim-prompt')
function cancelAim() {
  pending = undefined
  prompt.hidden = true
}
prompt.querySelector('button')!.onclick = cancelAim
const items = new ItemsUi(send, (slot, skill) => {
  cancelAim()
  const spec = SKILLS[skill]
  if (spec.target === 'self') send({ type: 'quickUse', slot })
  else if (spec.target === 'mob' && targetId) send({ type: 'quickUse', slot, id: targetId })
  else {
    pending = { slot, skill }
    prompt.querySelector('span')!.textContent = spec.name + (spec.target === 'ground' ? ' · 도착할 바닥 선택' : ' · 몬스터 선택')
    prompt.hidden = false
  }
})
const stats = new StatsUi(send)
const auto = new AutoUi(send)
let map: MapId = FIELD_MAP

const renderer = new Renderer(element<HTMLCanvasElement>('minimap'), (intent, tile) => {
  if (pending) {
    const { slot, skill } = pending
    if (SKILLS[skill].target === 'ground') send({ type: 'quickUse', slot, point: tile })
    else if (intent.type === 'attack') {
      targetId = intent.id
      send({ type: 'quickUse', slot, id: intent.id })
    } else return
    cancelAim()
    return
  }
  targetId = intent.type === 'attack' ? intent.id : undefined
  if (!targetId) element('target').hidden = true
  send(intent)
}, () => !pending)

new Phaser.Game({
  type: Phaser.CANVAS,
  parent: 'game',
  backgroundColor: '#344330',
  scene: renderer,
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  render: { antialias: true },
  input: { mouse: false, touch: false },
  audio: { noAudio: true },
  banner: false,
})

function send(message: ClientMessage) {
  if (message.type === 'autoToggle') { targetId = undefined; cancelAim() }
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

const chat = element('chat')
const chatToggle = element('chat-toggle')
const unread = element('unread')
const toast = element('system-toast')
let unreadCount = 0
let toastTimer: number

function showChat(open: boolean) {
  chat.hidden = !open
  chatToggle.setAttribute('aria-expanded', String(open))
  unread.hidden = true
  unreadCount = 0
  toast.hidden = true
  window.clearTimeout(toastTimer)
}
chatToggle.onclick = () => {
  showChat(chat.hidden)
  if (!chat.hidden) chatInput.focus()
}

const mapToggle = element('map-toggle')
const mapDetail = element('map-detail')
function showMap(open: boolean) {
  mapDetail.hidden = !open
  mapToggle.setAttribute('aria-expanded', String(open))
  mapToggle.setAttribute('aria-label', open ? '지도 접기' : '지도 펴기')
}
showMap(localStorage.getItem('isorpg.mapFolded') !== 'true')
mapToggle.onclick = () => {
  showMap(mapDetail.hidden)
  localStorage.setItem('isorpg.mapFolded', String(mapDetail.hidden))
}

function line(text: string, name?: string, notify = true) {
  const row = document.createElement('div')
  if (name) {
    const speaker = document.createElement('strong')
    speaker.textContent = name
    row.append(speaker)
  } else {
    row.className = 'system'
  }
  const body = document.createElement('span')
  body.textContent = text
  row.append(body)
  chatLines.append(row)
  if (notify && chat.hidden) {
    unread.textContent = String(Math.min(++unreadCount, 99))
    unread.hidden = false
    if (!name && !text.endsWith('개를 주웠습니다.')) {
      toast.textContent = text
      toast.hidden = false
      window.clearTimeout(toastTimer)
      toastTimer = window.setTimeout(() => { toast.hidden = true }, 3200)
    }
  }
  while (chatLines.childElementCount > 5) chatLines.firstElementChild?.remove()
}

function meter(id: string, value: number, max: number) {
  const progress = element<HTMLProgressElement>(id)
  progress.max = max
  progress.value = value
  progress.title = `${value} / ${max}`
}

function updateState(state: Extract<ServerMessage, { type: 'state' }>) {
  const player = state.players.find(candidate => candidate.id === ownId)
  if (!player) return
  const { self } = state
  if (map !== state.map || state.events.some(e => e.kind === 'respawn' && e.target === ownId)) {
    cancelAim()
    renderer.stopWalking()
  }
  if (!state.monsters.some(m => m.id === targetId)) targetId = undefined
  map = state.map
  renderer.receive(state)
  auto.update(self.auto, self.skills, self.lastMorph, player.job)
  const area = element('area-name')
  area.textContent = areaName(map, player, self.safe)
  const zoneId = map === FIELD_MAP && !self.safe ? fieldZone(player) : undefined
  const section = isSideMap(map) ? sideSection(map, player) : undefined
  const zone = zoneId ? ZONE_BY_ID[zoneId] : section
  const chiefRoom = map === 'hideout' && inChiefRoom(player)
  const witchRoom = map === 'manor' && inWitchRoom(player)
  const sectionName = chiefRoom ? '두목 방' : witchRoom ? '마녀의 방' : zone?.name
  const levels = zone && (chiefRoom || witchRoom ? String(zone.maxLevel) : `${zone.minLevel}~${zone.maxLevel}`)
  element('map-name').textContent = zone ? `${sectionName} (Lv.${levels})` : area.textContent
  area.closest('.place')?.toggleAttribute('data-wild', !self.safe)
  const floor = dungeonFloor(map)
  element('area-type').textContent = floor ? '사냥터 · 권장 Lv.' + floor.level
    : self.safe ? '안전지대'
    : zone ? `${section ? sectionName : '사냥터'} · 권장 Lv.${levels}` : '사냥터'
  element('coordinates').textContent = `${Math.round(player.x)} · ${Math.round(player.y)}`
  element('hud-name').textContent = player.name
  element('level').textContent = String(player.level)
  element('hud-hp').textContent = `HP ${player.hp}/${player.maxHp}`
  meter('hp-meter', player.hp, player.maxHp)
  element('hud-mp').textContent = `MP ${self.mp}/${self.maxMp}`
  meter('mp-meter', self.mp, self.maxMp)
  meter('xp-meter', player.level === LEVEL_CAP ? self.nextXp : self.xp, self.nextXp)
  element('xp-meter').title = player.level === LEVEL_CAP ? '최고 레벨' : formatXp(self.xp) + ' / ' + formatXp(self.nextXp)
  items.update(self, player)
  stats.update(self, player)

  const target = state.monsters.find(monster => monster.id === (self.auto.action ? self.auto.target : targetId))
  element('target').hidden = !target
  if (target) {
    element('target').classList.toggle('boss-target', isBoss(target.kind))
    element('target-name').textContent = monsterName(target.kind, map)
    const status = target.warning ? PATTERN_NAMES[target.warning.pattern] + ' 예고'
      : target.healing ? '자가치유 중'
      : target.enraged ? '광폭화' : target.kind === 'manor_witch' ? '그림자가 있는 마녀가 본체' : isBoss(target.kind) ? '우두머리' : ''
    const spec = MONSTERS[target.kind]
    const mobZoneId = map === FIELD_MAP ? ('zone' in spec ? spec.zone : fieldZone(target)) : undefined
    const levelRange = isSideMap(map) && isBoss(target.kind) ? `권장 Lv.${sideSection(map, target).maxLevel}` : mobZoneId ? `권장 Lv.${ZONE_BY_ID[mobZoneId].minLevel}~${ZONE_BY_ID[mobZoneId].maxLevel}` : ''
    element('target-kind').textContent = [SIZE_NAMES[target.size], RACE_NAMES[target.race], levelRange, status].filter(Boolean).join(' · ')
    meter('target-hp', target.hp, target.maxHp)
  }

  for (const text of state.announcements) line(text)
  for (const event of state.events) {
    if (event.kind === 'enhance' && (event.announce || event.target === ownId)) line(event.text)
    if (event.target !== ownId) continue
    if (event.kind === 'level') line(`레벨 ${player.level}에 도달했습니다.` + (player.level >= FIRST_STAT_LEVEL ? ' 상태창에서 능력치를 배분하세요.' : ''))
    if (event.kind === 'respawn') line(`${TOWN_NAME}에서 부활했습니다.`)
    if (event.kind === 'return') line(self.safe ? `${TOWN_NAME}로 귀환했습니다.` : `${areaName(map, player)}에 도착했습니다.`)
    if (event.kind === 'notice') line(event.text)
  }
}

const storageKey = 'isorpg.session'
let currentToken = localStorage.getItem(storageKey)
const lobby = new EntryUi(connect)

function leaveWorld() {
  if (ownId) renderer.identify()
  ownId = targetId = undefined
  cancelAim()
  stats.dialog.close()
  items.reset()
  auto.reset()
  chatInput.value = ''
  element('target').hidden = true
  gameInterface.hidden = true
  entry.hidden = false
}

function connect(first: LobbyMessage) {
  if (socket?.readyState === WebSocket.OPEN) { send(first); return }
  const connection = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`)
  socket = connection
  connection.onopen = () => send(first)
  connection.onmessage = event => {
    const message = JSON.parse(event.data) as ServerMessage
    switch (message.type) {
      case 'roster':
        if (message.token) {
          currentToken = message.token
          localStorage.setItem(storageKey, currentToken)
        }
        leaveWorld()
        lobby.roster(message)
        break
      case 'signedOut':
        if (localStorage.getItem(storageKey) === currentToken) localStorage.removeItem(storageKey)
        currentToken = null
        leaveWorld()
        lobby.auth(false, message.text)
        break
      case 'welcome':
        lobby.ready()
        ownId = message.id
        renderer.identify(ownId)
        chatLines.replaceChildren()
        showChat(!matchMedia('(max-width: 720px), (pointer: coarse)').matches)
        line('변방 채널에 입장했습니다.', undefined, false)
        entry.hidden = true
        gameInterface.hidden = false
        if (message.openStats) stats.open()
        break
      case 'state':
        updateState(message)
        break
      case 'chat':
        line(message.text, message.name)
        break
      case 'notice':
        items.feedback(message.text)
        line(message.text)
        break
      case 'chooseMorph':
        items.chooseMorph()
        break
      case 'chooseDestination':
        items.chooseDestination()
        break
      case 'chooseEnhancement':
        items.chooseEnhancement(message.scroll)
        break
      case 'error':
        lobby.error(message.text)
        if (ownId) { stats.dialog.close(); line(message.text) }
        break
    }
  }
  connection.onclose = event => {
    if (connection !== socket) return
    socket = undefined
    leaveWorld()
    lobby.auth(false, event.code === 4001 ? '다른 곳에서 접속했습니다.' : '연결이 끊겼습니다. 다시 로그인하세요.')
  }
}

if (currentToken) {
  element('auth-form').hidden = true
  element('entry-heading').textContent = '자동 로그인 중'
  lobby.request({ type: 'resume', token: currentToken })
}

element<HTMLFormElement>('chat-form').addEventListener('submit', event => {
  event.preventDefault()
  const text = chatInput.value.trim()
  if (text) send({ type: 'chat', text })
  chatInput.value = ''
  chatInput.blur()
})
document.addEventListener('keydown', event => {
  if (!ownId || event.isComposing || event.repeat || auto.dialog.open || stats.dialog.open || event.target instanceof HTMLInputElement) return
  if (element<HTMLDialogElement>('skill-dialog').open) return
  if (/^(Escape|Enter|[aikq0-9])$/i.test(event.key)) renderer.stopWalking()
  if (event.key === 'Escape') {
    event.preventDefault()
    cancelAim()
    items.closePanels()
    return
  }
  if (element<HTMLDialogElement>('selection').open) return
  if (event.key.toLowerCase() === 'a' && !event.ctrlKey && !event.metaKey && !event.altKey) auto.toggleHunt()
  if (event.key.toLowerCase() === 'k') items.openSkills()
  if (event.key.toLowerCase() === 'i') items.togglePack()
  if (event.key.toLowerCase() === 'q') send({ type: 'use', item: 'emberTonic' })
  if (/^[0-9]$/.test(event.key)) items.quickUse(QUICKBAR_KEYS.indexOf(event.key))
  if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault()
    showChat(true)
    chatInput.focus()
  }
})
