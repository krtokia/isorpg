import { ITEM_DESCRIPTIONS, MAP_NAMES, RULES } from '../../shared/src/generated/tables.js'
import { COMBAT } from '../../shared/src/combat.js'
import { dungeonFloor } from '../../shared/src/floors.js'
import { isRareGear } from '../../shared/src/boss-gear.js'
import { MORPHS, MORPH_IDS, MORPH_DURATION_MS } from '../../shared/src/morph.js'
import type { MorphId } from '../../shared/src/morph.js'
import { availability, isSkill, KEEPER_BUFFS, JOBS, SKILLS, skillDescription } from '../../shared/src/skills.js'
import type { SkillId } from '../../shared/src/skills.js'
import {
  BUFF_ITEMS, BUFF_WARNING_MS, isBlessed, isWard, scrollRange, enhancementChance, ENHANCEMENT, FOOD_ITEMS, gearName, isGear,
  ITEM_IDS, ITEMS, SHOP_IDS, QUICKBAR_KEYS, SPEED_BUFFS,
} from '../../shared/src/content.js'
import { DESTINATIONS, DESTINATION_GROUPS, DESTINATION_IDS, destinationLevel } from '../../shared/src/travel.js'
import { enhancementType, equipDestination, gearSpec, gearPower, isTwoHanded, GEAR_SLOTS, slotName, wornSlot } from '../../shared/src/gear.js'
import { attackLabel, basicRange, shieldBlockChance, STAT_NAMES } from '../../shared/src/stats.js'
import type { Binding, ConsumableId, Gear, ItemId, ScrollId } from '../../shared/src/content.js'
import { MERCHANT } from '../../shared/src/map.js'
import type { ClientMessage, PlayerView, SelfView } from '../../shared/src/protocol.js'
import { drawActor, drawIcon, drawMorph, itemIcon } from './render/actors.js'

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

function icon(item: ItemId | SkillId, size = 32) {
  const picture = document.createElement('canvas')
  picture.width = size
  picture.height = size
  picture.setAttribute('aria-hidden', 'true')
  drawIcon(picture, isSkill(item) ? item : itemIcon(item), isRareGear(item))
  return picture
}

function bindingName(id: Binding) {
  return isSkill(id) ? SKILLS[id].name : ITEMS[id].name
}

function button(label: string, action: () => void, accessibleLabel?: string) {
  const control = document.createElement('button')
  control.type = 'button'
  control.textContent = label
  if (accessibleLabel) control.setAttribute('aria-label', accessibleLabel)
  control.addEventListener('click', action)
  return control
}

const itemDescriptions: Partial<Record<ConsumableId, string>> = ITEM_DESCRIPTIONS

function description(item: ConsumableId): string {
  const text = itemDescriptions[item]
  if (text) return text
  const spec = ITEMS[item]
  switch (spec.kind) {
    case 'book': {
      const art = SKILLS[spec.skill]
      return `${JOBS[art.job].name} · Lv.${art.level} · ${skillDescription(spec.skill)}`
    }
    case 'morph': return `모습을 골라 ${MORPH_DURATION_MS / 60_000}분간 변신`
    case 'mana': return `MP ${spec.restore} 회복`
    case 'heal': return `HP ${spec.heal} 회복`
    case 'waystone': return `${MAP_NAMES[spec.destination]} 입구 · 권장 레벨 ${dungeonFloor(spec.destination)!.level} · 시전 ${RULES.return_cast_ms / 1000}초`
    case 'return': case 'material': case 'enhance': case 'revive': case 'teleport': case 'travel': return ''
    case 'food': {
      const minutes = RULES.food_hp_duration_ms / 60_000
      return `${minutes}분간 최대 HP +${RULES.food_hp_bonus} · 재사용 시 지속 시간 갱신`
    }
    case 'experience': {
      const minutes = RULES.experience_duration / 60_000
      return `${minutes}분간 몬스터 처치 경험치 ×${RULES.experience_multiplier} · 다시 사용하면 ${minutes}분으로 갱신`
    }
    case 'speed': {
      const buff = SPEED_BUFFS[spec.buff]
      const stage = spec.buff === 'wind' ? '1단' : spec.buff === 'spark' ? '2단' : '2.5단'
      return `${'job' in spec ? JOBS[spec.job].name + ' 전용 · ' : ''}${stage} · ${buff.step === 1 ? '공격' : '이동·공격'} ×${buff.attack} · ${buff.duration / 60_000}분`
    }
  }
}

