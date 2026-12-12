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

export function addToBag(bag: Bag, item: ItemId, amount = 1): boolean {
  const count = bag.inventory[item] ?? 0
  if (isGear(item)) {
    if (bagSlots(bag) + amount > BAG_SLOTS) return false
    for (let copy = 0; copy < amount; copy++) bag.gear.push({ id: bag.nextGearId++, item, level: 0 })
  } else {
    if (count + amount > STACK_LIMIT || (!count && bagSlots(bag) >= BAG_SLOTS)) return false
    bag.inventory[item] = count + amount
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
