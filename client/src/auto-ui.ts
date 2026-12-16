import { MORPHS } from '../../shared/src/morph.js'
import { SKILLS, KEEPER_BUFFS, isOffensive, isSkill } from '../../shared/src/skills.js'
import type { Job, SkillId } from '../../shared/src/skills.js'
import { AUTO_LIMITS, DEFAULT_AUTO, maintainsBuff, parseAutoSettings } from '../../shared/src/auto.js'
import type { AutoAction } from '../../shared/src/auto.js'
import type { ClientMessage, SelfView } from '../../shared/src/protocol.js'

const ACTION_TEXT: Record<AutoAction, string> = {
  search: '대상 찾는 중', attack: '공격 중', pickup: '줍는 중', return: '귀환 중',
}

function input(id: string) {
  return document.getElementById(id) as HTMLInputElement
}

export class AutoUi {
  readonly dialog = document.querySelector<HTMLDialogElement>('#auto-dialog')!
  private toggle = document.querySelector<HTMLButtonElement>('#auto-toggle')!
  private action = document.getElementById('auto-action')!
  private numbers = {
    mpFloor: input('auto-mana'), skillHealHp: input('auto-mend'),
    radius: input('auto-radius'), healHp: input('auto-heal'),
    returnHp: input('auto-return'), pickupRadius: input('auto-pickup-radius'),
  }
  private pickup = document.querySelector<HTMLSelectElement>('#auto-pickup')!
  private boss = input('auto-boss')
  private experience = input('auto-experience')
  private haste = input('auto-haste')
  private job?: Job
  private skills: SkillId[] = []
  private lastMorph: SelfView['lastMorph'] = null
  private morph = input('auto-morph')
  private ward = input('auto-ward')
  private keeperBuffs = KEEPER_BUFFS.map(id => ({ id, field: input('auto-' + id) }))
  private blink = input('auto-blink')
  private priority = ['first', 'second', 'third'].map(id => document.querySelector<HTMLSelectElement>('#auto-' + id)!)
  private settings = DEFAULT_AUTO

  constructor(private send: (message: ClientMessage) => void) {
    this.toggle.addEventListener('click', () => this.toggleHunt())
    document.getElementById('auto-options')!.addEventListener('click', () => {
      for (const [key, field] of this.numericFields()) field.valueAsNumber = this.settings[key]
      this.pickup.value = this.settings.pickup
      this.boss.checked = this.settings.boss
      this.experience.checked = this.settings.experience
      this.haste.checked = this.settings.haste
      this.morph.checked = this.settings.maintainMorph
      this.morph.parentElement!.title = this.lastMorph ? MORPHS[this.lastMorph].name : '가방에서 첫 모습을 고르세요.'
      document.getElementById('auto-ward-names')!.textContent = this.skills
        .filter(id => ['ward', 'haste'].includes(SKILLS[id].effect.kind)).map(id => SKILLS[id].name).join(' · ')
      this.ward.parentElement!.hidden = this.job === 'keeper'
      for (const { id, field } of this.keeperBuffs) {
        field.parentElement!.hidden = !this.skills.includes(id)
        field.checked = maintainsBuff(this.settings, id)
      }
      this.ward.checked = this.settings.maintainWard
      this.blink.checked = this.settings.blink
      this.blink.parentElement!.hidden = !this.skills.includes('hemStep')
      for (const [index, select] of this.priority.entries()) {
        select.replaceChildren(new Option('사용 안 함', ''), ...this.skills.filter(isOffensive).map(id => new Option(SKILLS[id].name, id)))
        select.value = this.settings.priority[index] ?? ''
      }
      this.dialog.showModal()
    })
    for (const [key, field] of this.numericFields()) {
      field.min = String(AUTO_LIMITS[key].min)
      field.max = String(AUTO_LIMITS[key].max)
    }
    document.getElementById('auto-form')!.addEventListener('submit', event => {
      event.preventDefault()
      const settings = parseAutoSettings({
        radius: this.numbers.radius.valueAsNumber, healHp: this.numbers.healHp.valueAsNumber,
        returnHp: this.numbers.returnHp.valueAsNumber, pickupRadius: this.numbers.pickupRadius.valueAsNumber,
        priority: [...new Set(this.priority.map(field => field.value).filter(isSkill))],
        ...(this.job === 'keeper' && { keeperBuffs: this.keeperBuffs.filter(({ field }) => field.checked).map(({ id }) => id) }),
        maintainMorph: this.morph.checked, maintainWard: this.ward.checked, blink: this.blink.checked,
        mpFloor: this.numbers.mpFloor.valueAsNumber, skillHealHp: this.numbers.skillHealHp.valueAsNumber,
        pickup: this.pickup.value, boss: this.boss.checked, haste: this.haste.checked, experience: this.experience.checked,
      })
      if (!settings) return
      this.send({ type: 'autoSettings', settings })
      this.dialog.close()
    })
  }

  private numericFields() {
    return Object.entries(this.numbers) as [keyof typeof this.numbers, HTMLInputElement][]
  }

  update({ settings, action, hint }: SelfView['auto'], skills: SkillId[] = [], lastMorph: SelfView['lastMorph'] = null, job?: Job) {
    this.job = job
    this.lastMorph = lastMorph
    this.skills = skills
    this.settings = settings
    this.toggle.setAttribute('aria-pressed', String(action !== null))
    const text = hint ?? (action ? ACTION_TEXT[action] : '')
    if (this.action.textContent !== text) this.action.textContent = text
  }

  toggleHunt() {
    this.send({ type: 'autoToggle' })
  }

  reset() {
    this.dialog.close()
    this.update({ settings: DEFAULT_AUTO, action: null })
  }
}