function itemRow(item: ItemId | SkillId, title: string, detail: string, ...actions: HTMLButtonElement[]) {
  const row = document.createElement('li')
  row.className = isRareGear(item) ? 'item trophy' : 'item'
  const text = document.createElement('div')
  const name = document.createElement('strong')
  name.textContent = title
  const info = document.createElement('small')
  info.textContent = detail
  text.append(name, info)
  const controls = document.createElement('div')
  controls.className = 'item-actions'
  controls.append(...actions)
  row.append(icon(item), text, controls)
  return row
}

const effectNames = { attack: '공격', defense: '방어', ...STAT_NAMES, maxHp: '최대 HP', maxMp: '최대 MP',
  hpRegen: 'HP 회복', mpRegen: 'MP 회복', extraHit: '추가 타격', bagBonus: '가방' }
const effectKeys = Object.keys(effectNames) as (keyof typeof effectNames)[]

function itemEffects(gear: Gear) {
  const spec = gearSpec(gear.item)
  const power = gearPower(gear)
  return { ...spec, attack: spec.slot === 'weapon' ? power : 0, defense: spec.slot === 'weapon' ? 0 : power }
}

function gearDescription(self: SelfView, gear: Gear, job: PlayerView['job']) {
  const worn = wornSlot(self.equipped, gear)
  const slot = worn ?? equipDestination(self.equipped, gear.item)
  const old = self.gear.find(g => g.id === self.equipped[slot])
  const current = old && itemEffects(old)
  const next = itemEffects(gear)
  const effects: string[] = [], changes: string[] = []
  const compare = (label: string, delta: number, unit = '') => {
    if (delta) changes.push(`${label} ${delta > 0 ? '+' : '−'}${Math.abs(delta)}${unit}`)
  }
  const compareMelee = slot === 'weapon' && !!(next.melee || current?.melee)
  if (compareMelee) {
    const small = gearPower(gear, 'small'), large = gearPower(gear, 'large')
    effects.push(`작은 몹 ${small} / 큰 몹 ${large}`)
    effects.push(`공속 ${next.melee?.pace ?? '보통'} ×${next.melee?.speed ?? 1}`)
    compare('작은 몹', small - (old ? gearPower(old, 'small') : 0))
    compare('큰 몹', large - (old ? gearPower(old, 'large') : 0))
    compare('공속', Math.round(100 * ((next.melee?.speed ?? 1) - (current?.melee?.speed ?? 1))), '%p')
    if (job === 'weaver') effects.push('마법 기본 공격 공속 ×1')
    if (isTwoHanded(gear.item) && self.equipped.shield !== null) effects.push('장착 시 방패 해제')
  }
  if (gear.item === 'gold_earring') effects.push(`강화 주문서·보스 고유 장비 드랍 확률 상대 +${RULES.gold_earring_bonus * 100}% (중복 안 됨) · 일반·축복 적용, 보호 제외`)
  if (slot === 'weapon') {
    effects.unshift((isTwoHanded(gear.item) ? '양손 ' : '한손 ') + (next.melee?.name ?? '지팡이'))
  }
  if (slot === 'shield') {
    const block = Math.round(100 * shieldBlockChance(next.block ?? 0, job))
    effects.push(`막기 ${block}%`)
    if (next.heavy) effects.push('기사 전용')
    compare('막기', block - Math.round(100 * shieldBlockChance(current?.block ?? 0, job)), '%p')
  }
  for (const key of effectKeys) {
    if (key === 'attack' && compareMelee && job !== 'weaver') continue
    const value = next[key] ?? 0
    const unit = key === 'bagBonus' ? '칸' : ''
    if (value) effects.push(`${effectNames[key]} +${value}${unit}`)
    const delta = value - (current?.[key] ?? 0)
    compare(effectNames[key], delta, unit)
  }
  const rates = { crit: '치명타', spellCrit: '마법 치명타', mr: 'MR', poisonResist: '중독 저항',
    potionBonus: '물약 회복량', undeadBonus: '언데드 피해', hitBonus: '명중', reflect: '막기 반사' } as const
  for (const key of Object.keys(rates) as (keyof typeof rates)[]) {
    const value = next[key] ?? 0
    if (value) effects.push(`${rates[key]} +${Math.round(value * 100)}%`)
    compare(rates[key], Math.round(100 * (value - (current?.[key] ?? 0))), '%p')
  }
  if (next.job) effects.push(JOBS[next.job].name + ' 전용')
  if (next.safeLevel) effects.push('안전 강화 +' + next.safeLevel)
  if (next.stun) effects.push(`기절 ${COMBAT.stunChance * 100}% · ${COMBAT.stunMs / 1000}초 · 보스 면역`)
  const summary = [slotName(slot), ...effects].join(' · ')
  if (worn) return summary + '\n장착 중'
  return summary + '\n' + (old ? '교체' : '빈 칸') + ' · ' + (changes.join(', ') || '변화 없음')
}

