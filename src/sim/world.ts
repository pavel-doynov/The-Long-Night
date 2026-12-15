import type { Grid } from '../systems/grid';
import { hasLineOfSight, nearestWalkable, planPath } from '../systems/pathfinding';
import { createActor, type Actor } from './actor';
import { alertGroup, sendHome, think } from './ai';
import type { CombatDefs, SkillDef, SkillId, SpawnGroup } from './defs';
import { face, followPath, halt, separate, tickKnockback } from './movement';
import { Rng } from './rng';
import { applyChill, tickStatus } from './status';

export type { Actor } from './actor';

/** Fixed simulation step. The sim always advances in these steps, whatever the frame rate. */
export const SIM_DT = 1 / 60;
/** A dead pack comes back after this long, if no player is near enough to see it happen. */
const PACK_RESPAWN_SECONDS = 75;
const PACK_RESPAWN_DISTANCE = 17;
/** Ticks between route updates while walking into range of a target. */
const APPROACH_REPATH_TICKS = 9;
/** Share of a shard's reach at which she stops walking and throws. */
const COMFORT_RANGE = 0.85;

/**
 * Everything that changes the simulation comes in as a command. Input code (or, later,
 * a network peer) produces commands; only World.step applies them. This keeps the sim
 * deterministic and is what makes lockstep co-op possible later.
 */
export type Command =
  | { type: 'moveTo'; actorId: number; x: number; y: number }
  | { type: 'stop'; actorId: number }
  /** Walk into range of an enemy if needed, then throw one shard at it. */
  | { type: 'attack'; actorId: number; targetId: number }
  /** Use a skill toward a point, standing still. */
  | { type: 'cast'; actorId: number; skill: SkillId; x: number; y: number }
  /** Rise at the last lantern after dying. */
  | { type: 'respawn'; actorId: number };

/** What happened during a step, for graphics and sound. The sim never reads these back. */
export type SimEvent =
  | { type: 'castStart'; actorId: number; skill: SkillId }
  | { type: 'shardHit'; x: number; y: number; dirX: number; dirY: number }
  | { type: 'nova'; x: number; y: number; range: number; speed: number }
  | { type: 'hit'; actorId: number; amount: number; x: number; y: number }
  | { type: 'freeze'; actorId: number }
  | { type: 'death'; actorId: number; kind: Actor['kind']; x: number; y: number }
  | { type: 'alert'; actorId: number }
  | { type: 'windup'; actorId: number; seconds: number }
  | { type: 'strike'; actorId: number }
  | { type: 'noMana'; actorId: number }
  | { type: 'respawn'; actorId: number };

export interface Projectile {
  id: number;
  skill: SkillId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  dirX: number;
  dirY: number;
  /** Tiles left to fly. */
  left: number;
}

interface NovaRing {
  skill: SkillId;
  x: number;
  y: number;
  r: number;
  hit: Set<number>;
}

interface Pack {
  spawn: SpawnGroup;
  group: number;
  alive: number;
  /** Seconds since the last of them died. */
  empty: number;
}

export interface WorldOptions {
  defs: CombatDefs;
  /** What blocks sight and projectiles. Defaults to the walkability grid. */
  sight?: Grid;
}

export class World {
  tick = 0;
  readonly actors = new Map<number, Actor>();
  readonly projectiles = new Map<number, Projectile>();
  readonly rng: Rng;
  readonly defs: CombatDefs;
  readonly sight: Grid;
  /** Where players rise after dying: beside the last lantern they lit. */
  respawnPoint = { x: 0, y: 0 };
  private nextId = 1;
  private queue: Command[] = [];
  private events: SimEvent[] = [];
  private novas: NovaRing[] = [];
  private readonly packs: Pack[] = [];

  constructor(
    readonly grid: Grid,
    seed: number,
    options: WorldOptions,
  ) {
    this.rng = new Rng(seed);
    this.defs = options.defs;
    this.sight = options.sight ?? grid;
  }

