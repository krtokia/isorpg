import { BAG_SLOTS, isGear, STACK_LIMIT } from '../../shared/src/content.js'
import type { Equipment, Gear, GearSlot, Inventory, ItemId } from '../../shared/src/content.js'

interface Bag {
  gear: Gear[]
  inventory: Inventory
  equipped: Equipment
  nextGearId: number
}

export function bagSlots(bag: Bag): number {
  return Object.keys(bag.inventory).length + bag.gear.length
}

export function canAddToBag(bag: Bag, item: ItemId, amount = 1): boolean {
  const count = bag.inventory[item] ?? 0
  return isGear(item) ? bagSlots(bag) + amount <= BAG_SLOTS
    : count + amount <= STACK_LIMIT && (count > 0 || bagSlots(bag) < BAG_SLOTS)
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

export function consume(bag: Bag, item: ItemId) {
  if (!bag.inventory[item]) return false
  if (--bag.inventory[item] === 0) delete bag.inventory[item]
  return true
}

export function equippedGear(bag: Bag, slot: GearSlot): Gear | null {
  return bag.gear.find(gear => gear.id === bag.equipped[slot]) ?? null
}

export function removeGear(bag: Bag, gear: Gear) {
  bag.gear.splice(bag.gear.indexOf(gear), 1)
  for (const slot of ['weapon', 'armor'] as const) {
    if (bag.equipped[slot] === gear.id) bag.equipped[slot] = null
  }
}