function timeLabel(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function formDetails(id: MorphId) {
  const f = MORPHS[id]
  const bonuses: string[] = []
  if (f.attack) bonuses.push(`공격 +${f.attack}`)
  if (f.defense) bonuses.push(`방어 ${f.defense > 0 ? '+' : ''}${f.defense}`)
  if (f.hit) bonuses.push(`명중 +${Math.round(f.hit * 100)}%p`)
  if (f.evade) bonuses.push(`회피 +${Math.round(f.evade * 100)}%p`)
  if (f.magic) bonuses.push(`마력 +${f.magic} · 주문 ×${f.spellPower}`)
  return [`이동 ×${f.moveSpeed} · 공속 ×${f.attackSpeed}`, bonuses.join(' · '),
    [(f.naturalWeapon === null ? '무기 사용' : `맨몸 공격 +${f.naturalWeapon}`), `${f.range}칸`, f.skills ? '스킬 가능' : '스킬 제한'].join(' · ')].filter(Boolean).join('\n')
}

export class ItemsUi {
  private self?: SelfView
  private morphBadge = button('', () => this.send({ type: 'cancelMorph' }))
  private morphTime = document.createElement('span')
  private badgeForm?: MorphId
  private packKey = ''
  private shopKey = ''
  private shopTab: 'buy' | 'sell' = 'buy'
  private shopClosing = false
  private skillDialog = element<HTMLDialogElement>('skill-dialog')
  private skillsKey = ''
  private job: PlayerView['job'] = 'keeper'
  private level = 1
  private morph: MorphId | null = null
  private inventory = element('inventory')
  private shop = element('shop')
  private dialog = element<HTMLDialogElement>('selection')
  private choices = element('selection-options')
  private detail = element('selection-detail')
  private quickbar = Array.from(QUICKBAR_KEYS, (key, slot) => {
    const control = button('', () => this.quickUse(slot))
    control.className = 'quick-item'
    const keyCap = document.createElement('kbd')
    keyCap.textContent = key
    const picture = document.createElement('canvas')
    picture.width = picture.height = 30
    picture.setAttribute('aria-hidden', 'true')
    const count = document.createElement('span')
    count.className = 'quick-count'
    const cooldown = document.createElement('span')
    cooldown.className = 'quick-time'
    control.append(picture, keyCap, count, cooldown)
    control.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('application/x-isorpg-item')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    })
    control.addEventListener('drop', event => {
      const item = event.dataTransfer?.getData('application/x-isorpg-item') as ItemId | undefined
      if (!item || !Object.hasOwn(ITEMS, item) || isGear(item)) return
      event.preventDefault()
      this.send({ type: 'quickBind', slot, item })
    })
    control.addEventListener('contextmenu', event => {
      event.preventDefault()
      if (this.self?.quickbar[slot]) this.send({ type: 'quickBind', slot, item: null })
    })
    element('quickbar').append(control)
    return { control, picture, count, cooldown, item: undefined as Binding | null | undefined }
  })
  private buffBadges = ([...BUFF_ITEMS, ...FOOD_ITEMS, 'experiencePotion', ...KEEPER_BUFFS, 'ashLens'] as const).map(item => {
    const skill = isSkill(item) ? item : undefined
    const buff = isSkill(item) ? undefined : ITEMS[item].buff
    const badge = document.createElement('div')
    badge.className = 'buff'
    badge.hidden = true
    badge.setAttribute('role', 'img')
    const name = bindingName(item)
    badge.title = name
    const time = document.createElement('span')
    if (buff === 'food_hp') time.id = 'food-time'
    badge.append(icon(item, 22))
    if (buff === 'experience' || buff === 'food_hp') {
      const detail = document.createElement('span')
      detail.className = 'buff-detail'
      detail.textContent = buff === 'experience' ? `EXP ×${RULES.experience_multiplier} ·` : `HP +${RULES.food_hp_bonus} ·`
      badge.append(detail)
    }
    badge.append(time)
    element('buffs').append(badge)
    return { badge, buff, skill, time, name, picture: badge.querySelector('canvas')! }
  })

  constructor(private send: (message: ClientMessage) => void, private aim: (slot: number, id: SkillId) => void) {
    this.morphBadge.className = 'buff morph-buff'
    this.morphBadge.hidden = true
    element('buffs').append(this.morphBadge)
    element('skills-toggle').addEventListener('click', () => this.openSkills())
    element('shop-name').textContent = MERCHANT.name
    element('inventory-toggle').addEventListener('click', () => this.togglePack())
    element('inventory-close').addEventListener('click', () => this.setPack(false))
    element('shop-close').addEventListener('click', () => this.closeShop())
    element('shop-buy').addEventListener('click', () => this.setShopTab('buy'))
    element('shop-sell').addEventListener('click', () => this.setShopTab('sell'))
  }

  update(self: SelfView, player: PlayerView) {
    this.self = self
    this.job = player.job
    this.morph = player.morph
    if (this.dialog.open && this.dialog.classList.contains('form-picker') && player.level !== this.level) {
      this.level = player.level
      this.chooseMorph()
    }
    this.level = player.level
    const skillsKey = JSON.stringify([player.job, self.skills])
    if (skillsKey !== this.skillsKey) {
      this.skillsKey = skillsKey
      element('skill-job').textContent = JOBS[player.job].name
      element('skills-empty').hidden = self.skills.length > 0
      element('skills-list').replaceChildren(...self.skills.map(id => {
        const spec = SKILLS[id]
        const range = spec.target === 'self' ? '자신' : `${spec.target === 'ground' ? '바닥' : '몬스터'} ${spec.range}칸`
        return itemRow(id, spec.name, `${skillDescription(id)}\n${range} · MP ${spec.mp} · 시전 ${spec.cast / 1000}초 · 재사용 ${spec.cooldown / 1000}초`,
          button('퀵바 등록', () => this.chooseSlot(id), `${spec.name} 퀵바 등록`))
      }))
    }
    const key = JSON.stringify([self.gold, self.inventory, self.gear, self.equipped, self.attack, self.defense, player.morph, player.job, player.helm, player.weapon, player.armored, player.glow])
    if (key !== this.packKey) {
      this.packKey = key
      this.renderPack(self, player)
    }
    for (const [slot, view] of this.quickbar.entries()) {
      const item = self.quickbar[slot]
      const skill = isSkill(item) ? SKILLS[item] : undefined
      const count = item && !isSkill(item) ? self.inventory[item] ?? 0 : 0
      const cooldown = item ? self.cooldowns[item] ?? 0 : 0
      if (item !== view.item) {
        view.item = item
        if (item) drawIcon(view.picture, isSkill(item) ? item : itemIcon(item))
        else view.picture.getContext('2d')!.clearRect(0, 0, view.picture.width, view.picture.height)
        const label = item ? `${QUICKBAR_KEYS[slot]}번 · ${bindingName(item)}` : `${QUICKBAR_KEYS[slot]}번 · 빈 칸`
        view.control.title = label
        view.control.setAttribute('aria-label', label)
      }
      view.count.textContent = skill ? '' : item ? String(count) : ''
      view.cooldown.textContent = cooldown ? `${(Math.ceil(cooldown / 100) / 10).toFixed(1)}초` : ''
      if (item) view.control.setAttribute('aria-description',
        [skill ? `MP ${skill.mp}` : `${count}개`, cooldown ? `재사용까지 ${view.cooldown.textContent}` : ''].join(' '))
      else view.control.removeAttribute('aria-description')
      const available = skill ? self.mp >= skill.mp : count > 0
      view.control.classList.toggle('depleted', !available)
      view.control.classList.toggle('cooling', cooldown > 0)
      const usable = !(self.stunnedMs && self.stunnedMs > 0) && available && cooldown <= 0
        && !(item && !isSkill(item) && ITEMS[item].kind === 'heal' && player.hp === player.maxHp)
      view.control.setAttribute('aria-disabled', String(!usable))
    }
    const stun = self.stunnedMs ?? 0
    element('quickbar').classList.toggle('stunned', stun > 0)
    const stunBadge = element('stun-time')
    stunBadge.hidden = stun <= 0
    stunBadge.textContent = '기절 · ' + (Math.ceil(stun / 100) / 10).toFixed(1) + '초'
    const poison = self.buffs.poison ?? 0
    const poisonBadge = element('poison-time')
    poisonBadge.hidden = poison <= 0
    poisonBadge.textContent = '중독 · ' + timeLabel(poison)
    let hasBuff = poison > 0 || stun > 0
    for (const { buff, skill, badge, time, name, picture } of this.buffBadges) {
      const remaining = (buff ? self.buffs[buff] : self.wards[skill!]) ?? 0
      hasBuff ||= remaining > 0
      badge.hidden = remaining <= 0
      badge.classList.toggle('expiring', remaining > 0 && remaining <= BUFF_WARNING_MS)
      time.textContent = timeLabel(remaining)
      const mageHaste = buff === 'spark' && player.job === 'weaver'
      const label = mageHaste ? SKILLS.haste.name : name
      if (badge.title !== label) {
        badge.title = label
        drawIcon(picture, mageHaste ? 'haste' : 'spark')
      }
      badge.setAttribute('aria-label', `${label} ${time.textContent}`)
    }
    this.morphBadge.hidden = !player.morph
    if (player.morph) {
      const name = MORPHS[player.morph].name
      const time = timeLabel(self.morphRemainingMs)
      if (player.morph !== this.badgeForm) {
        this.badgeForm = player.morph
        const picture = drawMorph(player.morph, 0)
        picture.setAttribute('aria-hidden', 'true')
        this.morphBadge.replaceChildren(picture, this.morphTime)
      }
      this.morphTime.textContent = `${name} · ${time} ×`
      this.morphBadge.title = '변신 해제'
      this.morphBadge.setAttribute('aria-label', `변신 해제 · ${name} ${time}`)
      this.morphBadge.classList.toggle('expiring', self.morphRemainingMs <= BUFF_WARNING_MS)
    }
    element('buffs').hidden = !hasBuff && !player.morph
    if (!self.shop) {
      this.shop.hidden = true
      this.shopKey = ''
      this.shopClosing = false
    } else if (!this.shopClosing) {
      if (this.shop.hidden) {
        this.setPack(false)
        this.setShopTab('buy')
        this.shop.hidden = false
      }
      this.renderShop(self)
    }
  }

  quickUse(slot: number) {
    if (this.quickbar[slot]?.control.getAttribute('aria-disabled') !== 'false') return
    const id = this.self?.quickbar[slot]
    if (isSkill(id)) this.aim(slot, id)
    else this.send({ type: 'quickUse', slot })
  }

  feedback(text: string) {
    if (!this.shop.hidden) element('shop-feedback').textContent = text
  }

  openSkills() {
    if (!this.skillDialog.open) this.skillDialog.showModal()
  }

  togglePack() {
    const open = this.inventory.hidden
    if (open && !this.shop.hidden) this.closeShop()
    this.setPack(open)
  }

  closePanels() {
    if (this.dialog.open) this.dialog.close()
    else if (!this.shop.hidden) this.closeShop()
    else this.setPack(false)
  }

  reset() {
    this.self = undefined
    this.skillDialog.close()
    this.skillsKey = ''
    this.packKey = this.shopKey = ''
    this.shopClosing = false
    this.shop.hidden = true
    this.dialog.close()
    this.setPack(false)
  }

  chooseMorph() {
    const options = MORPH_IDS.map(id => {
      const form = MORPHS[id]
      const option = button('', () => {
        this.send({ type: 'morph', form: id })
        this.dialog.close()
      })
      option.disabled = form.level > this.level
      const portrait = drawMorph(id, 0)
      portrait.setAttribute('aria-hidden', 'true')
      const copy = document.createElement('span')
      const title = document.createElement('strong'), detail = document.createElement('small')
      title.textContent = form.name
      const level = document.createElement('em')
      level.textContent = `Lv.${form.level}${option.disabled ? ' 필요' : ''}`
      detail.textContent = formDetails(id)
      title.append(level)
      copy.append(title, detail)
      option.append(portrait, copy)
      return option
    })
    this.showChoice('변신 고르기', `레벨 ${this.level} · 주문서 1장 · 지속 ${MORPH_DURATION_MS / 60_000}분`, options)
    this.dialog.classList.add('form-picker')
  }

  chooseDestination() {
    const groups = Object.entries(DESTINATION_GROUPS).map(([group, label]) => {
      const ids = DESTINATION_IDS.filter(id => DESTINATIONS[id].category === group)
      return button(`${label} · ${ids.length}곳`, () => {
        const options = ids.map(id => {
          const place = DESTINATIONS[id]
          const option = button('', () => {
            this.send({ type: 'travel', destination: id })
            this.dialog.close()
          })
          const name = document.createElement('strong'), level = document.createElement('small')
          name.textContent = place.name
          level.textContent = `Lv.${destinationLevel(place)}`
          option.append(name, level)
          return option
        })
        this.showChoice(label, '주문서 1장 · 이동할 곳을 고르세요.', [...options, button('← 뒤로', () => this.chooseDestination())], true)
        this.dialog.classList.add('place-picker')
      })
    })
    this.showChoice('어디로 이동할까요?', '축복 순간이동 주문서', groups)
  }

  chooseEnhancement(scroll: ScrollId) {
    const self = this.self
    if (!self) return
    const { slot } = ITEMS[scroll]
    const eligible = self.gear.filter(gear => enhancementType(gear.item) === slot)
    const options = eligible.map(gear => {
      const worn = wornSlot(self.equipped, gear)
      const chance = enhancementChance(slot, gear.level + 1, gear.item)
      const safeLevel = gearSpec(gear.item).safeLevel
      const safety = safeLevel ? ' · 안전 +' + safeLevel : ''
      return button(`${gearName(gear)}${safety}${worn ? ' · 장착 중' : ''} → ${scrollRange(scroll, gear.level)} · ${Math.round(chance * 100)}%`,
        () => this.selectEnhancement(scroll, gear))
    })
    this.showChoice('강화할 장비 선택', eligible.length ? `${ITEMS[scroll].name} · 기본 안전 +${ENHANCEMENT[slot].safe} · ${isWard(scroll) ? '실패해도 장비 유지' : '안전선 이후 실패 시 장비 소멸'}` : '강화할 장비가 없습니다.', options)
  }

  private selectEnhancement(scroll: ScrollId, gear: Gear) {
    const chance = enhancementChance(ITEMS[scroll].slot, gear.level + 1, gear.item)
    const submit = (confirmRisk: boolean) => {
      this.send({ type: 'enhance', scroll, gearId: gear.id, level: gear.level, confirmRisk })
      this.dialog.close()
    }
    const consequence = isWard(scroll) ? '실패해도 장비와 단계가 유지됩니다.'
      : isBlessed(scroll) ? `성공 시 ${scrollRange(scroll,0)} · 실패하면 장비가 사라집니다.` : '실패하면 사라집니다.'
    if (chance === 1) submit(false)
    else this.showChoice('강화 확인',
      `${gearName(gear)} → ${scrollRange(scroll, gear.level)} · 성공 확률 ${Math.round(chance * 100)}%\n${ITEMS[scroll].name} · ${consequence}`,
      [button('강화하기', () => submit(true)), button('취소', () => this.dialog.close())])
  }

  private showChoice(title: string, detail: string, options: HTMLButtonElement[], grid = false) {
    this.dialog.classList.remove('form-picker', 'place-picker')
    element('selection-title').textContent = title
    this.detail.hidden = !detail
    this.detail.textContent = detail
    this.choices.classList.toggle('slot-choices', grid)
    this.choices.replaceChildren(...options)
    if (!this.dialog.open) this.dialog.showModal()
    else this.dialog.querySelector('button')?.focus()
  }

  private chooseSlot(item: Binding) {
    const slots = this.self?.quickbar ?? []
    this.showChoice('퀵바 등록', bindingName(item), slots.map((present, slot) => {
      const key = QUICKBAR_KEYS[slot]
      const label = present === item ? '등록 해제' : present ? bindingName(present) : '빈 칸'
      return button(`${key}번 · ${label}`, () => {
        this.send({ type: 'quickBind', slot, item: present === item ? null : item })
        this.dialog.close()
      })
    }), true)
  }

  private setPack(open: boolean) {
    this.inventory.hidden = !open
    element('inventory-toggle').setAttribute('aria-expanded', String(open))
  }

  private renderPack(self: SelfView, player: PlayerView) {
    const naturalWeapon = this.morph ? MORPHS[this.morph].naturalWeapon : null
    const portrait = drawActor('self', 0, player)
    portrait.setAttribute('aria-label', this.morph ? MORPHS[this.morph].name : JOBS[player.job].name)
    element('gear-portrait').replaceChildren(portrait)
    const weapon = self.gear.find(g => g.id === self.equipped.weapon)
    const twoHanded = weapon && isTwoHanded(weapon.item)
    const controls = GEAR_SLOTS.map(slot => {
      const gear = self.gear.find(g => g.id === self.equipped[slot])
      const name = slotName(slot)
      const control = button('', () => {
        if (gear) this.send({ type: 'equip', gearId: gear.id, slot })
      }, gear ? `${name} 칸 · ${gearName(gear)} 해제` : `${name} 빈 칸`)
      control.style.gridArea = slot
      control.dataset.slot = slot
      control.disabled = !gear
      const text = document.createElement('span')
      const label = document.createElement('small')
      label.textContent = slot === 'shield' && twoHanded ? '방패 · 양손 사용 중' : name
      text.append(label)
      if (gear) {
        const item = document.createElement('strong')
        if (isRareGear(gear.item)) item.className = 'trophy-name'
        item.textContent = slot === 'weapon' && naturalWeapon !== null ? '보관 중' : gearName(gear)
        text.append(item)
        control.title = gearName(gear) + '\n' + gearDescription(self, gear, this.job)
        control.append(icon(gear.item, 24))
      }
      control.append(text)
      return control
    })
    element('gear-slots').replaceChildren(...controls)
    element('weapon-power').textContent = `공격력 ${attackLabel(self, basicRange(player))}`
    element('armor-power').textContent = `방어력 ${self.defense}`
    element('pack-gold').textContent = String(self.gold)
    element('bag-space').textContent = `${self.bagSlots}/${self.bagCapacity}`
    const rows = []
    for (const item of ITEM_IDS) {
      const count = self.inventory[item] ?? 0
      if (isGear(item) || !count) continue
      const spec = ITEMS[item]
      const verb = spec.kind === 'book' ? '익히기' : '사용'
      const use = button(verb, () => this.send({ type: 'use', item }), `${spec.name} ${verb}`)
      const bind = button('퀵바 등록', () => this.chooseSlot(item), `${spec.name} 퀵바 등록`)
      const passive = spec.kind === 'material' || spec.kind === 'revive' || (spec.kind === 'book' && availability(spec.skill) === 'retired')
      const row = itemRow(item, `${spec.name} × ${count}`, description(item),
        ...(passive ? [] : spec.kind === 'book' ? [use] : [use, bind]))
      row.draggable = !passive
      row.addEventListener('dragstart', event => {
        if (!event.dataTransfer) return
        event.dataTransfer.setData('application/x-isorpg-item', item)
        event.dataTransfer.effectAllowed = 'copy'
      })
      rows.push(row)
    }
    for (const gear of self.gear) {
      const equipped = wornSlot(self.equipped, gear)
      const action = equipped ? '해제' : '장착'
      const equip = button(action, () => this.send({ type: 'equip', gearId: gear.id }), `${gearName(gear)} ${action}`)
      const spec = gearSpec(gear.item)
      equip.disabled = !equipped && (spec.job !== undefined && spec.job !== this.job || spec.slot === 'weapon' && naturalWeapon !== null ||
        spec.slot === 'shield' && (!!twoHanded || !!spec.heavy && this.job === 'weaver'))
      if (spec.slot === 'shield' && twoHanded) equip.title = '양손 무기를 먼저 해제하세요.'
      const row = itemRow(gear.item, gearName(gear), gearDescription(self, gear, this.job), equip)
      row.addEventListener('click', event => {
        if (!(event.target as HTMLElement).closest('button')) equip.click()
      })
      rows.push(row)
    }
    element('item-list').replaceChildren(...rows)
    element('empty-pack').hidden = rows.length > 0
  }

  private closeShop() {
    this.shopClosing = true
    this.shop.hidden = true
    this.shopKey = ''
    this.send({ type: 'shopClose' })
  }

  private setShopTab(tab: 'buy' | 'sell') {
    this.shopTab = tab
    element('shop-buy').setAttribute('aria-pressed', String(tab === 'buy'))
    element('shop-sell').setAttribute('aria-pressed', String(tab === 'sell'))
    element('shop-feedback').textContent = ''
    if (this.self) this.renderShop(this.self)
  }

  private renderShop(self: SelfView) {
    element('shop-gold').textContent = String(self.gold)
    const key = JSON.stringify([this.shopTab, this.job, this.level, self.skills, self.inventory, self.gear, self.equipped])
    if (this.shopKey === key) return
    this.shopKey = key
    const rows = []
    for (const item of this.shopTab === 'buy' ? SHOP_IDS : ITEM_IDS) {
      const spec = ITEMS[item]
      if (this.shopTab === 'buy' && spec.buy !== null) {
        const buy = button(`${spec.buy} 금화`, () => this.send({ type: 'buy', item }), `${spec.name} 구매`)
        if (spec.kind === 'book') {
          const art = SKILLS[spec.skill]
          if (art.job !== this.job) continue
          const learned = self.skills.includes(spec.skill)
          buy.disabled = this.level < art.level || learned || !!self.inventory[item]
          if (learned) buy.textContent = '익힘'
          else if (self.inventory[item]) buy.textContent = '보유'
        }
        const detail = isGear(item) ? gearDescription(self, { id: 0, item, level: 0 }, this.job) : description(item)
        rows.push(itemRow(item, spec.name, detail, buy))
      } else if (this.shopTab === 'sell' && !isGear(item) && self.inventory[item]) {
        rows.push(itemRow(item, `${spec.name} × ${self.inventory[item]}`, description(item),
          button(`${spec.sell} 금화`, () => this.send({ type: 'sell', item }), `${spec.name} 판매`)))
      }
    }
    if (this.shopTab === 'sell') {
      for (const gear of self.gear) {
        const worn = wornSlot(self.equipped, gear)
        const sell = button(worn ? '장착 중' : `${ITEMS[gear.item].sell} 금화`,
          () => this.send({ type: 'sell', gearId: gear.id }), `${gearName(gear)} 판매`)
        sell.disabled = !!worn
        rows.push(itemRow(gear.item, gearName(gear), gearDescription(self, gear, this.job), sell))
      }
    }
    if (!rows.length) {
      const empty = document.createElement('li')
      empty.textContent = '팔 수 있는 소지품이 없습니다.'
      rows.push(empty)
    }
    element('shop-list').replaceChildren(...rows)
  }
}
