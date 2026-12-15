import type { Rng } from './rng';
import type { StatId } from './stats';

export const RARITIES = ['common', 'magic', 'rare', 'legendary'] as const;
export type Rarity = (typeof RARITIES)[number];
export type ItemType = 'weapon' | 'helm' | 'chest' | 'gloves' | 'boots' | 'amulet' | 'ring';
type Range = [min: number, max: number];

export interface BaseDef {
  name: string;
  type: ItemType;
  /** Lowest item level it can drop at. */
  level: number;
  /** Bag cells it takes up. */
  size: [w: number, h: number];
  damage?: Range;
  /** Rolled once per item. */
  armor?: Range;
  implicit?: { stat: StatId; range: Range };
  weight: number;
}

export interface AffixDef {
  kind: 'prefix' | 'suffix';
  name: string;
  stat: StatId;
  range: Range;
  types: ItemType[];
  weight: number;
}

export interface LegendaryDef {
  name: string;
  base: string;
  level: number;
  /** What makes it special, in words. The first mod carries it out. */
  effect: string;
  flavor: string;
  mods: { stat: StatId; range: Range }[];
}

export interface DropTable {
  presentChance: number;
  coinChance: number;
  coins: Range;
  /** How many presents drop at once, and the least the first one, and the others, can be. */
  presents?: number;
  atLeast?: Rarity;
  othersAtLeast?: Rarity;
}

export interface LootDefs {
  bases: Record<string, BaseDef>;
  affixes: Record<string, AffixDef>;
  rarities: Record<Rarity, { label: string; color: string; weight: number; affixes: Range }>;
  legendaries: Record<string, LegendaryDef>;
  rareNames: { first: string[]; last: Record<ItemType, string[]> };
  /** Keyed by enemy type. */
  tables: Record<string, DropTable>;
  /** Bases the player starts out wearing. */
  starter: string[];
}

export interface ItemMod {
  stat: StatId;
  value: number;
}

export interface Item {
  id: number;
  /** Key into the base item data. */
  base: string;
  type: ItemType;
  name: string;
  rarity: Rarity;
  level: number;
  w: number;
  h: number;
  damage?: Range;
  armor?: number;
  mods: ItemMod[];
  /** Legendaries: what the first mod does, in words, and a line of story. */
  effect?: string;
  flavor?: string;
}

/** How much stronger rolls get per item level. */
const LEVEL_GROWTH = 0.12;

function pickWeighted<T>(rng: Rng, entries: readonly T[], weight: (e: T) => number): T {
  const total = entries.reduce((s, e) => s + weight(e), 0);
  let roll = rng.next() * total;
  for (const e of entries) {
    roll -= weight(e);
    if (roll < 0) return e;
  }
  return entries[entries.length - 1];
}

export function rollRarity(rng: Rng, defs: LootDefs, atLeast: Rarity = 'common'): Rarity {
  const pool = RARITIES.slice(RARITIES.indexOf(atLeast));
  return pickWeighted(rng, pool, (r) => defs.rarities[r].weight);
}

export interface RollOptions {
  id: number;
  level: number;
  rarity?: Rarity;
  type?: ItemType;
}

/** Roll a random item. The same rng state always gives the same item. */
export function rollItem(rng: Rng, defs: LootDefs, opts: RollOptions): Item {
  let rarity = opts.rarity ?? rollRarity(rng, defs);

  if (rarity === 'legendary') {
    const pool = Object.values(defs.legendaries).filter(
      (l) => l.level <= opts.level && (!opts.type || defs.bases[l.base].type === opts.type),
    );
    if (pool.length > 0) {
      const l = rng.pick(pool);
      const item = plainItem(rng, defs, l.base, opts);
      item.rarity = 'legendary';
      item.name = l.name;
      item.effect = l.effect;
      item.flavor = l.flavor;
      // A legendary's own mods replace the base's small built-in bonus.
      item.mods = l.mods.map((m) => ({ stat: m.stat, value: rng.int(m.range[0], m.range[1]) }));
      return item;
    }
    rarity = 'rare';
  }

  const bases = Object.keys(defs.bases).filter((k) => {
    const b = defs.bases[k];
    return b.level <= opts.level && (!opts.type || b.type === opts.type);
  });
  if (bases.length === 0) throw new Error(`No base item for level ${opts.level}`);
  const item = plainItem(rng, defs, pickWeighted(rng, bases, (k) => defs.bases[k].weight), opts);
  item.rarity = rarity;

  const [min, max] = defs.rarities[rarity].affixes;
  const chosen = pickAffixes(rng, defs, item.type, rng.int(min, max), rarity === 'magic' ? 1 : 3);
  for (const a of chosen) item.mods.push({ stat: a.stat, value: scaled(rng, a.range, opts.level) });

  if (rarity === 'magic') {
    const prefix = chosen.find((a) => a.kind === 'prefix');
    const suffix = chosen.find((a) => a.kind === 'suffix');
    item.name = [prefix?.name, item.name, suffix?.name].filter(Boolean).join(' ');
  } else if (rarity === 'rare') {
    item.name = `${rng.pick(defs.rareNames.first)} ${rng.pick(defs.rareNames.last[item.type])}`;
  }
  return item;
}

/** An item with nothing but what its base gives. */
export function plainItem(rng: Rng, defs: LootDefs, base: string, opts: { id: number; level: number }): Item {
  const b = defs.bases[base];
  if (!b) throw new Error(`Unknown base item "${base}"`);
  const item: Item = {
    id: opts.id,
    base,
    type: b.type,
    name: b.name,
    rarity: 'common',
    level: opts.level,
    w: b.size[0],
    h: b.size[1],
    mods: [],
  };
  if (b.damage) item.damage = [...b.damage];
  if (b.armor) item.armor = rng.int(b.armor[0], b.armor[1]);
  if (b.implicit) item.mods.push({ stat: b.implicit.stat, value: rng.int(b.implicit.range[0], b.implicit.range[1]) });
  return item;
}

function scaled(rng: Rng, range: Range, level: number): number {
  return Math.max(1, Math.round(rng.range(range[0], range[1]) * (1 + LEVEL_GROWTH * (level - 1))));
}

function pickAffixes(rng: Rng, defs: LootDefs, type: ItemType, count: number, maxPerKind: number): AffixDef[] {
  const chosen: AffixDef[] = [];
  let pool = Object.values(defs.affixes).filter((a) => a.types.includes(type));
  while (chosen.length < count && pool.length > 0) {
    const a = pickWeighted(rng, pool, (p) => p.weight);
    chosen.push(a);
    const full = chosen.filter((c) => c.kind === a.kind).length >= maxPerKind;
    pool = pool.filter((p) => p !== a && !(full && p.kind === a.kind));
  }
  return chosen;
}
