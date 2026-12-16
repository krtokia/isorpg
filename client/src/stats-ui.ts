import { RULES } from '../../shared/src/generated/tables.js'
import { attackLabel, basicRange, canRaiseStat, CREATION_CAP, CREATION_POINTS, levelGrowth, spentPoints, STAT_KEYS, STAT_NAMES } from '../../shared/src/stats.js'
import { formatXp, LEVEL_CAP } from '../../shared/src/content.js'
import { JOBS } from '../../shared/src/skills.js'
import type { ClientMessage, PlayerView, SelfView } from '../../shared/src/protocol.js'

const effects = { strength: '근접 피해 · 명중(기사)', agility: '명중 · 회피 · 공속 · 치명타', vitality: '최대 HP · HP 회복',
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
    const creationLeft = CREATION_POINTS - spentPoints(self.allocated)
    document.querySelector('#stat-points')!.textContent = self.creationPending
      ? `생성 보너스 ${creationLeft}점 · 성장 점수 ${self.points - creationLeft}점`
      : '남은 포인트 ' + self.points
    const hint = document.querySelector<HTMLElement>('#stat-cap')!
    hint.hidden = !self.creationPending
    hint.textContent = `생성 보너스를 먼저 배분하세요. 장비를 제외한 각 능력치는 ${CREATION_CAP}까지입니다.`
    for (const { stat, value, add } of this.statRows) {
      value.textContent = String(self.stats[stat])
      add.disabled = !self.points || !canRaiseStat(player.job, self.allocated, stat)
    }
    const percent = (value: number) => (value * 100).toFixed(1) + '%'
    const values = [attackLabel(self, basicRange(player)), self.defense, (self.hit * 100).toFixed(1) + '%', (self.evade * 100).toFixed(1) + '%',
      (self.attackMs / 1000).toFixed(2) + '초/회', self.maxHp + ' / ' + self.maxMp,
      '+' + levelGrowth(player.job, 'hp', self.stats.vitality) + ' / +' + levelGrowth(player.job, 'mp', self.stats.mana),
      player.level === LEVEL_CAP ? '최고 레벨' : formatXp(self.xp) + ' / ' + formatXp(self.nextXp),
      '+' + self.hpRegen + ' / +' + self.mpRegen, '+' + self.healBonus, percent(self.crit), percent(self.spellCrit), '+' + self.extraHit,
      percent(self.mr), percent(self.poisonResist), percent(self.potionBonus), percent(self.reflect)]
    this.dialog.querySelectorAll('dd').forEach((cell, i) => { cell.textContent = String(values[i]) })
    const cost = self.resetCost
    this.reset.disabled = spentPoints(self.allocated) === 0 || (cost > 0 && (!self.shop || self.gold < cost))
    this.reset.textContent = cost ? '재분배 · ' + cost + ' 금화' : '무료 재분배'
    document.querySelector('#stat-rule')!.textContent = cost ? '상점에서 재분배할 수 있습니다. 보유 ' + self.gold + ' 금화'
      : self.freeReset && player.level > RULES.free_reset_level ? '기존 캐릭터 무료 재분배 1회' : `레벨 ${RULES.free_reset_level}까지 무료`
  }
}
