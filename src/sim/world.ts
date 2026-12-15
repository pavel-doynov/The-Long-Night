import type { Grid } from '../systems/grid';
import { hasLineOfSight, nearestWalkable, planPath } from '../systems/pathfinding';
import { createActor, type Actor } from './actor';
import { alertGroup, sendHome, think } from './ai';
import type { CombatDefs, SkillDef, SkillId, SpawnGroup } from './defs';
import { addToBag, createInventory, defaultSlot, findItem, moveItem, SLOT_IDS, type Destination, type Inventory, type SlotId } from './inventory';
import { plainItem, rollItem, rollRarity, type Item, type Rarity } from './items';
import { face, followPath, halt, separate, tickKnockback } from './movement';
import { Rng } from './rng';
import { armorFactor, sumStats } from './stats';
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

/** How close she has to be to open a present or pick something up. */
const REACH = 0.95;
/** Presents open by themselves when walked over; coins are gathered from a little further. */
const WALK_OVER = 0.6;
const COIN_REACH = 1.1;
/** Fresh drops can't be touched until they've landed. */
const LAND_SECONDS = 0.45;
export const UNWRAP_SECONDS = 0.5;
/** Every kill without a present makes the next one this much likelier. */
const PITY_PER_MISS = 0.3;
/** The first kill of a game counts as this many misses, so there's something to unwrap early on. */
const OPENING_PITY = 9;
/** Angle between the shards of a multi-shard throw, and the damage the extra ones deal. */
const SHARD_SPREAD = 0.2;
const EXTRA_SHARD_POWER = 0.5;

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
  | { type: 'respawn'; actorId: number }
  /** Walk to something on the ground, then open it or pick it up. */
  | { type: 'interact'; actorId: number; dropId: number }
  /** Move an owned item within the bag, onto the body, or out onto the ground. */
  | { type: 'moveItem'; actorId: number; itemId: number; to: Destination }
  /** Wear an item from the bag in its natural slot. */
  | { type: 'equip'; actorId: number; itemId: number }
  /** Take an item off and put it in the bag. */
  | { type: 'unequip'; actorId: number; slot: SlotId };

/** What happened during a step, for graphics and sound. The sim never reads these back. */
export type SimEvent =
  | { type: 'castStart'; actorId: number; skill: SkillId; speed: number }
  | { type: 'shardHit'; x: number; y: number; dirX: number; dirY: number }
  | { type: 'nova'; x: number; y: number; range: number; speed: number }
  | { type: 'hit'; actorId: number; amount: number; x: number; y: number }
  | { type: 'freeze'; actorId: number }
  | { type: 'death'; actorId: number; kind: Actor['kind']; x: number; y: number }
  | { type: 'alert'; actorId: number }
  | { type: 'windup'; actorId: number; seconds: number }
  | { type: 'strike'; actorId: number }
  | { type: 'noMana'; actorId: number }
  | { type: 'unwrapStart'; dropId: number }
  | { type: 'unwrapped'; dropId: number; rarity: Rarity; x: number; y: number }
  | { type: 'coins'; actorId: number; amount: number; x: number; y: number }
  | { type: 'pickup'; actorId: number; item: Item }
  | { type: 'bagFull'; actorId: number }
  | { type: 'respawn'; actorId: number };

/** Something lying on the ground: coins, a wrapped present, or an item. */
export interface Drop {
  id: number;
  kind: 'coins' | 'present' | 'item';
  x: number;
  y: number;
  /** Where it was thrown from, for the landing animation. */
  fromX: number;
  fromY: number;
  age: number;
  /** Coins only. */
  amount: number;
  /** Presents and items. */
  item: Item | null;
  /** Presents being opened: seconds left. */
  opening: number | null;
}

export interface Projectile {
  id: number;
  ownerId: number;
  skill: SkillId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  dirX: number;
  dirY: number;
  /** Tiles left to fly. */
  left: number;
  /** Share of full damage it deals. */
  power: number;
  /** Enemies it can still pass through. */
  pierce: number;
  hit: Set<number>;
}

interface NovaRing {
  ownerId: number;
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

/** How fast an actor casts: 1 is normal. */
function castSpeed(a: Actor): number {
  return 1 + a.stats.attackSpeed / 100;
}

export class World {
  tick = 0;
  readonly actors = new Map<number, Actor>();
  readonly projectiles = new Map<number, Projectile>();
  readonly drops = new Map<number, Drop>();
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
  /** Loot has its own dice, so what drops never changes how a fight plays out. */
  private readonly lootRng: Rng;
  private missedPresents = OPENING_PITY;

