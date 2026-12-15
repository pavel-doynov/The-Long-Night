import type { Item, ItemType } from './items';

export const BAG_W = 10;
export const BAG_H = 4;

export const SLOT_IDS = ['weapon', 'helm', 'chest', 'gloves', 'boots', 'amulet', 'ring1', 'ring2'] as const;
export type SlotId = (typeof SLOT_IDS)[number];

export interface BagEntry {
  item: Item;
  x: number;
  y: number;
}

/** Plain data, so it can go straight into a save file. */
export interface Inventory {
  bag: BagEntry[];
  equipment: Partial<Record<SlotId, Item>>;
  coins: number;
  /** Goes up with every change, so the window knows when to redraw. */
  version: number;
}

export type Destination = { kind: 'bag'; x: number; y: number } | { kind: 'slot'; slot: SlotId } | { kind: 'ground' };
type Source = { kind: 'bag'; x: number; y: number } | { kind: 'slot'; slot: SlotId };

export function createInventory(): Inventory {
  return { bag: [], equipment: {}, coins: 0, version: 0 };
}

export function slotAccepts(slot: SlotId, type: ItemType): boolean {
  return slot === type || (type === 'ring' && (slot === 'ring1' || slot === 'ring2'));
}

/** Where an item goes when equipped without choosing: a free ring finger first, then the left one. */
export function defaultSlot(inv: Inventory, type: ItemType): SlotId {
  if (type !== 'ring') return type;
  return inv.equipment.ring1 && !inv.equipment.ring2 ? 'ring2' : 'ring1';
}

export function findItem(inv: Inventory, id: number): { item: Item; at: Source } | null {
  const e = inv.bag.find((b) => b.item.id === id);
  if (e) return { item: e.item, at: { kind: 'bag', x: e.x, y: e.y } };
  for (const slot of SLOT_IDS) {
    const item = inv.equipment[slot];
    if (item?.id === id) return { item, at: { kind: 'slot', slot } };
  }
  return null;
}

/** Bag entries that an item placed at (x, y) would cover. */
function covered(inv: Inventory, item: Item, x: number, y: number): BagEntry[] {
  return inv.bag.filter(
    (e) => e.item.id !== item.id && x < e.x + e.item.w && e.x < x + item.w && y < e.y + e.item.h && e.y < y + item.h,
  );
}

const inBag = (item: Item, x: number, y: number) => x >= 0 && y >= 0 && x + item.w <= BAG_W && y + item.h <= BAG_H;

/** First free spot, filling column by column so tall items pack well. */
function findSpace(inv: Inventory, item: Item): { x: number; y: number } | null {
  for (let x = 0; x < BAG_W; x++) {
    for (let y = 0; y < BAG_H; y++) if (inBag(item, x, y) && covered(inv, item, x, y).length === 0) return { x, y };
  }
  return null;
}

export function addToBag(inv: Inventory, item: Item): boolean {
  const spot = findSpace(inv, item);
  if (!spot) return false;
  inv.bag.push({ item, ...spot });
  inv.version++;
  return true;
}

/** Whether a move would work, without doing it. */
export function canMove(inv: Inventory, id: number, to: Destination): boolean {
  return moveItem({ ...inv, bag: [...inv.bag], equipment: { ...inv.equipment } }, id, to).ok;
}

/**
 * Move an item to a bag cell, an equipment slot or the ground. An item already there trades
 * places, going where the first one came from or to any free spot. If that can't be done,
 * nothing changes. Returns the item to put on the ground, if that was the destination.
 */
export function moveItem(inv: Inventory, id: number, to: Destination): { ok: boolean; dropped?: Item } {
  const found = findItem(inv, id);
  if (!found) return { ok: false };
  const { item, at } = found;
  const before = { bag: inv.bag, equipment: inv.equipment };
  const undo = () => {
    inv.bag = before.bag;
    inv.equipment = before.equipment;
    return { ok: false };
  };
  inv.bag = inv.bag.filter((e) => e.item.id !== id);
  inv.equipment = { ...inv.equipment };
  if (at.kind === 'slot') delete inv.equipment[at.slot];

  let displaced: Item | undefined;
  if (to.kind === 'ground') {
    inv.version++;
    return { ok: true, dropped: item };
  }
  if (to.kind === 'slot') {
    if (!slotAccepts(to.slot, item.type)) return undo();
    displaced = inv.equipment[to.slot];
    inv.equipment[to.slot] = item;
  } else {
    if (!inBag(item, to.x, to.y)) return undo();
    const hit = covered(inv, item, to.x, to.y);
    if (hit.length > 1) return undo();
    displaced = hit[0]?.item;
    inv.bag = inv.bag.filter((e) => e !== hit[0]);
    inv.bag.push({ item, x: to.x, y: to.y });
  }

  if (displaced) {
    if (at.kind === 'slot' && slotAccepts(at.slot, displaced.type)) inv.equipment[at.slot] = displaced;
    else if (at.kind === 'bag' && inBag(displaced, at.x, at.y) && covered(inv, displaced, at.x, at.y).length === 0) {
      inv.bag.push({ item: displaced, x: at.x, y: at.y });
    } else {
      const spot = findSpace(inv, displaced);
      if (!spot) return undo();
      inv.bag.push({ item: displaced, ...spot });
    }
  }
  inv.version++;
  return { ok: true };
}
