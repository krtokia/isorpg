import Phaser from 'phaser'
import { ITEMS, MONSTERS } from '../../shared/src/content.js'
import type { ItemId } from '../../shared/src/content.js'
import { BOSS_NAME, TOWN_NAME, WILD_NAME } from '../../shared/src/map.js'
import { cleanName } from '../../shared/src/protocol.js'
import type { ClientMessage, SelfView, ServerMessage } from '../../shared/src/protocol.js'
import { drawIcon } from './render/actors.js'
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
const inventory = element('inventory')
const inventoryToggle = element<HTMLButtonElement>('inventory-toggle')
const quickPotion = element<HTMLButtonElement>('quick-potion')
const itemList = element('item-list')
let socket: WebSocket | undefined
let ownId: string | undefined
let targetId: string | undefined
let previousPack = ''
let previousSelf: SelfView | undefined

const renderer = new Renderer(element<HTMLCanvasElement>('minimap'), intent => {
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

const potionMessage = { type: 'use', item: 'emberTonic' } as const
drawIcon(element<HTMLCanvasElement>('quick-icon'), ITEMS.emberTonic.icon)
quickPotion.addEventListener('click', () => send(potionMessage))

function setInventory(open: boolean) {
  inventory.hidden = !open
  inventoryToggle.setAttribute('aria-expanded', String(open))
}

function updatePack(self: SelfView) {
  const key = JSON.stringify([self.gold, self.inventory, self.weapon, self.attack])
  if (key === previousPack) return
  previousPack = key
  element('weapon-name').textContent = self.weapon ? ITEMS[self.weapon].name : '맨손'
  element('weapon-power').textContent = `공격력 ${self.attack}`
  element('pack-gold').textContent = String(self.gold)
  itemList.replaceChildren()
  for (const item of Object.keys(ITEMS) as ItemId[]) {
    const count = self.inventory[item]
    if (!count) continue
    const info = ITEMS[item]
    const row = document.createElement('li')
    row.className = 'item'
    const picture = document.createElement('canvas')
    picture.width = 32
    picture.height = 32
    picture.setAttribute('aria-hidden', 'true')
    drawIcon(picture, info.icon)
    const text = document.createElement('div')
    const label = document.createElement('strong')
    label.textContent = `${info.name} × ${count}`
    const detail = document.createElement('small')
    detail.textContent = info.description
    text.append(label, detail)
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = item === 'emberTonic' ? '사용' : self.weapon === item ? '해제' : '장착'
    button.setAttribute('aria-label', `${info.name} ${button.textContent}`)
    button.addEventListener('click', () => send({ type: item === 'emberTonic' ? 'use' : 'equip', item }))
    row.append(picture, text, button)
    itemList.append(row)
  }
  element('empty-pack').hidden = itemList.childElementCount > 0
}

function updateState(state: Extract<ServerMessage, { type: 'state' }>) {
  const player = state.players.find(candidate => candidate.id === ownId)
  if (!player) return
  const { self } = state
  renderer.receive(state)
  const area = element('area-name')
  area.textContent = self.safe ? TOWN_NAME : player.x >= 50 && player.y < 31 ? BOSS_NAME : WILD_NAME
  area.closest('.place')?.toggleAttribute('data-wild', !self.safe)
  element('area-type').textContent = self.safe ? '안전지대' : '사냥터'
  element('coordinates').textContent = `${Math.round(player.x)} · ${Math.round(player.y)}`
  element('online-count').textContent = `${state.players.length}명 접속`
  element('hud-name').textContent = player.name
  element('level').textContent = String(player.level)
  element('hud-hp').textContent = `${player.hp} / ${player.maxHp}`
  meter('hp-meter', player.hp, player.maxHp)
  meter('xp-meter', self.xp, self.nextXp)
  const count = self.inventory.emberTonic ?? 0
  element('potion-count').textContent = String(count)
  quickPotion.disabled = count === 0 || player.hp === player.maxHp
  updatePack(self)

  const target = state.monsters.find(monster => monster.id === targetId)
  element('target').hidden = !target
  if (target) {
    element('target-name').textContent = MONSTERS[target.kind].name
    element('target-kind').textContent = target.kind === 'cinderKnight' ? '우두머리' : '몬스터'
    meter('target-hp', target.hp, target.maxHp)
  }

  for (const event of state.events) {
    if (event.target !== ownId) continue
    if (event.kind === 'level') line(`레벨 ${player.level}에 도달했습니다.`)
    if (event.kind === 'respawn') line(`${TOWN_NAME}에서 부활했습니다.`)
  }
  if (previousSelf) {
    if (self.gold > previousSelf.gold) line(`금화 ${self.gold - previousSelf.gold}개를 주웠습니다.`)
    for (const item of Object.keys(self.inventory) as ItemId[]) {
      const amount = (self.inventory[item] ?? 0) - (previousSelf.inventory[item] ?? 0)
      if (amount > 0) line(`${ITEMS[item].name} ${amount}개를 주웠습니다.`)
    }
  }
  previousSelf = self
}

element<HTMLFormElement>('join-form').addEventListener('submit', event => {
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
  connection.addEventListener('open', () => send({ type: 'join', name }))
  connection.addEventListener('message', event => {
    const message = JSON.parse(event.data) as ServerMessage
    switch (message.type) {
      case 'welcome':
        ownId = message.id
        targetId = undefined
        previousSelf = undefined
        previousPack = ''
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
      case 'error':
        error.textContent = message.text
        connection.close(1000, 'join failed')
        break
    }
  })
  connection.addEventListener('close', event => {
    socket = undefined
    ownId = undefined
    renderer.identify()
    setInventory(false)
    element('target').hidden = true
    gameInterface.hidden = true
    entry.hidden = false
    joinButton.disabled = false
    if (event.code === 4001) error.textContent = '같은 이름의 여행자가 새로 접속했습니다.'
    else if (event.code !== 1000) error.textContent = '연결이 끊겼습니다. 다시 접속하세요.'
  })
})

inventoryToggle.addEventListener('click', () => setInventory(inventory.hidden))
element('inventory-close').addEventListener('click', () => setInventory(false))
element<HTMLFormElement>('chat-form').addEventListener('submit', event => {
  event.preventDefault()
  const text = chatInput.value.trim()
  if (text) send({ type: 'chat', text })
  chatInput.value = ''
  chatInput.blur()
})
document.addEventListener('keydown', event => {
  if (!ownId || event.isComposing || event.repeat || event.target instanceof HTMLInputElement) return
  if (event.key.toLowerCase() === 'i') setInventory(inventory.hidden)
  if (event.key.toLowerCase() === 'q') send(potionMessage)
  if (event.key === 'Escape') setInventory(false)
  if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault()
    chatInput.focus()
  }
})
