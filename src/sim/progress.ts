import type { PlayerDef } from './defs';

/** Experience needed to go from a level to the next one. Each level takes a little longer. */
export function xpToNext(def: PlayerDef, level: number): number {
  const [base, linear, square] = def.xpCurve;
  return base + linear * level + square * level * level;
}

/** What a kill is worth: less and less once she has outgrown that kind of enemy. */
export function xpFor(worth: number, foeLevel: number, playerLevel: number): number {
  const ahead = playerLevel - foeLevel - 2;
  return Math.max(1, Math.round(worth * Math.min(1, Math.max(0.1, 1 - ahead * 0.15))));
}
