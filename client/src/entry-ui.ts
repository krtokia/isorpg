import { accountId, CHARACTER_LIMIT, cleanName, limitPassword } from '../../shared/src/protocol.js'
import type { LobbyMessage, ServerMessage } from '../../shared/src/protocol.js'
import { isJob, JOBS } from '../../shared/src/skills.js'
import type { Job } from '../../shared/src/skills.js'
import { attackLabel, BASE_STATS, canRaiseStat, CREATION_POINTS, deriveStats, levelGrowth, noAllocation, spentPoints,
  starterEquipment, STAT_KEYS, STAT_NAMES } from '../../shared/src/stats.js'
import { drawActor } from './render/actors.js'

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => byId<HTMLInputElement>(id)
function portrait(job: Job) {
  const art = drawActor('self', 0, { job, weapon: job === 'weaver' ? 'staff' : 'blade', armored: job === 'keeper', glow: 0 })
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  canvas.setAttribute('aria-hidden', 'true')
  canvas.getContext('2d')!.drawImage(art, 10, 19, 64, 64, 0, 0, 64, 64)
  return canvas
}

export class EntryUi {
  private registering = false
  private selected = ''
  private creating = ''
  private job: Job = 'keeper'
  private allocation = noAllocation()
  private rows = STAT_KEYS.map(stat => {
    const row = document.createElement('li')
    const label = document.createElement('b')
    label.textContent = STAT_NAMES[stat]
    const value = document.createElement('output')
    const controls = ([-1, 1] as const).map(change => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = change > 0 ? '+' : '−'
      button.setAttribute('aria-label', STAT_NAMES[stat] + (change > 0 ? ' 올리기' : ' 내리기'))
      button.onclick = () => {
        this.allocation[stat] += change
        this.preview()
      }
      return button
    })
    row.append(label, controls[0], value, controls[1])
    byId('creation-stats').append(row)
    return { stat, value, controls }
  })
  private slot = 0
  private lastTap = { name: '', at: 0 }
  private busy = false
  private dialog = byId<HTMLDialogElement>('delete-dialog')

  constructor(private transmit: (message: LobbyMessage) => void) {
    byId('auth-switch').onclick = () => { if (!this.busy) this.auth(!this.registering) }
    byId('auth-form').onsubmit = event => {
      event.preventDefault()
      const id = input('account-id').value
      const password = input('password').value
      if (!accountId(id)) return this.error('아이디는 한글·영문·숫자 2~16자로 입력하세요.')
      if (!password.length) return this.error('비밀번호를 입력하세요.')
      if (this.registering && password !== input('password-confirm').value) return this.error('비밀번호 확인이 일치하지 않습니다.')
      this.request({ type: this.registering ? 'register' : 'login', id, password: limitPassword(password) })
    }
    for (const button of byId('job-choice').querySelectorAll<HTMLButtonElement>('[data-job]')) {
      const job = button.dataset.job
      if (!isJob(job)) continue
      button.querySelector('canvas')!.replaceWith(portrait(job))
      button.onclick = () => {
        const name = cleanName(input('name-input').value)
        if (!name) return this.error('이름은 한글·영문·숫자 2~12자로 입력하세요.')
        this.creating = name
        this.job = job
        this.allocation = noAllocation()
        this.show('creation', '능력치 배분')
        byId('creation-name').textContent = name + ' · ' + JOBS[job].name
        this.preview()
      }
    }
    byId('creation-back').onclick = () => this.show('job-choice', '새 캐릭터')
    byId('creation-reset').onclick = () => { this.allocation = noAllocation(); this.preview() }
    byId('creation-submit').onclick = () => this.request({ type: 'createCharacter', name: this.creating,
      job: this.job, allocation: this.allocation, slot: this.slot })
    byId('back-name').onclick = () => this.request({ type: 'leave' })
    byId('start-character').onclick = () => this.start()
    byId('leave-game').onclick = () => this.request({ type: 'leave' })
    for (const id of ['logout', 'logout-game']) byId(id).onclick = () => this.request({ type: 'logout' })
    byId('delete-character').onclick = () => {
      byId('delete-label').textContent = '「' + this.selected + '」 이름을 그대로 입력하세요.'
      input('delete-name').value = ''
      byId('delete-error').textContent = ''
      this.dialog.showModal()
    }
    byId('delete-cancel').onclick = () => this.dialog.close()
    byId('delete-form').onsubmit = event => {
      event.preventDefault()
      this.request({ type: 'deleteCharacter', name: this.selected, confirmation: input('delete-name').value })
    }
  }

  private preview() {
    const left = CREATION_POINTS - spentPoints(this.allocation)
    byId('creation-remaining').textContent = '남은 점수 ' + left + ' / ' + CREATION_POINTS
    byId<HTMLButtonElement>('creation-submit').disabled = left !== 0
    byId<HTMLButtonElement>('creation-reset').disabled = left === CREATION_POINTS
    for (const { stat, value, controls } of this.rows) {
      value.textContent = String(BASE_STATS[this.job][stat] + this.allocation[stat])
      controls[0].disabled = this.allocation[stat] === 0
      controls[1].disabled = !left || !canRaiseStat(this.job, this.allocation, stat)
    }
    const d = deriveStats({ level: 1, job: this.job, allocated: this.allocation, ...starterEquipment(this.job) })
    const values = [d.maxHp + ' / ' + d.maxMp, '+' + levelGrowth(this.job, 'hp', d.stats.vitality) + ' / +' + levelGrowth(this.job, 'mp', d.stats.mana),
      attackLabel(d) + ' / ' + d.defense, (d.hit * 100).toFixed(1) + '% / ' + (d.evade * 100).toFixed(1) + '%']
    byId('creation').querySelectorAll('dd').forEach((cell, i) => { cell.textContent = values[i] })
  }

  request(message: LobbyMessage) {
    if (this.busy) return
    this.busy = true
    byId('entry-error').textContent = ''
    this.transmit(message)
  }

  ready() { this.busy = false }

  error(text: string) {
    this.ready()
    byId(this.dialog.open ? 'delete-error' : 'entry-error').textContent = text
  }

  private show(id: string, heading: string) {
    this.dialog.close()
    for (const panel of ['auth-form', 'roster', 'job-choice', 'creation']) byId(panel).hidden = panel !== id
    byId('entry-heading').textContent = heading
    this.error('')
  }

  auth(register = false, error = '') {
    this.registering = register
    this.selected = ''
    this.creating = ''
    byId('character-slots').replaceChildren()
    this.show('auth-form', register ? '계정 만들기' : '로그인')
    byId('confirm-label').hidden = input('password-confirm').hidden = !register
    input('password-confirm').required = register
    input('password').autocomplete = register ? 'new-password' : 'current-password'
    input('account-id').placeholder = register ? '한글·영문·숫자 2~16자' : ''
    input('password').value = input('password-confirm').value = ''
    byId('auth-submit').textContent = register ? '만들기' : '로그인'
    byId('auth-switch').textContent = register ? '로그인으로' : '계정 만들기'
    this.error(error)
  }

  roster(message: Extract<ServerMessage, { type: 'roster' }>) {
    this.show('roster', '캐릭터 선택')
    this.lastTap = { name: '', at: 0 }
    input('password').value = input('password-confirm').value = ''
    const characters = message.characters
    if (this.creating && characters.some(c => c.name === this.creating)) this.selected = this.creating
    this.creating = ''
    if (!characters.some(c => c.name === this.selected)) this.selected = characters[0]?.name ?? ''
    byId('roster-account').textContent = message.account
    byId('roster-count').textContent = characters.length + ' / ' + CHARACTER_LIMIT
    const slots = byId('character-slots')
    slots.replaceChildren()
    for (let i = 0; i < CHARACTER_LIMIT; i++) {
      const c = characters.find(character => character.slot === i)
      const button = document.createElement('button')
      button.type = 'button'
      if (c) {
        const info = document.createElement('span')
        for (const [tag, value] of [['strong', c.name], ['small', JOBS[c.job].name + ' · 레벨 ' + c.level], ['small', c.location]]) {
          const label = document.createElement(tag)
          label.textContent = value
          info.append(label)
        }
        button.dataset.name = c.name
        button.setAttribute('aria-pressed', String(c.name === this.selected))
        button.append(portrait(c.job), info)
        button.onclick = () => {
          if (this.busy) return
          this.selected = c.name
          for (const slot of slots.querySelectorAll<HTMLButtonElement>('[data-name]')) {
            slot.setAttribute('aria-pressed', String(slot.dataset.name === c.name))
          }
          const now = performance.now()
          if (this.lastTap.name === c.name && now - this.lastTap.at < 500) this.start()
          this.lastTap = { name: c.name, at: now }
        }
      } else {
        button.className = 'empty-slot'
        button.textContent = '＋ 새 캐릭터'
        button.onclick = () => {
          if (this.busy) return
          this.slot = i
          this.show('job-choice', '새 캐릭터')
          input('name-input').value = ''
          input('name-input').focus()
        }
      }
      slots.append(button)
    }
    for (const id of ['start-character', 'delete-character']) byId<HTMLButtonElement>(id).disabled = !this.selected
  }

  private start() { if (this.selected) this.request({ type: 'enter', name: this.selected }) }
}
