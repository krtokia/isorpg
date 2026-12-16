import { BAG_SLOTS, gearSpec, GEAR_SLOTS, isGear, STACK_LIMIT } from '../../shared/src/content.js'
import type { Equipment, Gear, GearSlot, Inventory, ItemId } from '../../shared/src/content.js'

interface Bag {
  gear: Gear[]
  inventory: Inventory
  equipped: Equipment
  nextGearId: number
}

export function bagCapacity(bag: Bag) {
  const belt = equippedGear(bag, 'belt')
  return BAG_SLOTS + (belt ? gearSpec(belt.item).bagBonus ?? 0 : 0)
}

// 착용 중인 장비는 가방 칸을 차지하지 않는다.
export function bagSlots(bag: Bag): number {
  const worn = new Set(Object.values(bag.equipped).filter(id => id !== null))
  return Object.keys(bag.inventory).length + bag.gear.filter(gear => !worn.has(gear.id)).length
}

export function canAddToBag(bag: Bag, item: ItemId, amount = 1): boolean {
  const count = bag.inventory[item] ?? 0
  return isGear(item) ? bagSlots(bag) + amount <= bagCapacity(bag)
    : count + amount <= STACK_LIMIT && (count > 0 || bagSlots(bag) < bagCapacity(bag))
}

export function addToBag(bag: Bag, item: ItemId, amount = 1): boolean {
  if (!canAddToBag(bag, item, amount)) return false
  if (isGear(item)) {
    for (let copy = 0; copy < amount; copy++) bag.gear.push({ id: bag.nextGearId++, item, level: 0 })
  } else {
    bag.inventory[item] = (bag.inventory[item] ?? 0) + amount
  }
  return true
}

export function consume(bag: Bag, item: ItemId, count = 1) {
  const held = bag.inventory[item] ?? 0
  if (held < count) return false
  bag.inventory[item] = held - count
  if (!bag.inventory[item]) delete bag.inventory[item]
  return true
}

export function equippedGear(bag: Bag, slot: GearSlot): Gear | null {
  return bag.gear.find(gear => gear.id === bag.equipped[slot]) ?? null
}

export function wearsGoldEarring(bag: Bag): boolean {
  return equippedGear(bag, 'earring')?.item === 'gold_earring' || equippedGear(bag, 'earringRight')?.item === 'gold_earring'
}

export function removeGear(bag: Bag, gear: Gear) {
  bag.gear.splice(bag.gear.indexOf(gear), 1)
  for (const slot of GEAR_SLOTS) {
    if (bag.equipped[slot] === gear.id) bag.equipped[slot] = null
  }
}
