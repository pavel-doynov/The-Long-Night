import type { Grid } from '../systems/grid';
import type { Actor } from './actor';
import { speedFactor } from './status';

/** Tiles/s² when speeding up. High, so starts stay snappy but not instant. */
const ACCEL = 32;
/** Tiles/s² when easing into the destination. */
const DECEL = 26;
/** Never crawl slower than this while a path remains, so arrival always finishes. */
const MIN_ARRIVE_SPEED = 0.9;
/** Share of speed kept when reversing direction outright. Gentle bends cost almost nothing. */
const TURN_KEEP = 0.25;
/** How fast knockback fades, per second. */
const KNOCK_FADE = 9;

export function halt(a: Actor): void {
  a.path = [];
  a.vel = 0;
  a.moving = false;
}

export function face(a: Actor, x: number, y: number): void {
  const d = Math.hypot(x - a.x, y - a.y);
  if (d < 1e-6) return;
  a.dirX = (x - a.x) / d;
  a.dirY = (y - a.y) / d;
}

/** Walk along the actor's path for one step. `pace` is an extra share of its speed. */
export function followPath(a: Actor, dt: number, pace = 1): void {
  const top = a.speed * a.pace * pace * speedFactor(a);
  if (a.path.length === 0 || top <= 0) {
    a.vel = 0;
    a.moving = false;
    return;
  }
  // Speed up toward top speed, and ease off so we arrive smoothly instead of stopping dead.
  let remaining = Math.hypot(a.path[0].x - a.x, a.path[0].y - a.y);
  for (let i = 1; i < a.path.length; i++) {
    remaining += Math.hypot(a.path[i].x - a.path[i - 1].x, a.path[i].y - a.path[i - 1].y);
  }
  // Sharp turns shed speed, which ACCEL then quickly wins back.
  const toX = a.path[0].x - a.x;
  const toY = a.path[0].y - a.y;
  const dist = Math.hypot(toX, toY);
  if (dist > 1e-6 && a.vel > 0) {
    const align = (toX * a.dirX + toY * a.dirY) / dist;
    a.vel *= TURN_KEEP + (1 - TURN_KEEP) * ((1 + align) / 2);
  }
  const arrive = Math.max(MIN_ARRIVE_SPEED, Math.sqrt(2 * DECEL * remaining));
  const target = Math.min(top, arrive);
  a.vel = a.vel < target ? Math.min(target, a.vel + ACCEL * dt) : target;

  let budget = a.vel * dt;
  let moved = false;
  while (budget > 1e-9 && a.path.length > 0) {
    const wp = a.path[0];
    const dx = wp.x - a.x;
    const dy = wp.y - a.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-9) {
      a.dirX = dx / d;
      a.dirY = dy / d;
    }
    if (d <= budget) {
      a.x = wp.x;
      a.y = wp.y;
      budget -= d;
      a.path.shift();
    } else {
      a.x += (dx / d) * budget;
      a.y += (dy / d) * budget;
      budget = 0;
    }
    moved = true;
  }
  if (a.path.length === 0) a.vel = 0;
  a.moving = moved;
}

/** Push an actor without letting it enter a blocked tile. It slides along walls. */
export function shove(grid: Grid, a: Actor, dx: number, dy: number): void {
  const r = a.radius * 0.8;
  if (dx !== 0 && grid.isWalkablePoint(a.x + dx + Math.sign(dx) * r, a.y)) a.x += dx;
  if (dy !== 0 && grid.isWalkablePoint(a.x, a.y + dy + Math.sign(dy) * r)) a.y += dy;
}

export function tickKnockback(grid: Grid, a: Actor, dt: number): void {
  if (a.knockX === 0 && a.knockY === 0) return;
  shove(grid, a, a.knockX * dt, a.knockY * dt);
  const k = Math.exp(-KNOCK_FADE * dt);
  a.knockX *= k;
  a.knockY *= k;
  if (Math.hypot(a.knockX, a.knockY) < 0.05) a.knockX = a.knockY = 0;
}

/** Keep bodies from stacking on one spot. Enemies give way; the player is never pushed. */
export function separate(grid: Grid, actors: readonly Actor[]): void {
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    if (a.dead) continue;
    for (let j = i + 1; j < actors.length; j++) {
      const b = actors[j];
      if (b.dead || (a.kind === 'player' && b.kind === 'player')) continue;
      const min = a.radius + b.radius;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= min) continue;
      let len = d;
      if (d < 1e-4) {
        // Exactly on top of each other: split them in a fixed direction, for determinism.
        dx = 1;
        dy = (a.id % 3) - 1;
        len = Math.hypot(dx, dy);
      }
      const push = Math.min(0.06, min - d);
      const ux = (dx / len) * push;
      const uy = (dy / len) * push;
      const aShare = a.kind === 'player' ? 0 : b.kind === 'player' ? 1 : b.mass / (a.mass + b.mass);
      shove(grid, a, -ux * aShare, -uy * aShare);
      shove(grid, b, ux * (1 - aShare), uy * (1 - aShare));
    }
  }
}
