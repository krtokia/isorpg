import {
  BAG_SLOTS, BUFF_ITEMS, BUFF_WARNING_MS, enhancementChance, ENHANCEMENT, gearName, gearPower, isGear,
  ITEM_IDS, ITEMS, QUICKBAR_KEYS, SPEED_BUFFS,
} from '../../shared/src/content.js'
import type { ConsumableId, Gear, ItemId, ScrollId } from '../../shared/src/content.js'
import { MERCHANT } from '../../shared/src/map.js'
import type { ClientMessage, PlayerView, SelfView } from '../../shared/src/protocol.js'
import { drawIcon } from './render/actors.js'

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

function icon(item: ItemId, size = 32) {
  const picture = document.createElement('canvas')
  picture.width = size
  picture.height = size
  picture.setAttribute('aria-hidden', 'true')
  drawIcon(picture, ITEMS[item].icon)
  return picture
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
    case 'heal': return `HP ${spec.heal} 회복`
    case 'return': return '솔등 마을로 귀환'
    case 'enhance': return spec.slot === 'weapon' ? '무기 강화' : '몸통 방어구 강화'
    case 'gear': return `${spec.slot === 'weapon' ? '공격력' : '방어력'} +${spec.power}`
    case 'speed': {
      const buff = SPEED_BUFFS[spec.buff]
      const stage = spec.buff === 'wind' ? '1단' : spec.buff === 'spark' ? '2단' : '2.5단'
      return `${stage} · ${buff.step === 1 ? '공격' : '이동·공격'} ×${buff.attack} · ${buff.duration / 60_000}분`
    }
  }
}