  addPlayer(x: number, y: number): Actor {
    const d = this.defs.player;
    const actor = createActor({
      id: this.nextId++,
      kind: 'player',
      type: 'player',
      name: d.name,
      x,
      y,
      radius: d.radius,
      speed: d.speed,
      hp: d.hp,
      mana: d.mana,
      maxMana: d.mana,
    });
    this.actors.set(actor.id, actor);
    this.respawnPoint = { x, y };
    return actor;
  }

  /** Without a group the enemy is on its own. */
  addEnemy(type: string, x: number, y: number, group?: number): Actor {
    const d = this.defs.enemies[type];
    if (!d) throw new Error(`Unknown enemy "${type}"`);
    const id = this.nextId++;
    const angle = this.rng.range(0, Math.PI * 2);
    const actor = createActor({
      id,
      kind: 'enemy',
      type,
      name: d.name,
      x,
      y,
      radius: d.radius,
      speed: d.speed,
      mass: d.mass,
      hp: d.hp,
      dirX: Math.cos(angle),
      dirY: Math.sin(angle),
      ai: {
        mode: 'idle',
        timer: this.rng.range(0.5, 4),
        attackCooldown: this.rng.range(0, 0.5),
        repath: 0,
        homeX: x,
        homeY: y,
        group: group ?? -id,
      },
    });
    this.actors.set(actor.id, actor);
    return actor;
  }

  /** Register packs of enemies. They respawn some time after being wiped out. */
  addPacks(spawns: readonly SpawnGroup[]): void {
    for (const spawn of spawns) {
      const pack: Pack = { spawn, group: this.packs.length + 1, alive: 0, empty: 0 };
      this.packs.push(pack);
      this.spawnPack(pack);
    }
  }

  /** Queue a command; it takes effect at the next step. */
  enqueue(cmd: Command): void {
    this.queue.push(cmd);
  }

  emit(e: SimEvent): void {
    this.events.push(e);
  }

  /** Take everything that happened since the last call. */
  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Teleport an actor (respawn, waypoints, level transitions). */
  place(actor: Actor, x: number, y: number): void {
    actor.x = actor.prevX = x;
    actor.y = actor.prevY = y;
    actor.knockX = actor.knockY = 0;
    halt(actor);
  }

  roll(range: readonly [number, number]): number {
    return this.rng.int(range[0], range[1]);
  }

  step(): void {
    const dt = SIM_DT;
    const cmds = this.queue;
    this.queue = [];
    for (const cmd of cmds) this.apply(cmd);

    const actors = [...this.actors.values()];
    for (const a of actors) {
      a.prevX = a.x;
      a.prevY = a.y;
      a.sinceHurt += dt;
      a.guard = Math.max(0, a.guard - dt);
      if (a.dead) a.deadTime += dt;
      else if (a.kind === 'player') this.stepPlayer(a, dt);
      else think(this, a, dt);
    }
    for (const a of actors) {
      if (a.dead) continue;
      followPath(a, dt);
      tickKnockback(this.grid, a, dt);
      tickStatus(a, dt);
    }
    separate(this.grid, actors);
    this.stepProjectiles(dt);
    this.stepNovas(dt);
    this.stepPacks(dt);
    this.tick++;
  }

  /** Hurt an actor. Returns the damage dealt. */
  damage(target: Actor, amount: number, opts: { chill?: number; knockback?: number; fromX: number; fromY: number }): number {
    if (target.dead || target.guard > 0) return 0;
    target.hp = Math.max(0, target.hp - amount);
    target.sinceHurt = 0;
    const d = Math.hypot(target.x - opts.fromX, target.y - opts.fromY);
    if (opts.knockback && d > 1e-6) {
      const k = opts.knockback / target.mass / d;
      target.knockX += (target.x - opts.fromX) * k;
      target.knockY += (target.y - opts.fromY) * k;
    }
    this.emit({ type: 'hit', actorId: target.id, amount, x: target.x, y: target.y });
    if (target.hp <= 0) {
      this.kill(target);
      return amount;
    }
    if (opts.chill && applyChill(target, opts.chill)) this.emit({ type: 'freeze', actorId: target.id });
    if (target.ai) alertGroup(this, target);
    return amount;
  }

