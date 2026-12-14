import type { Grid } from '../systems/grid';
import { planPath, type Vec2 } from '../systems/pathfinding';
import { Rng } from './rng';

/** Fixed simulation step. The sim always advances in these steps, whatever the frame rate. */
export const SIM_DT = 1 / 60;

/**
 * Everything that changes the simulation comes in as a command. Input code (or, later,
 * a network peer) produces commands; only World.step applies them. This keeps the sim
 * deterministic and is what makes lockstep co-op possible later.
 */
export type Command =
  | { type: 'moveTo'; actorId: number; x: number; y: number }
  | { type: 'stop'; actorId: number };

export interface Actor {
  id: number;
  kind: 'player';
  x: number;
  y: number;
  /** Position at the start of the last step, for render interpolation. */
  prevX: number;
  prevY: number;
  radius: number;
  /** Tiles per second. */
  speed: number;
  path: Vec2[];
  moving: boolean;
  /** Last movement direction in world space (unit vector). */
  dirX: number;
  dirY: number;
}

export class World {
  tick = 0;
  readonly actors = new Map<number, Actor>();
  readonly rng: Rng;
  private nextId = 1;
  private queue: Command[] = [];

  constructor(
    readonly grid: Grid,
    seed: number,
  ) {
    this.rng = new Rng(seed);
  }

  addPlayer(x: number, y: number): Actor {
    const actor: Actor = {
      id: this.nextId++,
      kind: 'player',
      x,
      y,
      prevX: x,
      prevY: y,
      radius: 0.3,
      speed: 4.2,
      path: [],
      moving: false,
      dirX: 1,
      dirY: 1,
    };
    this.actors.set(actor.id, actor);
    return actor;
  }

  /** Queue a command; it takes effect at the next step. */
  enqueue(cmd: Command): void {
    this.queue.push(cmd);
  }

  /** Teleport an actor (respawn, waypoints, level transitions). */
  place(actor: Actor, x: number, y: number): void {
    actor.x = actor.prevX = x;
    actor.y = actor.prevY = y;
    actor.path = [];
    actor.moving = false;
  }

  step(): void {
    const cmds = this.queue;
    this.queue = [];
    for (const cmd of cmds) this.apply(cmd);

    for (const a of this.actors.values()) {
      a.prevX = a.x;
      a.prevY = a.y;
      this.move(a);
    }
    this.tick++;
  }

  private apply(cmd: Command): void {
    const a = this.actors.get(cmd.actorId);
    if (!a) return;
    switch (cmd.type) {
      case 'moveTo':
        a.path = planPath(this.grid, a, { x: cmd.x, y: cmd.y }, a.radius);
        break;
      case 'stop':
        a.path = [];
        break;
    }
  }

  private move(a: Actor): void {
    let budget = a.speed * SIM_DT;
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
    a.moving = moved;
  }
}
