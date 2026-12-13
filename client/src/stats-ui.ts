import { STAT_KEYS, STAT_NAMES } from '../../shared/src/stats.js'
import { JOBS } from '../../shared/src/skills.js'
import type { ClientMessage, PlayerView, SelfView } from '../../shared/src/protocol.js'

const effects = { strength: '근접 피해', agility: '명중 · 회피 · 공격 속도', vitality: '최대 HP · HP 회복',
  magic: '마법 피해 · 회복 스킬', mana: '최대 MP · MP 회복' }

export class StatsUi {
  readonly dialog = document.querySelector<HTMLDialogElement>('#stat-dialog')!
  private toggle = document.querySelector<HTMLButtonElement>('#stat-toggle')!
  private reset = document.querySelector<HTMLButtonElement>('#stat-reset')!
  private shopReset = document.querySelector<HTMLButtonElement>('#shop-reset')!
  private self?: SelfView
  private statRows = STAT_KEYS.map(stat => {
    const row = document.createElement('li')
    const label = document.createElement('b'), hint = document.createElement('small')
    label.textContent = STAT_NAMES[stat]
    hint.textContent = effects[stat]
    const value = document.createElement('strong'), add = document.createElement('button')
    add.type = 'button'
    add.textContent = '+'
    add.setAttribute('aria-label', STAT_NAMES[stat] + ' 1점 배분')
    add.onclick = () => this.send({ type: 'allocate', stat })
    row.append(label, hint, value, add)
    document.querySelector('#stat-list')!.append(row)
    return { stat, value, add }
  })

  constructor(private send: (message: ClientMessage) => void) {
    this.toggle.onclick = () => this.open()
    this.shopReset.onclick = () => this.open()
    this.reset.onclick = () => {
      if (this.self) this.send({ type: 'resetStats', cost: this.self.resetCost })
    }
  }

  open() {
    if (!this.dialog.open) this.dialog.showModal()
  }

  update(self: SelfView, player: PlayerView) {
    this.self = self
    this.toggle.classList.toggle('has-points', self.points > 0)
    this.toggle.title = '상태창 · 남은 포인트 ' + self.points
    if (!this.dialog.open) return
    document.querySelector('#stat-job')!.textContent = JOBS[player.job].name + ' · 레벨 ' + player.level
    document.querySelector('#stat-points')!.textContent = '남은 포인트 ' + self.points
    for (const { stat, value, add } of this.statRows) {
      value.textContent = String(self.stats[stat])
      add.disabled = !self.points
    }
    const values = [self.attack, self.defense, (self.hit * 100).toFixed(1) + '%', (self.evade * 100).toFixed(1) + '%',
      (self.attackMs / 1000).toFixed(2) + '초/회', self.maxHp + ' / ' + self.maxMp,
      '+' + self.hpRegen + ' / +' + self.mpRegen, '+' + self.healBonus]
    this.dialog.querySelectorAll('dd').forEach((cell, i) => { cell.textContent = String(values[i]) })
    const cost = self.resetCost
    this.reset.disabled = self.points === player.level - 1 || (cost > 0 && (!self.shop || self.gold < cost))
    this.reset.textContent = cost ? '재분배 · ' + cost + ' 금화' : '무료 재분배'
    document.querySelector('#stat-rule')!.textContent = cost ? '상점에서 재분배할 수 있습니다. 보유 ' + self.gold + ' 금화'
      : self.freeReset && player.level > 10 ? '기존 캐릭터 무료 재분배 1회' : '레벨 10까지 무료'
  }
}
