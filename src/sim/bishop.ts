import { hasLineOfSight, nearestWalkable, planPath } from '../systems/pathfinding';
import type { Actor } from './actor';
import { goHome, idle, sendHome } from './ai';
import { face, halt } from './movement';
import type { World } from './world';

/** The Coal Bishop's moves, from bishop.json. */
export interface BishopDefs {
  minion: string;
  maxMinions: number;
  /** Share of health at which he flies into a rage. */
  rageBelow: number;
  rageHaste: number;
  /** He hangs back at about this distance (tiles) between attacks. */
  keepDistance: number;
  /** A fan of burning coal. */
  volley: { windup: number; recover: number; cooldown: number; count: number; rageCount: number; spread: number; damage: [number, number]; speed: number; radius: number; range: number };
  /** Coal Imps crawl out of the floor. */
  summon: { windup: number; recover: number; cooldown: number; count: [number, number] };
  /** Rage only: lines of fire race along the floor. */
  wave: { windup: number; recover: number; cooldown: number; count: number; spread: number; damage: [number, number]; speed: number; radius: number; range: number };
}

export type BishopMove = 'bash' | 'volley' | 'summon' | 'wave';

const RAGE_PAUSE = 1.3;

/** One step of the boss's decisions. `dt` already includes his haste. */
export function thinkBishop(world: World, a: Actor, target: Actor | null, dist: number, dt: number): void {
  const ai = a.ai!;
  const def = world.defs.enemies[a.type];
  const b = world.defs.bishop;
  for (const k of Object.keys(ai.cooldowns)) ai.cooldowns[k] = Math.max(0, ai.cooldowns[k] - dt);

  if (ai.mode === 'idle') {
    ai.awake = false;
    idle(world, a, target, dist, dt);
    return;
  }
  if (ai.mode === 'return') {
    ai.awake = false;
    ai.enraged = false;
    a.haste = 1;
    goHome(world, a);
    return;
  }
  if (!ai.awake) {
    ai.awake = true;
    ai.cooldowns = { bash: 0, volley: 0.8, summon: 4, wave: 2 };
    world.emit({ type: 'bossWake', actorId: a.id });
  }
  if (!target || dist > def.loseRange) {
    sendHome(a);
    return;
  }

  if (!ai.enraged && a.hp < a.maxHp * b.rageBelow) {
    // The rage interrupts whatever he was doing, and gives you a moment to brace.
    ai.enraged = true;
    a.haste = b.rageHaste;
    halt(a);
    ai.mode = 'recover';
    ai.timer = RAGE_PAUSE * a.haste;
    ai.cooldowns.wave = 0;
    world.emit({ type: 'bossRage', actorId: a.id });
    return;
  }

  const start = (move: BishopMove, windup: number) => {
    halt(a);
    face(a, target.x, target.y);
    ai.mode = 'windup';
    ai.move = move;
    ai.timer = windup;
    world.emit({ type: 'windup', actorId: a.id, seconds: windup / a.haste, move });
  };

  switch (ai.mode) {
    case 'chase': {
      const ready = (m: BishopMove) => (ai.cooldowns[m] ?? 0) <= 0;
      const sees = hasLineOfSight(world.sight, a, target);
      if (dist < def.attack.range && ready('bash')) return start('bash', def.attack.windup);
      if (ai.enraged && sees && ready('wave')) return start('wave', b.wave.windup);
      if (sees && ready('summon') && minions(world, a) < b.maxMinions) return start('summon', b.summon.windup);
      if (sees && ready('volley')) return start('volley', b.volley.windup);
      if (dist > b.keepDistance || !sees) {
        if (ai.repath <= 0) {
          ai.repath = 0.3;
          a.path = planPath(world.grid, a, target, a.radius);
        }
      } else {
        halt(a);
        face(a, target.x, target.y);
      }
      return;
    }

    case 'windup': {
      halt(a);
      ai.timer -= dt;
      if (ai.timer > 0) return;
      const move = ai.move as BishopMove;
      world.emit({ type: 'strike', actorId: a.id, move });
      let recover = def.attack.recover;
      let cooldown = def.attack.cooldown;
      if (move === 'bash') {
        if (dist < def.attack.range + 0.4) world.damage(target, world.roll(def.attack.damage) * a.power, { knockback: 8, fromX: a.x, fromY: a.y });
      } else if (move === 'volley') {
        // Aimed when thrown, so sidestepping during the windup isn't enough: keep moving.
        face(a, target.x, target.y);
        fan(a, ai.enraged ? b.volley.rageCount : b.volley.count, b.volley.spread, (x, y) =>
          world.shoot(a, { ...b.volley, kind: 'coal' }, b.volley.damage, x, y),
        );
        ({ recover, cooldown } = b.volley);
      } else if (move === 'wave') {
        // These follow the direction he faced at the start, so reading the windup pays off.
        fan(a, b.wave.count, b.wave.spread, (x, y) => world.shoot(a, { ...b.wave, kind: 'wave' }, b.wave.damage, x, y));
        ({ recover, cooldown } = b.wave);
      } else {
        const n = Math.min(world.roll(b.summon.count), b.maxMinions - minions(world, a));
        for (let i = 0; i < n; i++) {
          const angle = world.rng.range(0, Math.PI * 2);
          const at = nearestWalkable(world.grid, Math.floor(a.x + Math.cos(angle) * 2), Math.floor(a.y + Math.sin(angle) * 2));
          if (!at) continue;
          const imp = world.addEnemy(b.minion, at.x + 0.5, at.y + 0.5, ai.group);
          imp.summoned = true;
          imp.ai!.mode = 'chase';
          world.emit({ type: 'summon', actorId: imp.id, x: imp.x, y: imp.y });
        }
        ({ recover, cooldown } = b.summon);
      }
      ai.cooldowns[move] = cooldown;
      ai.mode = 'recover';
      ai.timer = recover;
      return;
    }

    case 'recover': {
      halt(a);
      ai.timer -= dt;
      if (ai.timer <= 0) ai.mode = 'chase';
      return;
    }
  }
}

function minions(world: World, a: Actor): number {
  let n = 0;
  for (const b of world.actors.values()) if (b !== a && b.ai?.group === a.ai!.group) n++;
  return n;
}

/** Call back with `count` directions spread evenly across `spread` radians around where he faces. */
function fan(a: Actor, count: number, spread: number, each: (dirX: number, dirY: number) => void): void {
  const middle = Math.atan2(a.dirY, a.dirX);
  for (let i = 0; i < count; i++) {
    const angle = middle + (count > 1 ? i / (count - 1) - 0.5 : 0) * spread;
    each(Math.cos(angle), Math.sin(angle));
  }
}
