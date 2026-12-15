import type { Actor } from './actor';

/** Stacks of chill that freeze a target solid. */
export const FREEZE_STACKS = 6;
const CHILL_SECONDS = 3;
const FREEZE_SECONDS = 1.6;

/** Share of normal speed left after chill and freezing. */
export function speedFactor(a: Actor): number {
  if (a.frozen > 0) return 0;
  if (a.boss) return a.chill > 0 ? 0.85 : 1;
  const slowed = a.slowed > 0 ? 0.62 : 1;
  return (a.chill > 0 ? Math.max(0.4, 0.8 - a.chill * 0.1) : 1) * slowed;
}

/** Add chill stacks. Returns true if this froze the target. */
export function applyChill(a: Actor, stacks: number): boolean {
  if (stacks <= 0 || a.frozen > 0) return false;
  a.chill += stacks;
  a.chillTime = CHILL_SECONDS;
  // Bosses only ever slow down a little.
  if (a.boss) {
    a.chill = 1;
    return false;
  }
  if (a.chill < FREEZE_STACKS) return false;
  a.chill = 0;
  a.chillTime = 0;
  a.frozen = FREEZE_SECONDS;
  return true;
}

export function tickStatus(a: Actor, dt: number): void {
  a.frozen = Math.max(0, a.frozen - dt);
  a.slowed = Math.max(0, a.slowed - dt);
  if (a.chillTime > 0) {
    a.chillTime -= dt;
    if (a.chillTime <= 0) {
      a.chill = 0;
      a.chillTime = 0;
    }
  }
}
