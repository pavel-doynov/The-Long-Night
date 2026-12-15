import type { Actor } from './actor';

/** Numbers behind the warmth meter, from warmth.json. */
export interface WarmthDefs {
  max: number;
  /** Lost per second out in the cold. */
  drain: number;
  /** At or below this she's cold: slower, and hurt more by everything. */
  low: number;
  /** Share of normal speed while cold. */
  slow: number;
  /** Damage taken is multiplied by this while cold. */
  vulnerable: number;
  /** Damage each second once there's no warmth left. */
  frostbite: number;
  /** How far heat reaches (tiles) and how much warmth it gives per second. */
  heat: Record<'campfire' | 'lantern' | 'house', { radius: number; rate: number }>;
  /** Packs don't return within this distance of a lit lantern. */
  sanctuary: number;
}

/** Something that gives off heat. A point, or a building if it has a size. */
export interface HeatSource {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  rate: number;
}

/** Gear can slow the loss of warmth, but never stop it. */
const MAX_RETENTION = 75;

/** Warmth gained per second at a point: the strongest source counts, they don't add up. */
export function heatAt(sources: readonly HeatSource[], x: number, y: number): number {
  let best = 0;
  for (const s of sources) {
    if (s.rate <= best) continue;
    const dx = Math.max(s.x - x, 0, x - (s.x + s.w));
    const dy = Math.max(s.y - y, 0, y - (s.y + s.h));
    if (Math.hypot(dx, dy) <= s.radius) best = s.rate;
  }
  return best;
}

/** Warm or chill a player for one step. Returns frostbite damage now due, if any. */
export function tickWarmth(a: Actor, defs: WarmthDefs, heat: number, dt: number): number {
  a.warming = heat > 0;
  if (heat > 0) a.warmth = Math.min(defs.max, a.warmth + heat * dt);
  else a.warmth = Math.max(0, a.warmth - defs.drain * (1 - Math.min(MAX_RETENTION, a.stats.warmthRetention) / 100) * dt);
  a.cold = a.warmth <= defs.low;

  if (a.warmth > 0) {
    a.frostbite = 0;
    return 0;
  }
  a.frostbite += dt;
  if (a.frostbite < 1) return 0;
  a.frostbite -= 1;
  return defs.frostbite;
}
