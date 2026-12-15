import type { Actor } from '../sim/actor';
import type { CombatDefs } from '../sim/defs';
import { defaultSlot, SLOT_IDS, type SlotId } from '../sim/inventory';
import type { Item, ItemType, LootDefs } from '../sim/items';
import { STAT_IDS, statText, sumStats, type Stats } from '../sim/stats';

export interface TextLine {
  text: string;
  color: string;
  size: number;
  /** Extra space above, px. */
  gap?: number;
  italic?: boolean;
}

const PLAIN = '#e4e9f5';
const FAINT = '#98a3c0';
const MOD = '#9cbcff';
const GOOD = '#7fe08e';
const BAD = '#ff8d80';

const TYPE_NAMES: Record<ItemType, string> = {
  weapon: 'Staff',
  helm: 'Headwear',
  chest: 'Robe',
  gloves: 'Gloves',
  boots: 'Boots',
  amulet: 'Amulet',
  ring: 'Ring',
};

/** What an item is and does, as lines for a tooltip. */
export function describeItem(item: Item, loot: LootDefs): TextLine[] {
  const rarity = loot.rarities[item.rarity];
  const base = loot.bases[item.base].name;
  const lines: TextLine[] = [{ text: item.name, color: rarity.color, size: 17 }];
  const kind = item.name === base ? TYPE_NAMES[item.type] : `${base}  ·  ${TYPE_NAMES[item.type]}`;
  lines.push({ text: `${rarity.label}  ·  ${kind}`, color: FAINT, size: 12 });
  if (item.damage) lines.push({ text: `Adds ${item.damage[0]}–${item.damage[1]} damage to spells`, color: PLAIN, size: 14, gap: 6 });
  if (item.armor) lines.push({ text: `${item.armor} armor`, color: PLAIN, size: 14, gap: 6 });
  const mods = item.effect ? item.mods.slice(1) : item.mods;
  if (item.effect) lines.push({ text: item.effect, color: rarity.color, size: 14, gap: 6 });
  mods.forEach((m, i) => lines.push({ text: statText(m.stat, m.value), color: MOD, size: 14, gap: i === 0 ? 6 : 0 }));
  if (item.flavor) lines.push({ text: `“${item.flavor}”`, color: '#b8a98a', size: 12, gap: 8, italic: true });
  return lines;
}

export interface Comparison {
  slot: SlotId;
  worn: Item | undefined;
  lines: TextLine[];
}

/** What would change if the player put this item on. */
export function compareItem(player: Actor, item: Item): Comparison {
  const gear = player.inventory!.equipment;
  const slot = defaultSlot(player.inventory!, item.type);
  const before = sumStats(SLOT_IDS.map((s) => gear[s]));
  const after = sumStats(SLOT_IDS.map((s) => (s === slot ? item : gear[s])));
  return { slot, worn: gear[slot], lines: differences(before, after) };
}

function differences(before: Stats, after: Stats): TextLine[] {
  const out: TextLine[] = [];
  const push = (text: string, delta: number) => out.push({ text, color: delta > 0 ? GOOD : BAD, size: 13 });
  const weapon = (s: Stats) => (s.weaponMin + s.weaponMax) / 2;
  const dw = weapon(after) - weapon(before);
  if (dw !== 0) push(`${dw > 0 ? '+' : '−'}${Math.abs(dw)} average damage`, dw);
  for (const id of STAT_IDS) {
    const d = after[id] - before[id];
    if (d !== 0) push(statText(id, d), d);
  }
  return out.length > 0 ? out : [{ text: 'No difference', color: FAINT, size: 13 }];
}

/** The figures shown in the inventory window. */
export function summary(p: Actor, defs: CombatDefs): [label: string, value: string][] {
  const s = p.stats;
  const [lo, hi] = defs.skills.iceShard.damage;
  const k = 1 + s.damagePct / 100;
  const signed = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v)}%`;
  return [
    ['Shard damage', `${Math.round((lo + s.weaponMin + s.coldDamage) * k)}–${Math.round((hi + s.weaponMax + s.coldDamage) * k)}`],
    ['Health', String(p.maxHp)],
    ['Attack speed', signed(s.attackSpeed)],
    ['Mana', String(p.maxMana)],
    ['Armor', String(s.armor)],
    ['Move speed', signed(s.moveSpeed)],
  ];
}
