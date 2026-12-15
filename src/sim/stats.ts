import type { Item } from './items';

/** Everything gear can change. Names ending in Pct, and those marked below, are percentages. */
export const STAT_IDS = [
  'damagePct',
  'coldDamage',
  'attackSpeed',
  'chillChance',
  'armor',
  'maxHp',
  'maxMana',
  'hpRegen',
  'manaRegen',
  'moveSpeed',
  'warmthRetention',
  'lightRadius',
  'coinFind',
  'lifeOnKill',
  'extraShards',
  'pierce',
  'frozenDamage',
  'novaCooldown',
] as const;
export type StatId = (typeof STAT_IDS)[number];

export interface Stats extends Record<StatId, number> {
  /** Damage the weapon adds to every spell hit. */
  weaponMin: number;
  weaponMax: number;
}

/** How each stat reads on an item. `#` is the number. */
const STAT_TEXT: Record<StatId, string> = {
  damagePct: '#% damage',
  coldDamage: '# cold damage',
  attackSpeed: '#% attack speed',
  chillChance: '#% chance of double chill',
  armor: '# armor',
  maxHp: '# health',
  maxMana: '# mana',
  hpRegen: '# health per second',
  manaRegen: '#% mana regeneration',
  moveSpeed: '#% movement speed',
  warmthRetention: '#% slower to lose warmth',
  lightRadius: '#% light radius',
  coinFind: '#% more coins',
  lifeOnKill: '# health per kill',
  extraShards: '# extra ice shards',
  pierce: '# enemies pierced by Ice Shard',
  frozenDamage: '#% damage to frozen enemies',
  novaCooldown: '#% shorter Frost Nova cooldown',
};

export function statText(stat: StatId, value: number): string {
  return STAT_TEXT[stat].replace('#', `${value < 0 ? '−' : '+'}${Math.abs(value)}`);
}

export function emptyStats(): Stats {
  const s = { weaponMin: 0, weaponMax: 0 } as Stats;
  for (const id of STAT_IDS) s[id] = 0;
  return s;
}

/** Add up everything worn. */
export function sumStats(items: Iterable<Item | undefined>): Stats {
  const s = emptyStats();
  for (const item of items) {
    if (!item) continue;
    s.weaponMin += item.damage?.[0] ?? 0;
    s.weaponMax += item.damage?.[1] ?? 0;
    s.armor += item.armor ?? 0;
    for (const m of item.mods) s[m.stat] += m.value;
  }
  return s;
}

/** Share of a hit that gets through armor. Each point helps, but never blocks everything. */
export function armorFactor(armor: number): number {
  return 60 / (60 + Math.max(0, armor));
}
