/** Stateless hash of a grid cell to [0, 1). For visual variety that must not depend on draw order. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1], about one bump per unit. */
export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const tx = ease(x - xi);
  const ty = ease(y - yi);
  const top = hash2(xi, yi, seed) * (1 - tx) + hash2(xi + 1, yi, seed) * tx;
  const bottom = hash2(xi, yi + 1, seed) * (1 - tx) + hash2(xi + 1, yi + 1, seed) * tx;
  return top * (1 - ty) + bottom * ty;
}

/**
 * Seedable random-number generator (mulberry32).
 * Everything in the simulation that needs randomness must use this, never Math.random,
 * so runs can be reproduced from a seed (bug repro, and lockstep co-op later).
 */
export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0;
  }

  /** Float in [0, 1). */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Integer in [min, max] (both inclusive). */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick on empty array');
    return items[Math.floor(this.next() * items.length)];
  }

  /** Internal state, for saving and restoring. */
  get state(): number {
    return this.s;
  }

  set state(value: number) {
    this.s = value >>> 0;
  }
}