function itemRow(item: ItemId, title: string, detail: string, ...actions: HTMLButtonElement[]) {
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

function gearDescription(gear: Gear) {
  return `${ITEMS[gear.item].slot === 'weapon' ? '공격력' : '방어력'} +${gearPower(gear)}`
}

function timeLabel(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export class ItemsUi {
  private self?: SelfView
  private packKey = ''
  private shopKey = ''
  private shopTab: 'buy' | 'sell' = 'buy'
  private shopClosing = false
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
    return { control, picture, count, cooldown, item: undefined as ConsumableId | null | undefined }
  })
  private buffBadges = BUFF_ITEMS.map(item => {
    const spec = ITEMS[item]
    const badge = document.createElement('div')
    badge.className = 'buff'
    badge.hidden = true
    badge.setAttribute('role', 'img')
    badge.title = `${spec.name} · ${description(item)}`
    const time = document.createElement('span')
    badge.append(icon(item, 22), time)
    element('buffs').append(badge)
    return { badge, buff: spec.buff, time, name: spec.name }
  })

  constructor(private send: (message: ClientMessage) => void) {
    element('shop-name').textContent = MERCHANT.name
    element('inventory-toggle').addEventListener('click', () => this.togglePack())
    element('inventory-close').addEventListener('click', () => this.setPack(false))
    element('shop-close').addEventListener('click', () => this.closeShop())
    element('shop-buy').addEventListener('click', () => this.setShopTab('buy'))
    element('shop-sell').addEventListener('click', () => this.setShopTab('sell'))
  }

  update(self: SelfView, player: PlayerView) {
    this.self = self
    const key = JSON.stringify([self.gold, self.inventory, self.gear, self.equipped, self.attack, self.defense])
    if (key !== this.packKey) {
      this.packKey = key
      this.renderPack(self)
    }
    for (const [slot, view] of this.quickbar.entries()) {
      const item = self.quickbar[slot]
      const count = item ? self.inventory[item] ?? 0 : 0
      const cooldown = item ? self.cooldowns[item] ?? 0 : 0
      if (item !== view.item) {
        view.item = item
        if (item) drawIcon(view.picture, ITEMS[item].icon)
        else view.picture.getContext('2d')!.clearRect(0, 0, view.picture.width, view.picture.height)
        const label = item ? `${QUICKBAR_KEYS[slot]}번 · ${ITEMS[item].name}` : `${QUICKBAR_KEYS[slot]}번 · 빈 칸`
        view.control.title = label
        view.control.setAttribute('aria-label', label)
      }
      view.count.textContent = item ? String(count) : ''
      view.cooldown.textContent = cooldown ? `${(Math.ceil(cooldown / 100) / 10).toFixed(1)}초` : ''
      if (item) view.control.setAttribute('aria-description',
        cooldown ? `${count}개 · 재사용까지 ${view.cooldown.textContent}` : `${count}개`)
      else view.control.removeAttribute('aria-description')
      view.control.classList.toggle('depleted', !count)
      view.control.classList.toggle('cooling', cooldown > 0)
      const usable = count > 0 && cooldown <= 0
        && !(item === 'emberTonic' && player.hp === player.maxHp)
      view.control.setAttribute('aria-disabled', String(!usable))
    }
    let hasBuff = false
    for (const { buff, badge, time, name } of this.buffBadges) {
      const remaining = self.buffs[buff] ?? 0
      hasBuff ||= remaining > 0
      badge.hidden = remaining <= 0
      badge.classList.toggle('expiring', remaining > 0 && remaining <= BUFF_WARNING_MS)
      time.textContent = timeLabel(remaining)
      badge.setAttribute('aria-label', `${name} ${time.textContent}`)
    }
    element('buffs').hidden = !hasBuff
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
    if (this.quickbar[slot]?.control.getAttribute('aria-disabled') === 'false') this.send({ type: 'quickUse', slot })
  }

  feedback(text: string) {
    if (!this.shop.hidden) element('shop-feedback').textContent = text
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
    this.packKey = this.shopKey = ''
    this.shopClosing = false
    this.shop.hidden = true
    this.dialog.close()
    this.setPack(false)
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
    element('selection-title').textContent = title
    this.detail.hidden = !detail
    this.detail.textContent = detail
    this.choices.classList.toggle('slot-choices', grid)
    this.choices.replaceChildren(...options)
    if (!this.dialog.open) this.dialog.showModal()
    else this.dialog.querySelector('button')?.focus()
  }

  private chooseSlot(item: ConsumableId) {
    const slots = this.self?.quickbar ?? []
    this.showChoice('퀵바 등록', ITEMS[item].name, slots.map((present, slot) => {
      const key = QUICKBAR_KEYS[slot]
      const label = present === item ? '등록 해제' : present ? ITEMS[present].name : '빈 칸'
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
    for (const slot of ['weapon', 'armor'] as const) {
      const gear = self.gear.find(entry => entry.id === self.equipped[slot])
      element(`${slot}-name`).textContent = gear ? gearName(gear) : slot === 'weapon' ? '맨손' : '맨몸'
      element(`${slot}-power`).textContent = slot === 'weapon' ? `공격력 ${self.attack}` : `방어력 ${self.defense}`
    }
    element('pack-gold').textContent = String(self.gold)
    element('bag-space').textContent = `${self.bagSlots}/${BAG_SLOTS}`
    const rows = []
    for (const item of ITEM_IDS) {
      const count = self.inventory[item] ?? 0
      if (isGear(item) || !count) continue
      const spec = ITEMS[item]
      const use = button('사용', () => this.send({ type: 'use', item }), `${spec.name} 사용`)
      const bind = button('퀵바 등록', () => this.chooseSlot(item), `${spec.name} 퀵바 등록`)
      const row = itemRow(item, `${spec.name} × ${count}`, description(item), use, bind)
      row.draggable = true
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
      rows.push(itemRow(gear.item, gearName(gear), gearDescription(gear),
        button(action, () => this.send({ type: 'equip', gearId: gear.id }), `${gearName(gear)} ${action}`)))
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
    const key = this.shopTab === 'buy' ? 'buy' : JSON.stringify([self.inventory, self.gear, self.equipped])
    if (this.shopKey === key) return
    this.shopKey = key
    const rows = []
    for (const item of ITEM_IDS) {
      const spec = ITEMS[item]
      if (this.shopTab === 'buy' && spec.buy !== null) {
        rows.push(itemRow(item, spec.name, description(item),
          button(`${spec.buy} 금화`, () => this.send({ type: 'buy', item }), `${spec.name} 구매`)))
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
        rows.push(itemRow(gear.item, gearName(gear), gearDescription(gear), sell))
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