  constructor(
    readonly grid: Grid,
    seed: number,
    options: WorldOptions,
  ) {
    this.rng = new Rng(seed);
    this.lootRng = new Rng(seed ^ 0x9e3779b9);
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
      inventory: createInventory(),
    });
    this.actors.set(actor.id, actor);
    for (const base of this.defs.loot.starter) {
      const item = plainItem(this.lootRng, this.defs.loot, base, { id: this.nextId++, level: 1 });
      actor.inventory!.equipment[defaultSlot(actor.inventory!, item.type)] = item;
    }
    this.refreshStats(actor);
    actor.hp = actor.maxHp;
    actor.mana = actor.maxMana;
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
    this.stepDrops(dt);
    this.stepPacks(dt);
    this.tick++;
  }

  /** Hurt an actor. Returns the damage dealt. */
  damage(target: Actor, amount: number, opts: { chill?: number; knockback?: number; fromX: number; fromY: number }): number {
    if (target.dead || target.guard > 0) return 0;
    if (target.stats.armor > 0) amount = Math.max(1, Math.round(amount * armorFactor(target.stats.armor)));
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
    a.interactTarget = null;
    halt(a);
    this.emit({ type: 'death', actorId: a.id, kind: a.kind, x: a.x, y: a.y });
    if (a.kind === 'enemy') {
      this.actors.delete(a.id);
      const pack = this.packs.find((p) => p.group === a.ai!.group);
      if (pack) pack.alive--;
      this.dropLoot(a);
    }
  }

  // -- Loot -------------------------------------------------------------------------------------

  private dropLoot(a: Actor): void {
    const table = this.defs.loot.tables[a.type];
    if (!table) return;
    const rng = this.lootRng;
    if (rng.chance(table.coinChance)) {
      this.addDrop(a.x, a.y, { kind: 'coins', amount: rng.int(table.coins[0], table.coins[1]) });
    }
    if (rng.chance(table.presentChance * (1 + this.missedPresents * PITY_PER_MISS))) {
      this.missedPresents = 0;
      this.dropPresent(a.x, a.y, this.defs.enemies[a.type].level);
    } else {
      this.missedPresents++;
    }
  }

  /** Drop a wrapped present. Bosses and chests can ask for at least a certain rarity. */
  dropPresent(x: number, y: number, level: number, atLeast: Rarity = 'common'): Drop {
    const rarity = rollRarity(this.lootRng, this.defs.loot, atLeast);
    const item = rollItem(this.lootRng, this.defs.loot, { id: this.nextId++, level, rarity });
    return this.addDrop(x, y, { kind: 'present', item });
  }

  /** Throw something onto a clear spot near (x, y). */
  private addDrop(x: number, y: number, what: Pick<Drop, 'kind'> & Partial<Drop>): Drop {
    const spot = { x, y };
    for (let i = 0; i < 12; i++) {
      const angle = this.lootRng.range(0, Math.PI * 2);
      const r = this.lootRng.range(0.45, 1.15);
      const to = { x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r };
      const crowded = [...this.drops.values()].some((d) => Math.hypot(d.x - to.x, d.y - to.y) < 0.5);
      if (crowded || !hasLineOfSight(this.grid, spot, to, 0.2)) continue;
      spot.x = to.x;
      spot.y = to.y;
      break;
    }
    const drop: Drop = { id: this.nextId++, x: spot.x, y: spot.y, fromX: x, fromY: y, age: 0, amount: 0, item: null, opening: null, ...what };
    this.drops.set(drop.id, drop);
    return drop;
  }

  private stepDrops(dt: number): void {
    const players = [...this.actors.values()].filter((a) => a.kind === 'player' && !a.dead);
    for (const d of [...this.drops.values()]) {
      d.age += dt;
      if (d.opening !== null) {
        d.opening -= dt;
        if (d.opening <= 0) {
          d.opening = null;
          d.kind = 'item';
          this.emit({ type: 'unwrapped', dropId: d.id, rarity: d.item!.rarity, x: d.x, y: d.y });
        }
        continue;
      }
      if (d.age < LAND_SECONDS || d.kind === 'item') continue;
      for (const p of players) {
        const dist = Math.hypot(p.x - d.x, p.y - d.y);
        if (d.kind === 'coins' && dist < COIN_REACH) {
          const amount = Math.round(d.amount * (1 + p.stats.coinFind / 100));
          p.inventory!.coins += amount;
          p.inventory!.version++;
          this.drops.delete(d.id);
          this.emit({ type: 'coins', actorId: p.id, amount, x: d.x, y: d.y });
          break;
        }
        if (d.kind === 'present' && dist < WALK_OVER) {
          this.unwrap(d);
          break;
        }
      }
    }
  }

  private unwrap(d: Drop): void {
    d.opening = UNWRAP_SECONDS;
    this.emit({ type: 'unwrapStart', dropId: d.id });
  }

  /** Walk to the chosen drop, then open it or pick it up. */
  private reachFor(a: Actor, dropId: number): void {
    const d = this.drops.get(dropId);
    if (!d || d.opening !== null) {
      a.interactTarget = null;
      return;
    }
    if (Math.hypot(d.x - a.x, d.y - a.y) > REACH) {
      if (a.path.length === 0) {
        a.path = planPath(this.grid, a, d, a.radius);
        if (a.path.length === 0) a.interactTarget = null;
      }
      return;
    }
    if (d.age < LAND_SECONDS) return;
    a.interactTarget = null;
    // Coins are gathered by walking over them.
    if (d.kind === 'coins') return;
    halt(a);
    face(a, d.x, d.y);
    if (d.kind === 'present') this.unwrap(d);
    else if (addToBag(a.inventory!, d.item!)) {
      this.drops.delete(d.id);
      this.emit({ type: 'pickup', actorId: a.id, item: d.item! });
    } else this.emit({ type: 'bagFull', actorId: a.id });
  }

  /** Recalculate everything that depends on worn items. */
  private refreshStats(a: Actor): void {
    const d = this.defs.player;
    const worn = a.inventory!.equipment;
    a.stats = sumStats(SLOT_IDS.map((s) => worn[s]));
    // Keep the same share of health and mana, so swapping gear can't be used to heal.
    const hp = a.hp / a.maxHp;
    const mana = a.mana / a.maxMana;
    a.maxHp = d.hp + a.stats.maxHp;
    a.maxMana = d.mana + a.stats.maxMana;
    a.hp = a.maxHp * hp;
    a.mana = a.maxMana * mana;
    a.speed = d.speed * (1 + a.stats.moveSpeed / 100);
  }

  private rearrange(a: Actor, inv: Inventory, itemId: number, to: Destination): void {
    const result = moveItem(inv, itemId, to);
    if (!result.ok) return;
    if (result.dropped) {
      const d = this.addDrop(a.x, a.y, { kind: 'item', item: result.dropped });
      d.age = 0;
    }
    this.refreshStats(a);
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
        a.attackTarget = a.interactTarget = null;
        a.path = planPath(this.grid, a, { x: cmd.x, y: cmd.y }, a.radius);
        break;
      case 'stop':
        a.attackTarget = a.interactTarget = null;
        a.path = [];
        break;
      case 'attack':
        if (a.attackTarget !== cmd.targetId) a.path = [];
        a.attackTarget = cmd.targetId;
        a.interactTarget = null;
        break;
      case 'interact':
        if (a.interactTarget !== cmd.dropId) a.path = [];
        a.interactTarget = cmd.dropId;
        a.attackTarget = null;
        break;
      case 'moveItem':
        if (a.inventory) this.rearrange(a, a.inventory, cmd.itemId, cmd.to);
        break;
      case 'equip': {
        const found = a.inventory && findItem(a.inventory, cmd.itemId);
        if (found) this.rearrange(a, a.inventory!, cmd.itemId, { kind: 'slot', slot: defaultSlot(a.inventory!, found.item.type) });
        break;
      }
      case 'unequip': {
        const item = a.inventory?.equipment[cmd.slot];
        if (!item) break;
        if (addToBag(a.inventory!, item)) {
          delete a.inventory!.equipment[cmd.slot];
          this.refreshStats(a);
        } else this.emit({ type: 'bagFull', actorId: a.id });
        break;
      }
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
    a.cooldowns[skill] = def.cooldown * (def.kind === 'nova' ? 1 - Math.min(75, a.stats.novaCooldown) / 100 : 1);
    a.cast = { skill, x, y, time: 0, fired: false };
    a.path = [];
    a.attackTarget = a.interactTarget = null;
    if (def.kind === 'projectile') face(a, x, y);
    this.emit({ type: 'castStart', actorId: a.id, skill, speed: castSpeed(a) });
    return true;
  }

  private stepPlayer(a: Actor, dt: number): void {
    const d = this.defs.player;
    a.mana = Math.min(a.maxMana, a.mana + d.manaRegen * (1 + a.stats.manaRegen / 100) * dt);
    a.hp = Math.min(a.maxHp, a.hp + ((a.sinceHurt > d.restingAfter ? d.hpRegenResting : d.hpRegen) + a.stats.hpRegen) * dt);
    for (const id of Object.keys(a.cooldowns) as SkillId[]) a.cooldowns[id] = Math.max(0, a.cooldowns[id]! - dt);

    if (a.cast) {
      const c = a.cast;
      const def = this.defs.skills[c.skill];
      c.time += dt * castSpeed(a);
      if (!c.fired && c.time >= def.windup) {
        c.fired = true;
        this.fire(a, c.skill, def, c.x, c.y);
      }
      if (c.time >= def.duration) a.cast = null;
    }
    // A move ordered mid-cast waits in `path` until the cast is over.
    a.pace = a.cast ? 0 : 1;
    if (a.cast) return;
    if (a.attackTarget !== null) this.approach(a, a.attackTarget);
    else if (a.interactTarget !== null) this.reachFor(a, a.interactTarget);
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
      this.novas.push({ ownerId: a.id, skill, x: a.x, y: a.y, r: 0, hit: new Set() });
      this.emit({ type: 'nova', x: a.x, y: a.y, range: def.range, speed: def.speed });
      return;
    }
    const d = Math.hypot(x - a.x, y - a.y);
    const dirX = d > 1e-6 ? (x - a.x) / d : a.dirX;
    const dirY = d > 1e-6 ? (y - a.y) / d : a.dirY;
    for (let i = 0; i <= a.stats.extraShards; i++) {
      // The main shard flies true; extras fan out on alternating sides.
      const turn = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * SHARD_SPREAD;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const id = this.nextId++;
      this.projectiles.set(id, {
        id,
        ownerId: a.id,
        skill,
        x: a.x,
        y: a.y,
        prevX: a.x,
        prevY: a.y,
        dirX: dirX * cos - dirY * sin,
        dirY: dirX * sin + dirY * cos,
        left: def.range,
        power: i === 0 ? 1 : EXTRA_SHARD_POWER,
        pierce: a.stats.pierce,
        hit: new Set(),
      });
    }
  }

  /** Land a spell on an enemy, with everything the caster's gear adds. */
  private strikeWith(ownerId: number, def: SkillDef, target: Actor, fromX: number, fromY: number, power = 1): void {
    const owner = this.actors.get(ownerId);
    const s = owner?.stats;
    let amount = this.roll(def.damage);
    let chill = def.chill;
    if (s) {
      amount += this.roll([s.weaponMin, s.weaponMax]) + s.coldDamage;
      amount *= 1 + s.damagePct / 100;
      if (target.frozen > 0) amount *= 1 + s.frozenDamage / 100;
      if (s.chillChance > 0 && this.rng.chance(s.chillChance / 100)) chill *= 2;
    }
    this.damage(target, Math.max(1, Math.round(amount * power)), { chill, knockback: def.knockback * power, fromX, fromY });
    if (target.dead && owner && !owner.dead && s) owner.hp = Math.min(owner.maxHp, owner.hp + s.lifeOnKill);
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
        if (t.kind !== 'enemy' || t.dead || p.hit.has(t.id)) continue;
        const d = Math.hypot(t.x - p.x, t.y - p.y);
        if (d < t.radius + def.radius && d < best) {
          best = d;
          victim = t;
        }
      }
      if (victim) {
        p.hit.add(victim.id);
        this.strikeWith(p.ownerId, def, victim, p.x - p.dirX, p.y - p.dirY, p.power);
        if (p.pierce-- > 0) {
          this.emit({ type: 'shardHit', x: p.x, y: p.y, dirX: p.dirX, dirY: p.dirY });
          victim = null;
        }
      }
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
        if (hasLineOfSight(this.sight, n, t)) this.strikeWith(n.ownerId, def, t, n.x, n.y);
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
