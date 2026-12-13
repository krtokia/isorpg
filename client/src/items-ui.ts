import { MORPHS, MORPH_IDS, MORPH_DURATION_MS } from '../../shared/src/morph.js'
import type { MorphId } from '../../shared/src/morph.js'
import { isSkill, JOBS, SKILLS, skillDescription } from '../../shared/src/skills.js'
import type { SkillId } from '../../shared/src/skills.js'
import {
  BAG_SLOTS, BUFF_ITEMS, BUFF_WARNING_MS, enhancementChance, ENHANCEMENT, gearName, gearPower, isGear,
  ITEM_IDS, ITEMS, QUICKBAR_KEYS, SPEED_BUFFS,
} from '../../shared/src/content.js'
import type { Binding, Gear, ItemId, ScrollId } from '../../shared/src/content.js'
import { MERCHANT } from '../../shared/src/map.js'
import type { ClientMessage, PlayerView, SelfView } from '../../shared/src/protocol.js'
import { drawIcon, drawMorph } from './render/actors.js'

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

function icon(item: ItemId | SkillId, size = 32) {
  const picture = document.createElement('canvas')
  picture.width = size
  picture.height = size
  picture.setAttribute('aria-hidden', 'true')
  drawIcon(picture, isSkill(item) ? item : ITEMS[item].icon)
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

function description(item: ItemId): string {
  const spec = ITEMS[item]
  switch (spec.kind) {
    case 'book': {
      const art = SKILLS[spec.skill]
      return `${JOBS[art.job].name} · Lv.${art.level} · ${skillDescription(spec.skill)}`
    }
    case 'material': return '마법사 · 가속 시전 재료'
    case 'morph': return '모습을 골라 30분간 변신'
    case 'mana': return `MP ${spec.restore} 회복`
    case 'heal': return `HP ${spec.heal} 회복`
    case 'return': return '변방 마을로 귀환'
    case 'enhance': return spec.slot === 'weapon' ? '무기 강화' : '몸통 방어구 강화'
    case 'gear': return gearDescription(spec, spec.power)
    case 'speed': {
      const buff = SPEED_BUFFS[spec.buff]
      const stage = spec.buff === 'wind' ? '1단' : spec.buff === 'spark' ? '2단' : '2.5단'
      return `${'job' in spec ? JOBS[spec.job].name + ' 전용 · ' : ''}${stage} · ${buff.step === 1 ? '공격' : '이동·공격'} ×${buff.attack} · ${buff.duration / 60_000}분`
    }
  }
}

function itemRow(item: ItemId | SkillId, title: string, detail: string, ...actions: HTMLButtonElement[]) {
  const row = document.createElement('li')
  row.className = 'item'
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

function gearDescription(spec: (typeof ITEMS)[Gear['item']], power: number) {
  const bonus = 'magic' in spec ? ` · 마력 +${spec.magic}` : 'mana' in spec ? ` · 마나 +${spec.mana}` : ''
  return `${spec.slot === 'weapon' ? '공격력' : '방어력'} +${power}${bonus}`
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
    f.naturalWeapon === null ? `무기 사용 · ${f.range}칸 · 스킬 가능`
      : `맨몸 공격 +${f.naturalWeapon} · ${f.range}칸 · 스킬 제한`].filter(Boolean).join('\n')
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
  private buffBadges = ([...BUFF_ITEMS, 'kilnHide', 'ashLens'] as const).map(item => {
    const skill = isSkill(item) ? item : undefined
    const buff = isSkill(item) ? undefined : ITEMS[item].buff
    const badge = document.createElement('div')
    badge.className = 'buff'
    badge.hidden = true
    badge.setAttribute('role', 'img')
    const name = bindingName(item)
    badge.title = name
    const time = document.createElement('span')
    badge.append(icon(item, 22), time)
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
    const key = JSON.stringify([self.gold, self.inventory, self.gear, self.equipped, self.attack, self.defense, player.morph])
    if (key !== this.packKey) {
      this.packKey = key
      this.renderPack(self)
    }
    for (const [slot, view] of this.quickbar.entries()) {
      const item = self.quickbar[slot]
      const skill = isSkill(item) ? SKILLS[item] : undefined
      const count = item && !isSkill(item) ? self.inventory[item] ?? 0 : 0
      const cooldown = item ? self.cooldowns[item] ?? 0 : 0
      if (item !== view.item) {
        view.item = item
        if (item) drawIcon(view.picture, isSkill(item) ? item : ITEMS[item].icon)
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
      const usable = available && cooldown <= 0
        && !(item && !isSkill(item) && ITEMS[item].kind === 'heal' && player.hp === player.maxHp)
      view.control.setAttribute('aria-disabled', String(!usable))
    }
    let hasBuff = false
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

  chooseEnhancement(scroll: ScrollId) {
    const self = this.self
    if (!self) return
    const { slot } = ITEMS[scroll]
    const eligible = self.gear.filter(gear => ITEMS[gear.item].slot === slot)
    const options = eligible.map(gear => {
      const worn = self.equipped[slot] === gear.id
      const chance = enhancementChance(slot, gear.level + 1)
      return button(`${gearName(gear)}${worn ? ' · 장착 중' : ''} → +${gear.level + 1} · ${Math.round(chance * 100)}%`,
        () => this.selectEnhancement(scroll, gear))
    })
    this.showChoice('강화할 장비 선택', eligible.length ? `안전 강화 +${ENHANCEMENT[slot].safe}까지` : '강화할 장비가 없습니다.', options)
  }

  private selectEnhancement(scroll: ScrollId, gear: Gear) {
    const chance = enhancementChance(ITEMS[gear.item].slot, gear.level + 1)
    const submit = (confirmRisk: boolean) => {
      this.send({ type: 'enhance', scroll, gearId: gear.id, level: gear.level, confirmRisk })
      this.dialog.close()
    }
    if (chance === 1) submit(false)
    else this.showChoice('강화 확인',
      `${gearName(gear)} → +${gear.level + 1} · 성공 확률 ${Math.round(chance * 100)}%\n실패하면 사라집니다.`,
      [button('강화하기', () => submit(true)), button('취소', () => this.dialog.close())])
  }

  private showChoice(title: string, detail: string, options: HTMLButtonElement[], grid = false) {
    this.dialog.classList.remove('form-picker')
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

  private renderPack(self: SelfView) {
    const naturalWeapon = this.morph ? MORPHS[this.morph].naturalWeapon : null
    for (const slot of ['weapon', 'armor'] as const) {
      const gear = self.gear.find(entry => entry.id === self.equipped[slot])
      element(`${slot}-name`).textContent = gear ? gearName(gear) : slot === 'weapon' ? '맨손' : '맨몸'
      if (slot === 'weapon' && naturalWeapon !== null) {
        element('weapon-name').textContent = gear ? `맨몸 공격 · ${gearName(gear)} 보관 중` : '맨몸 공격'
      }
      element(`${slot}-power`).textContent = slot === 'weapon' ? `공격력 ${self.attack}` : `방어력 ${self.defense}`
    }
    element('pack-gold').textContent = String(self.gold)
    element('bag-space').textContent = `${self.bagSlots}/${BAG_SLOTS}`
    const rows = []
    for (const item of ITEM_IDS) {
      const count = self.inventory[item] ?? 0
      if (isGear(item) || !count) continue
      const spec = ITEMS[item]
      const verb = spec.kind === 'book' ? '익히기' : '사용'
      const use = button(verb, () => this.send({ type: 'use', item }), `${spec.name} ${verb}`)
      const bind = button('퀵바 등록', () => this.chooseSlot(item), `${spec.name} 퀵바 등록`)
      const row = itemRow(item, `${spec.name} × ${count}`, description(item),
        ...(spec.kind === 'material' ? [] : spec.kind === 'book' ? [use] : [use, bind]))
      row.draggable = spec.kind !== 'material'
      row.addEventListener('dragstart', event => {
        if (!event.dataTransfer) return
        event.dataTransfer.setData('application/x-isorpg-item', item)
        event.dataTransfer.effectAllowed = 'copy'
      })
      rows.push(row)
    }
    for (const gear of self.gear) {
      const equipped = self.equipped[ITEMS[gear.item].slot] === gear.id
      const action = equipped ? '해제' : '장착'
      const equip = button(action, () => this.send({ type: 'equip', gearId: gear.id }), `${gearName(gear)} ${action}`)
      equip.disabled = !equipped && ITEMS[gear.item].slot === 'weapon' && naturalWeapon !== null
      rows.push(itemRow(gear.item, gearName(gear), gearDescription(ITEMS[gear.item], gearPower(gear)), equip))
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
    const key = this.shopTab === 'buy' ? JSON.stringify([this.job, this.level, self.skills, self.inventory]) : JSON.stringify([self.inventory, self.gear, self.equipped])
    if (this.shopKey === key) return
    this.shopKey = key
    const rows = []
    for (const item of ITEM_IDS) {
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
        rows.push(itemRow(item, spec.name, description(item), buy))
      } else if (this.shopTab === 'sell' && !isGear(item) && self.inventory[item]) {
        rows.push(itemRow(item, `${spec.name} × ${self.inventory[item]}`, description(item),
          button(`${spec.sell} 금화`, () => this.send({ type: 'sell', item }), `${spec.name} 판매`)))
      }
    }
    if (this.shopTab === 'sell') {
      for (const gear of self.gear) {
        const worn = self.equipped[ITEMS[gear.item].slot] === gear.id
        const sell = button(worn ? '장착 중' : `${ITEMS[gear.item].sell} 금화`,
          () => this.send({ type: 'sell', gearId: gear.id }), `${gearName(gear)} 판매`)
        sell.disabled = worn
        rows.push(itemRow(gear.item, gearName(gear), gearDescription(ITEMS[gear.item], gearPower(gear)), sell))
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
