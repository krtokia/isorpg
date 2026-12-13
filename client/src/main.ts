import { StatsUi } from './stats-ui.js'
import { isJob, JOBS, SKILLS } from '../../shared/src/skills.js'
import type { SkillId } from '../../shared/src/skills.js'
import { drawActor } from './render/actors.js'
import Phaser from 'phaser'
import { isBoss, MONSTERS, QUICKBAR_KEYS } from '../../shared/src/content.js'
import { BOSS_NAME, FIELD_MAP, MAPS, TOWN_NAME, WILD_NAME } from '../../shared/src/map.js'
import type { MapId } from '../../shared/src/map.js'
import { cleanName } from '../../shared/src/protocol.js'
import type { ClientMessage, ServerMessage } from '../../shared/src/protocol.js'
import { AutoUi } from './auto-ui.js'
import { ItemsUi } from './items-ui.js'
import { Renderer } from './render/renderer.js'
import './style.css'

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

const entry = element('entry')
const gameInterface = element('interface')
const nameInput = element<HTMLInputElement>('name-input')
const joinButton = element<HTMLButtonElement>('join-button')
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
})

new Phaser.Game({
  type: Phaser.CANVAS,
  parent: 'game',
  backgroundColor: '#344330',
  scene: renderer,
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  render: { antialias: true },
  input: { mouse: { preventDefaultWheel: false } },
  audio: { noAudio: true },
  banner: false,
})

function send(message: ClientMessage) {
  if (message.type === 'autoToggle') { targetId = undefined; cancelAim() }
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

function line(text: string, name?: string) {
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
  if (map !== state.map || state.events.some(e => e.kind === 'respawn' && e.target === ownId)) cancelAim()
  if (!state.monsters.some(m => m.id === targetId)) targetId = undefined
  map = state.map
  renderer.receive(state)
  auto.update(self.auto, self.skills, self.lastMorph)
  const area = element('area-name')
  const areaName = map !== FIELD_MAP ? MAPS[map].name
    : self.safe ? TOWN_NAME : player.x >= 50 && player.y < 31 ? BOSS_NAME : WILD_NAME
  area.textContent = areaName
  element('map-name').textContent = areaName
  area.closest('.place')?.toggleAttribute('data-wild', !self.safe)
  element('area-type').textContent = self.safe ? '안전지대' : '사냥터'
  element('coordinates').textContent = `${Math.round(player.x)} · ${Math.round(player.y)}`
  element('online-count').textContent = `${state.online}명 접속`
  element('hud-name').textContent = player.name + ' · ' + JOBS[player.job].name
  element('level').textContent = String(player.level)
  element('hud-hp').textContent = `${player.hp} / ${player.maxHp}`
  meter('hp-meter', player.hp, player.maxHp)
  element('hud-mp').textContent = `MP ${self.mp}/${self.maxMp}`
  meter('mp-meter', self.mp, self.maxMp)
  meter('xp-meter', self.xp, self.nextXp)
  items.update(self, player)
  stats.update(self, player)

  const target = state.monsters.find(monster => monster.id === (self.auto.action ? self.auto.target : targetId))
  element('target').hidden = !target
  if (target) {
    element('target-name').textContent = MONSTERS[target.kind].name
    element('target-kind').textContent = isBoss(target.kind) ? '우두머리' : '몬스터'
    meter('target-hp', target.hp, target.maxHp)
  }

  for (const text of state.announcements) line(text)
  for (const event of state.events) {
    if (event.kind === 'enhance' && (event.announce || event.target === ownId)) line(event.text)
    if (event.target !== ownId) continue
    if (event.kind === 'level') line(`레벨 ${player.level}에 도달했습니다. 상태창에서 능력치를 배분하세요.`)
    if (event.kind === 'respawn') line(`${TOWN_NAME}에서 부활했습니다.`)
    if (event.kind === 'return') line(`${TOWN_NAME}으로 귀환했습니다.`)
    if (event.kind === 'notice') line(event.text)
  }
}

const jobChoice = element('job-choice')
const joinForm = element<HTMLFormElement>('join-form')
for (const button of jobChoice.querySelectorAll<HTMLButtonElement>('[data-job]')) {
  const job = button.dataset.job
  if (!isJob(job)) continue
  const portrait = drawActor('self', 0, { job, weapon: job === 'weaver' ? 'staff' : 'blade', armored: job === 'keeper', glow: 0 })
  button.querySelector('canvas')!.getContext('2d')!.drawImage(portrait, 10, 19, 64, 64, 0, 0, 64, 64)
  button.onclick = () => send({ type: 'join', name: nameInput.value, job })
}
element('back-name').onclick = () => socket?.close(1000)

joinForm.addEventListener('submit', event => {
  event.preventDefault()
  const name = cleanName(nameInput.value)
  const error = element('entry-error')
  if (!name) {
    error.textContent = '이름은 한글·영문·숫자 2~12자로 입력하세요.'
    return
  }
  if (socket?.readyState === WebSocket.CONNECTING || socket?.readyState === WebSocket.OPEN) return
  joinButton.disabled = true
  error.textContent = '접속하는 중입니다.'
  const connection = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`)
  socket = connection
  connection.addEventListener('open', () => send({ type: 'join', name, chooseJob: true }))
  connection.addEventListener('message', event => {
    const message = JSON.parse(event.data) as ServerMessage
    switch (message.type) {
      case 'chooseJob':
        element('entry-caption').textContent = name + ' 님이 걸어갈 길을 고르세요.'
        joinForm.hidden = true
        jobChoice.hidden = false
        error.textContent = ''
        jobChoice.querySelector('button')?.focus()
        break
      case 'welcome':
        cancelAim()
        ownId = message.id
        targetId = undefined
        stats.dialog.close()
        items.reset()
        auto.reset()
        renderer.identify(ownId)
        chatLines.replaceChildren()
        line('변방 채널에 입장했습니다.')
        entry.hidden = true
        gameInterface.hidden = false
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
      case 'chooseEnhancement':
        items.chooseEnhancement(message.scroll)
        break
      case 'error':
        error.textContent = message.text
        connection.close(1000, 'join failed')
        break
    }
  })
  connection.addEventListener('close', event => {
    socket = undefined
    ownId = undefined
    stats.dialog.close()
    renderer.identify()
    items.reset()
    auto.reset()
    element('target').hidden = true
    gameInterface.hidden = true
    entry.hidden = false
    joinButton.disabled = false
    element('entry-caption').textContent = '변방 마을에서 여정을 시작하세요.'
    jobChoice.hidden = true
    joinForm.hidden = false
    cancelAim()
    if (event.code === 4001) error.textContent = '같은 이름의 여행자가 새로 접속했습니다.'
    else if (event.code !== 1000) error.textContent = '연결이 끊겼습니다. 다시 접속하세요.'
  })
})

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
    chatInput.focus()
  }
})
