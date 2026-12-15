import { hasLineOfSight, planPath } from '../systems/pathfinding';
import type { Actor } from './actor';
import { face, halt } from './movement';
import type { World } from './world';

const WANDER_RADIUS = 2.5;
const WANDER_PACE = 0.35;
const REPATH_SECONDS = 0.25;
/** A strike still lands if the player has backed off by no more than this (tiles). */
const STRIKE_SLACK = 0.35;
/** Share of max health regained per second once it has given up the fight. */
const CALM_HEAL = 0.25;

/** Wake an enemy and everything in its pack. */
export function alertGroup(world: World, a: Actor): void {
  for (const b of world.actors.values()) {
    if (!b.ai || b.dead || b.ai.group !== a.ai!.group) continue;
    if (b.ai.mode === 'idle' || b.ai.mode === 'return') {
      b.ai.mode = 'chase';
      b.ai.repath = 0;
      b.pace = 1;
    }
  }
}

export function sendHome(a: Actor): void {
  const ai = a.ai!;
  ai.mode = 'return';
  ai.repath = 0;
  a.pace = 0.8;
}

function nearestPlayer(world: World, a: Actor): Actor | null {
  let best: Actor | null = null;
  let bestD = Infinity;
  for (const p of world.actors.values()) {
    if (p.kind !== 'player' || p.dead) continue;
    const d = Math.hypot(p.x - a.x, p.y - a.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** One step of an enemy's decisions. It only sets intentions; World moves it. */
export function think(world: World, a: Actor, dt: number): void {
  const ai = a.ai!;
  const def = world.defs.enemies[a.type];
  ai.attackCooldown = Math.max(0, ai.attackCooldown - dt);
  ai.repath -= dt;
  if (a.frozen > 0) {
    // Being frozen breaks a swing.
    if (ai.mode === 'windup') ai.mode = 'chase';
    halt(a);
    return;
  }

  const target = nearestPlayer(world, a);
  const dist = target ? Math.hypot(target.x - a.x, target.y - a.y) : Infinity;

  if (ai.mode === 'idle' || ai.mode === 'return') a.hp = Math.min(a.maxHp, a.hp + a.maxHp * CALM_HEAL * dt);

  switch (ai.mode) {
    case 'idle': {
      if (target && target.guard <= 0 && dist < def.aggroRange && hasLineOfSight(world.sight, a, target)) {
        alertGroup(world, a);
        world.emit({ type: 'alert', actorId: a.id });
        return;
      }
      ai.timer -= dt;
      if (ai.timer <= 0) {
        ai.timer = world.rng.range(2, 6);
        const angle = world.rng.range(0, Math.PI * 2);
        const r = world.rng.range(0.5, WANDER_RADIUS);
        a.pace = WANDER_PACE;
        a.path = planPath(world.grid, a, { x: ai.homeX + Math.cos(angle) * r, y: ai.homeY + Math.sin(angle) * r }, a.radius);
      }
      return;
    }

    case 'chase': {
      if (!target || dist > def.loseRange) {
        sendHome(a);
        return;
      }
      if (dist <= def.attack.range && hasLineOfSight(world.sight, a, target)) {
        halt(a);
        face(a, target.x, target.y);
        if (ai.attackCooldown <= 0) {
          ai.mode = 'windup';
          ai.timer = def.attack.windup;
          world.emit({ type: 'windup', actorId: a.id, seconds: def.attack.windup });
        }
        return;
      }
      if (ai.repath <= 0) {
        ai.repath = REPATH_SECONDS;
        a.path = planPath(world.grid, a, target, a.radius);
      }
      return;
    }

    case 'windup': {
      halt(a);
      ai.timer -= dt * (a.chill > 0 ? 0.7 : 1);
      if (ai.timer > 0) return;
      world.emit({ type: 'strike', actorId: a.id });
      if (target && dist <= def.attack.range + STRIKE_SLACK) {
        world.damage(target, world.roll(def.attack.damage), { knockback: 1.5, fromX: a.x, fromY: a.y });
      }
      ai.mode = 'recover';
      ai.timer = def.attack.recover;
      ai.attackCooldown = def.attack.cooldown * world.rng.range(0.85, 1.15);
      return;
    }

    case 'recover': {
      halt(a);
      ai.timer -= dt;
      if (ai.timer <= 0) ai.mode = 'chase';
      return;
    }

    case 'return': {
      if (Math.hypot(ai.homeX - a.x, ai.homeY - a.y) < 1) {
        ai.mode = 'idle';
        ai.timer = world.rng.range(1, 3);
        return;
      }
      if (ai.repath <= 0 || a.path.length === 0) {
        ai.repath = 2;
        a.path = planPath(world.grid, a, { x: ai.homeX, y: ai.homeY }, a.radius);
      }
      return;
    }
  }
}