  private kill(a: Actor): void {
    a.dead = true;
    a.deadTime = 0;
    a.cast = null;
    a.attackTarget = null;
    halt(a);
    this.emit({ type: 'death', actorId: a.id, kind: a.kind, x: a.x, y: a.y });
    if (a.kind === 'enemy') {
      this.actors.delete(a.id);
      const pack = this.packs.find((p) => p.group === a.ai!.group);
      if (pack) pack.alive--;
    }
  }

  private apply(cmd: Command): void {
    const a = this.actors.get(cmd.actorId);
    if (!a) return;
    if (a.dead) {
      if (cmd.type === 'respawn' && a.deadTime >= this.defs.player.respawnDelay) this.respawn(a);
      return;
    }
    switch (cmd.type) {
      case 'moveTo':
        a.attackTarget = null;
        a.path = planPath(this.grid, a, { x: cmd.x, y: cmd.y }, a.radius);
        break;
      case 'stop':
        a.attackTarget = null;
        a.path = [];
        break;
      case 'attack':
        if (a.attackTarget !== cmd.targetId) a.path = [];
        a.attackTarget = cmd.targetId;
        break;
      case 'cast':
        this.startCast(a, cmd.skill, cmd.x, cmd.y);
        break;
      case 'respawn':
        break;
    }
  }

  /** Begin a cast if the actor is free, off cooldown and has the mana. */
  private startCast(a: Actor, skill: SkillId, x: number, y: number): boolean {
    const def = this.defs.skills[skill];
    if (a.cast || a.frozen > 0 || (a.cooldowns[skill] ?? 0) > 0) return false;
    if (a.mana < def.mana) {
      this.emit({ type: 'noMana', actorId: a.id });
      return false;
    }
    a.mana -= def.mana;
    a.cooldowns[skill] = def.cooldown;
    a.cast = { skill, x, y, time: 0, fired: false };
    a.path = [];
    a.attackTarget = null;
    if (def.kind === 'projectile') face(a, x, y);
    this.emit({ type: 'castStart', actorId: a.id, skill });
    return true;
  }

  private stepPlayer(a: Actor, dt: number): void {
    const d = this.defs.player;
    a.mana = Math.min(a.maxMana, a.mana + d.manaRegen * dt);
    a.hp = Math.min(a.maxHp, a.hp + (a.sinceHurt > d.restingAfter ? d.hpRegenResting : d.hpRegen) * dt);
    for (const id of Object.keys(a.cooldowns) as SkillId[]) a.cooldowns[id] = Math.max(0, a.cooldowns[id]! - dt);

    if (a.cast) {
      const c = a.cast;
      const def = this.defs.skills[c.skill];
      c.time += dt;
      if (!c.fired && c.time >= def.windup) {
        c.fired = true;
        this.fire(a, c.skill, def, c.x, c.y);
      }
      if (c.time >= def.duration) a.cast = null;
    }
    // A move ordered mid-cast waits in `path` until the cast is over.
    a.pace = a.cast ? 0 : 1;
    if (!a.cast && a.attackTarget !== null) this.approach(a, a.attackTarget);
  }

  /** Close in on the chosen enemy until a shard can reach it, then throw one. */
  private approach(a: Actor, targetId: number): void {
    const t = this.actors.get(targetId);
    if (!t || t.dead) {
      a.attackTarget = null;
      a.path = [];
      return;
    }
    const def = this.defs.skills.iceShard;
    const dist = Math.hypot(t.x - a.x, t.y - a.y);
    if (dist <= def.range * COMFORT_RANGE && hasLineOfSight(this.sight, a, t, def.radius)) {
      // Lead a moving target a little.
      const lead = t.moving ? (dist / def.speed + def.windup) * t.vel * 0.85 : 0;
      this.startCast(a, 'iceShard', t.x + t.dirX * lead, t.y + t.dirY * lead);
      a.path = [];
      return;
    }
    if (a.path.length === 0 || this.tick % APPROACH_REPATH_TICKS === 0) {
      a.path = planPath(this.grid, a, t, a.radius);
    }
  }

  private fire(a: Actor, skill: SkillId, def: SkillDef, x: number, y: number): void {
    if (def.kind === 'nova') {
      this.novas.push({ skill, x: a.x, y: a.y, r: 0, hit: new Set() });
      this.emit({ type: 'nova', x: a.x, y: a.y, range: def.range, speed: def.speed });
      return;
    }
    const d = Math.hypot(x - a.x, y - a.y);
    const dirX = d > 1e-6 ? (x - a.x) / d : a.dirX;
    const dirY = d > 1e-6 ? (y - a.y) / d : a.dirY;
    const id = this.nextId++;
    this.projectiles.set(id, { id, skill, x: a.x, y: a.y, prevX: a.x, prevY: a.y, dirX, dirY, left: def.range });
  }

  private strikeWith(def: SkillDef, target: Actor, fromX: number, fromY: number): void {
    this.damage(target, this.roll(def.damage), { chill: def.chill, knockback: def.knockback, fromX, fromY });
  }

  private stepProjectiles(dt: number): void {
    for (const p of [...this.projectiles.values()]) {
      const def = this.defs.skills[p.skill];
      const travel = Math.min(p.left, def.speed * dt);
      p.prevX = p.x;
      p.prevY = p.y;
      p.x += p.dirX * travel;
      p.y += p.dirY * travel;
      p.left -= travel;

      let victim: Actor | null = null;
      let best = Infinity;
      for (const t of this.actors.values()) {
        if (t.kind !== 'enemy' || t.dead) continue;
        const d = Math.hypot(t.x - p.x, t.y - p.y);
        if (d < t.radius + def.radius && d < best) {
          best = d;
          victim = t;
        }
      }
      if (victim) this.strikeWith(def, victim, p.x - p.dirX, p.y - p.dirY);
      if (victim || p.left <= 1e-6 || !this.sight.isWalkablePoint(p.x, p.y)) {
        this.projectiles.delete(p.id);
        this.emit({ type: 'shardHit', x: p.x, y: p.y, dirX: p.dirX, dirY: p.dirY });
      }
    }
  }

  private stepNovas(dt: number): void {
    for (const n of this.novas) {
      const def = this.defs.skills[n.skill];
      n.r = Math.min(def.range, n.r + def.speed * dt);
      for (const t of [...this.actors.values()]) {
        if (t.kind !== 'enemy' || n.hit.has(t.id)) continue;
        if (Math.hypot(t.x - n.x, t.y - n.y) > n.r + t.radius) continue;
        n.hit.add(t.id);
        // Walls shelter whatever stands behind them.
        if (hasLineOfSight(this.sight, n, t)) this.strikeWith(def, t, n.x, n.y);
      }
    }
    this.novas = this.novas.filter((n) => n.r < this.defs.skills[n.skill].range);
  }

  private respawn(a: Actor): void {
    a.dead = false;
    a.hp = a.maxHp;
    a.mana = a.maxMana;
    a.chill = a.chillTime = a.frozen = 0;
    a.cooldowns = {};
    a.guard = this.defs.player.respawnGuard;
    this.place(a, this.respawnPoint.x, this.respawnPoint.y);
    for (const b of this.actors.values()) if (b.ai && b.ai.mode !== 'idle') sendHome(b);
    this.emit({ type: 'respawn', actorId: a.id });
  }

  private stepPacks(dt: number): void {
    for (const p of this.packs) {
      if (p.alive > 0) continue;
      p.empty += dt;
      if (p.empty < PACK_RESPAWN_SECONDS) continue;
      const [x, y] = p.spawn.at;
      const watched = [...this.actors.values()].some(
        (a) => a.kind === 'player' && Math.hypot(a.x - x, a.y - y) < PACK_RESPAWN_DISTANCE,
      );
      if (!watched) this.spawnPack(p);
    }
  }

  private spawnPack(p: Pack): void {
    const { enemy, count, at, radius } = p.spawn;
    const n = this.roll(count);
    p.alive = 0;
    p.empty = 0;
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 + this.rng.range(0, 0.8);
      const r = n === 1 ? 0 : radius * this.rng.range(0.4, 1);
      const tile = nearestWalkable(this.grid, Math.floor(at[0] + Math.cos(angle) * r), Math.floor(at[1] + Math.sin(angle) * r));
      if (!tile) continue;
      this.addEnemy(enemy, tile.x + 0.5, tile.y + 0.5, p.group);
      p.alive++;
    }
  }
}
