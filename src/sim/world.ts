import type { Grid } from '../systems/grid';
import { hasLineOfSight, nearestWalkable, nearSide, planPath, planPathToView } from '../systems/pathfinding';
import { createActor, type Actor, type EliteMod } from './actor';
import { alertGroup, sendHome, think } from './ai';
import { heatAt, tickWarmth, type HeatSource } from './cold';
import type { BlastDef, CombatDefs, ShotDef, SkillDef, SkillId, SpawnGroup } from './defs';
import { addToBag, createInventory, defaultSlot, findItem, moveItem, SLOT_IDS, type Destination, type Inventory, type SlotId } from './inventory';
import { plainItem, rollItem, rollRarity, type Item, type Rarity } from './items';
import { face, followPath, halt, separate, tickKnockback } from './movement';
import { xpFor, xpToNext } from './progress';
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
const COMFORT_RANGE = 0.95;
/** A spell asked for a moment too early still goes off, if it can within this many seconds. */
const QUEUE_SECONDS = 0.45;

/** How close she has to be to open a present or pick something up. */
const REACH = 0.95;
/** Presents open by themselves when walked over; coins are gathered from a little further. */
const WALK_OVER = 0.6;
const COIN_REACH = 1.1;
/** How close she has to be to a lantern to light it or travel from it. */
const LANTERN_REACH = 1.5;
const TRAVEL_REACH = 3;
const STAIRS_REACH = 1.2;
/** Warmth regained per second where there is no cold. */
const INDOOR_WARMTH = 5;
/** Enemies get this much tougher, and hit this much harder, per floor of the crypt. */
const DEPTH_HP = 0.45;
const DEPTH_POWER = 0.32;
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
  /** Walk to a drop or a lantern, then open it, pick it up, light it or use it. */
  | { type: 'interact'; actorId: number; targetId: number }
  /** From beside one lit lantern to another. */
  | { type: 'travel'; actorId: number; lanternId: number }
  /** The same, to a lantern in another level. */
  | { type: 'travelAway'; actorId: number; to: LevelTarget }
  /** Move an owned item within the bag, onto the body, or out onto the ground. */
  | { type: 'moveItem'; actorId: number; itemId: number; to: Destination }
  /** Wear an item from the bag in its natural slot. */
  | { type: 'equip'; actorId: number; itemId: number }
  /** Take an item off and put it in the bag. */
  | { type: 'unequip'; actorId: number; slot: SlotId }
  /** Put everything of this rarity in the bag on the ground at her feet, to make room. What she wears stays. */
  | { type: 'dropRarity'; actorId: number; rarity: Rarity };

/** Somewhere in this or another level. */
export interface LevelTarget {
  level: string;
  /** stairs: those that lead back here. respawn: wherever the player last used a lantern. */
  at: 'stairs' | 'lantern' | 'respawn';
  lantern?: string;
}

/** What happened during a step, for graphics and sound. The sim never reads these back. */
export type SimEvent =
  | { type: 'castStart'; actorId: number; skill: SkillId; speed: number }
  | { type: 'impact'; kind: ProjectileKind; x: number; y: number }
  | { type: 'nova'; x: number; y: number; range: number; speed: number }
  | { type: 'hit'; actorId: number; amount: number; x: number; y: number }
  | { type: 'freeze'; actorId: number }
  | { type: 'death'; actorId: number; kind: Actor['kind']; x: number; y: number }
  | { type: 'alert'; actorId: number }
  | { type: 'windup'; actorId: number; seconds: number; move: string | null }
  | { type: 'strike'; actorId: number; move: string | null }
  | { type: 'bossWake'; actorId: number }
  | { type: 'bossRage'; actorId: number }
  | { type: 'bossDead'; actorId: number; x: number; y: number }
  | { type: 'summon'; actorId: number; x: number; y: number }
  /** Something is about to go off here. */
  | { type: 'fuse'; x: number; y: number; radius: number; seconds: number }
  | { type: 'blast'; x: number; y: number; radius: number }
  /** The player has taken the stairs, or a lantern, out of this level. */
  | { type: 'leave'; actorId: number; to: LevelTarget }
  /** She rises again, but her last lantern is elsewhere. */
  | { type: 'rise'; actorId: number }
  | { type: 'noMana'; actorId: number }
  /** Asked for while it was still cooling down. */
  | { type: 'notReady'; actorId: number; skill: SkillId }
  /** Asked for before she has learned it. */
  | { type: 'unknownSkill'; actorId: number; skill: SkillId }
  /** Shatter, with nothing to shatter. */
  | { type: 'nothingFrozen'; actorId: number }
  | { type: 'storm'; x: number; y: number; radius: number; seconds: number }
  | { type: 'shatter'; actorId: number; x: number; y: number; radius: number }
  | { type: 'levelUp'; actorId: number; level: number; learned: SkillId[] }
  | { type: 'unwrapStart'; dropId: number }
  | { type: 'unwrapped'; dropId: number; rarity: Rarity; x: number; y: number }
  | { type: 'coins'; actorId: number; amount: number; x: number; y: number }
  | { type: 'pickup'; actorId: number; item: Item }
  | { type: 'bagFull'; actorId: number }
  | { type: 'frostbite'; actorId: number; amount: number }
  | { type: 'lanternLit'; actorId: number; lanternId: number }
  /** She has reached a lit lantern and may choose where to go. */
  | { type: 'lanternUse'; actorId: number; lanternId: number }
  | { type: 'travel'; actorId: number; lanternId: number }
  | { type: 'respawn'; actorId: number };

/** A lantern shrine in the world. Once lit it gives heat, keeps packs away and is a waypoint. */
export interface Lantern {
  id: number;
  key: string;
  name: string;
  /** Middle of its tile. */
  x: number;
  y: number;
  /** Where someone using it stands, or arrives. */
  standX: number;
  standY: number;
  lit: boolean;
}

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

export type ProjectileKind = 'shard' | ShotDef['kind'];

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  ownerId: number;
  /** The spell behind it, for the player's. */
  skill: SkillId | null;
  /** Enemy shots: damage before armor. */
  damage: [min: number, max: number] | null;
  speed: number;
  radius: number;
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

/** An explosion waiting to happen. */
interface Blast {
  x: number;
  y: number;
  radius: number;
  left: number;
  damage: [min: number, max: number];
  power: number;
}

/** A way out of the level. */
export interface Exit {
  id: number;
  x: number;
  y: number;
  standX: number;
  standY: number;
  down: boolean;
  label: string;
  to: LevelTarget;
}

export interface PlayerSave {
  id: number;
  level: number;
  xp: number;
  /** Shares of full. */
  hp: number;
  mana: number;
  warmth: number;
  inventory: Inventory;
}

/** What a level needs to remember beyond what its seed already says. Enemies are saved as if back home. */
export interface WorldSave {
  nextId: number;
  rng: number;
  lootRng: number;
  missedPresents: number;
  /** Keys of the lanterns that burn. */
  lit: string[];
  enemies: { id: number; type: string; x: number; y: number; group: number; elite?: EliteMod[]; name?: string }[];
  packs: { alive: number; empty: number }[];
  drops: { id: number; kind: Drop['kind']; x: number; y: number; amount: number; item: Item | null }[];
}

interface NovaRing {
  ownerId: number;
  skill: SkillId;
  x: number;
  y: number;
  r: number;
  hit: Set<number>;
}

/** A blizzard, hitting everything under it at intervals. */
interface Storm {
  ownerId: number;
  skill: SkillId;
  x: number;
  y: number;
  left: number;
  next: number;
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
  lanterns?: readonly { key: string; name: string; at: readonly [number, number] }[];
  exits?: readonly { at: readonly [number, number]; stand: readonly [number, number]; down: boolean; label: string; to: LevelTarget }[];
  /** First id to hand out. Levels that share a player need separate ranges. */
  idBase?: number;
  /** Floors below ground. Deeper enemies are stronger and carry better things. */
  depth?: number;
  /** Chance for each pack to have an elite leader. */
  eliteChance?: number;
  /** Whether wiped-out packs come back in time. */
  packsReturn?: boolean;
  /** Outdoors: warmth drains except near these. Leave out for places without cold. */
  outdoors?: {
    /** Tiles with a campfire. */
    campfires: readonly (readonly [number, number])[];
    /** Footprints of buildings with a fire inside. */
    houses: readonly { x: number; y: number; w: number; h: number }[];
  };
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
  readonly lanterns = new Map<number, Lantern>();
  readonly exits = new Map<number, Exit>();
  /** Whether warmth drains here. */
  readonly outdoors: boolean;
  private readonly heat: HeatSource[] = [];
  readonly rng: Rng;
  readonly defs: CombatDefs;
  readonly sight: Grid;
  /** Where players rise after dying: beside the last lantern they lit, if that was in this level. */
  respawnPoint: { x: number; y: number } | null = null;
  readonly depth: number;
  private readonly eliteChance: number;
  private readonly packsReturn: boolean;
  private nextId: number;
  private queue: Command[] = [];
  private events: SimEvent[] = [];
  private novas: NovaRing[] = [];
  private blasts: Blast[] = [];
  private storms: Storm[] = [];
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
    this.nextId = (options.idBase ?? 0) + 1;
    this.depth = options.depth ?? 0;
    this.eliteChance = options.eliteChance ?? 0;
    this.packsReturn = options.packsReturn ?? true;
    this.sight = options.sight ?? grid;
    this.outdoors = !!options.outdoors;
    const { campfire, house } = this.defs.warmth.heat;
    for (const [x, y] of options.outdoors?.campfires ?? []) this.heat.push({ x: x + 0.5, y: y + 0.5, w: 0, h: 0, ...campfire });
    for (const h of options.outdoors?.houses ?? []) this.heat.push({ x: h.x, y: h.y, w: h.w, h: h.h, ...house });
    for (const { key, name, at } of options.lanterns ?? []) {
      const stand = nearestWalkable(grid, at[0], at[1]) ?? { x: at[0], y: at[1] };
      const id = this.nextId++;
      this.lanterns.set(id, { id, key, name, x: at[0] + 0.5, y: at[1] + 0.5, standX: stand.x + 0.5, standY: stand.y + 0.5, lit: false });
    }
    for (const { at, stand, ...rest } of options.exits ?? []) {
      const id = this.nextId++;
      this.exits.set(id, { id, x: at[0] + 0.5, y: at[1] + 0.5, standX: stand[0] + 0.5, standY: stand[1] + 0.5, ...rest });
    }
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
      warmth: this.defs.warmth.max,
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
  addEnemy(type: string, x: number, y: number, group?: number, elite = false): Actor {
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
      boss: !!d.boss,
      level: d.level + this.depth,
      power: 1 + DEPTH_POWER * Math.max(0, this.depth - 1),
      // Bosses are balanced for the floor they live on.
      hp: Math.round(d.hp * (d.boss ? 1 : 1 + DEPTH_HP * Math.max(0, this.depth - 1))),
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
        move: null,
        cooldowns: {},
        awake: false,
        enraged: false,
      },
    });
    if (elite) this.promote(actor);
    this.actors.set(actor.id, actor);
    return actor;
  }

  /** Turn an enemy into an elite: named, tougher, with one or two special traits. */
  private promote(a: Actor): void {
    const e = this.defs.elites;
    const pool = Object.keys(e.mods) as EliteMod[];
    const count = this.rng.chance(e.secondModChance) ? 2 : 1;
    const mods: EliteMod[] = [];
    for (let i = 0; i < count; i++) mods.push(pool.splice(this.rng.int(0, pool.length - 1), 1)[0]);
    this.makeElite(a, mods, `${this.rng.pick(e.names)} ${e.mods[mods[0]].label}`);
  }

  private makeElite(a: Actor, mods: EliteMod[], name: string): void {
    const e = this.defs.elites;
    a.elite = mods;
    a.name = name;
    a.hp = a.maxHp = Math.round(a.maxHp * e.hp);
    a.power *= e.power;
    a.mass *= 2;
    a.radius *= 1.15;
    a.level += 1;
    if (a.elite.includes('frenzied')) {
      a.haste = e.frenzy;
      a.speed *= 1 + (e.frenzy - 1) * 0.6;
    }
  }

  // -- Coming and going -------------------------------------------------------------------------

  /** Take a player out of this level. Whatever was after them loses interest. */
  release(player: Actor): void {
    this.actors.delete(player.id);
    this.projectiles.clear();
    this.novas = [];
    this.blasts = [];
    this.storms = [];
    this.queue = [];
    this.respawnPoint = null;
    for (const b of this.actors.values()) if (b.ai && b.ai.mode !== 'idle') sendHome(b);
  }

  /** Bring a player in, raising them if they died. */
  receive(player: Actor, x: number, y: number): void {
    this.actors.set(player.id, player);
    player.cast = player.queued = null;
    player.attackTarget = player.interactTarget = null;
    this.place(player, x, y);
    if (player.dead) this.revive(player);
    // A moment's grace on arrival.
    player.guard = Math.max(player.guard, 1.2);
  }

  /** Time that passed while nobody was here. */
  catchUp(seconds: number): void {
    for (const p of this.packs) p.empty += seconds;
    for (const b of this.actors.values()) {
      if (!b.ai || b.ai.mode === 'idle') continue;
      b.ai.mode = 'idle';
      b.hp = b.maxHp;
      this.place(b, b.ai.homeX, b.ai.homeY);
    }
    if (this.packsReturn) this.stepPacks(0);
  }

  save(): WorldSave {
    const enemies: WorldSave['enemies'] = [];
    for (const a of this.actors.values()) {
      if (a.kind !== 'enemy' || a.summoned) continue;
      const { homeX, homeY, group } = a.ai!;
      enemies.push({ id: a.id, type: a.type, x: homeX, y: homeY, group, ...(a.elite.length > 0 && { elite: [...a.elite], name: a.name }) });
    }
    return {
      nextId: this.nextId,
      rng: this.rng.state,
      lootRng: this.lootRng.state,
      missedPresents: this.missedPresents,
      lit: [...this.lanterns.values()].filter((l) => l.lit).map((l) => l.key),
      enemies,
      packs: this.packs.map(({ alive, empty }) => ({ alive, empty: Math.round(empty) })),
      // A present being opened is wrapped again.
      drops: [...this.drops.values()].map(({ id, kind, x, y, amount, item }) => ({ id, kind, x, y, amount, item })),
    };
  }

  /** Put a freshly made level back the way it was saved. */
  restore(s: WorldSave): void {
    for (const a of [...this.actors.values()]) if (a.kind === 'enemy') this.actors.delete(a.id);
    for (const e of s.enemies) {
      const a = this.addEnemy(e.type, e.x, e.y, e.group);
      this.actors.delete(a.id);
      a.id = e.id;
      this.actors.set(a.id, a);
      if (e.elite) this.makeElite(a, [...e.elite], e.name!);
    }
    for (const [i, p] of this.packs.entries()) Object.assign(p, s.packs[i]);
    for (const l of this.lanterns.values()) if (s.lit.includes(l.key) && !l.lit) this.lightLantern(l);
    this.drops.clear();
    for (const d of s.drops) this.drops.set(d.id, { ...d, fromX: d.x, fromY: d.y, age: 99, opening: null });
    this.missedPresents = s.missedPresents;
    this.nextId = s.nextId;
    this.rng.state = s.rng;
    this.lootRng.state = s.lootRng;
  }

  /** Give a new player everything a saved one had. */
  restorePlayer(p: Actor, s: PlayerSave): void {
    this.actors.delete(p.id);
    p.id = s.id;
    this.actors.set(p.id, p);
    p.level = s.level;
    p.xp = s.xp;
    p.inventory = structuredClone(s.inventory);
    this.refreshStats(p);
    p.hp = Math.max(1, p.maxHp * s.hp);
    p.mana = p.maxMana * s.mana;
    p.warmth = s.warmth;
    p.guard = this.defs.player.respawnGuard;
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
      else if (a.kind === 'player') {
        this.stepPlayer(a, dt);
        this.stepWarmth(a, dt);
      }
      else think(this, a, dt);
    }
    for (const a of actors) {
      if (a.dead) continue;
      followPath(a, dt, a.cold ? this.defs.warmth.slow : 1);
      tickKnockback(this.grid, a, dt);
      tickStatus(a, dt);
    }
    separate(this.grid, actors);
    this.stepProjectiles(dt);
    this.stepNovas(dt);
    this.stepStorms(dt);
    this.stepBlasts(dt);
    this.stepDrops(dt);
    this.stepPacks(dt);
    this.tick++;
  }

  /** Hurt an actor. Returns the damage dealt. */
  damage(target: Actor, amount: number, opts: { chill?: number; knockback?: number; fromX: number; fromY: number }): number {
    if (target.dead || target.guard > 0) return 0;
    if (target.cold) amount *= this.defs.warmth.vulnerable;
    if (target.kind === 'player') amount = Math.max(1, Math.round(amount * armorFactor(target.stats.armor)));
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
    a.cast = a.queued = null;
    a.attackTarget = null;
    a.interactTarget = null;
    halt(a);
    this.emit({ type: 'death', actorId: a.id, kind: a.kind, x: a.x, y: a.y });
    if (a.kind === 'enemy') {
      const def = this.defs.enemies[a.type];
      if (def.deathBlast) this.addBlast(a, def.deathBlast);
      if (a.elite.includes('burning')) this.addBlast(a, this.defs.elites.burningBlast);
      this.actors.delete(a.id);
      const pack = this.packs.find((p) => p.group === a.ai!.group);
      if (pack && !a.summoned) pack.alive--;
      if (!a.summoned) {
        this.dropLoot(a);
        this.grantXp(a);
      }
      if (a.boss) {
        // Everything he called up dies with him.
        for (const b of [...this.actors.values()]) if (b.summoned && b.ai?.group === a.ai!.group) this.kill(b);
        this.blasts = [];
        for (const p of [...this.projectiles.values()]) if (p.damage) this.projectiles.delete(p.id);
        this.emit({ type: 'bossDead', actorId: a.id, x: a.x, y: a.y });
      }
    }
  }

  // -- Experience -------------------------------------------------------------------------------

  /** Everyone still standing learns from a kill. */
  private grantXp(foe: Actor): void {
    const worth = this.defs.enemies[foe.type].xp * (foe.elite.length > 0 ? this.defs.elites.xp : 1);
    for (const p of this.actors.values()) if (p.kind === 'player' && !p.dead) this.gainXp(p, xpFor(worth, foe.level, p.level));
  }

  gainXp(p: Actor, amount: number): void {
    const d = this.defs.player;
    const before = p.level;
    p.xp += amount;
    while (p.level < d.maxLevel && p.xp >= xpToNext(d, p.level)) {
      p.xp -= xpToNext(d, p.level);
      p.level++;
    }
    if (p.level >= d.maxLevel) p.xp = 0;
    if (p.level === before) return;
    this.refreshStats(p);
    p.hp = p.maxHp;
    p.mana = p.maxMana;
    const learned = (Object.keys(this.defs.skills) as SkillId[]).filter((id) => this.defs.skills[id].level > before && this.defs.skills[id].level <= p.level);
    this.emit({ type: 'levelUp', actorId: p.id, level: p.level, learned });
  }

  // -- Cold and lanterns ------------------------------------------------------------------------

  private stepWarmth(a: Actor, dt: number): void {
    if (!this.outdoors) {
      a.warmth = Math.min(this.defs.warmth.max, a.warmth + INDOOR_WARMTH * dt);
      a.warming = a.warmth < this.defs.warmth.max;
      a.cold = a.warmth <= this.defs.warmth.low;
      return;
    }
    const bite = tickWarmth(a, this.defs.warmth, heatAt(this.heat, a.x, a.y), dt);
    if (bite <= 0) return;
    // Cold gets through armor, and nothing heals while it does.
    a.hp = Math.max(0, a.hp - bite);
    a.sinceHurt = 0;
    this.emit({ type: 'frostbite', actorId: a.id, amount: bite });
    if (a.hp <= 0) this.kill(a);
  }

  /** Walk up to a lantern. The first touch lights it; after that it offers the way to others. */
  private reachLantern(a: Actor, l: Lantern): void {
    if (Math.hypot(l.x - a.x, l.y - a.y) > LANTERN_REACH) {
      if (a.path.length > 0) return;
      a.path = planPath(this.grid, a, { x: l.standX, y: l.standY }, a.radius);
      if (a.path.length === 0) a.interactTarget = null;
      return;
    }
    a.interactTarget = null;
    halt(a);
    face(a, l.x, l.y);
    this.respawnPoint = { x: l.standX, y: l.standY };
    if (l.lit) {
      this.emit({ type: 'lanternUse', actorId: a.id, lanternId: l.id });
      return;
    }
    this.lightLantern(l);
    a.warmth = this.defs.warmth.max;
    this.emit({ type: 'lanternLit', actorId: a.id, lanternId: l.id });
  }

  private reachExit(a: Actor, e: Exit): void {
    if (Math.hypot(e.standX - a.x, e.standY - a.y) > STAIRS_REACH && Math.hypot(e.x - a.x, e.y - a.y) > STAIRS_REACH) {
      if (a.path.length > 0) return;
      a.path = planPath(this.grid, a, { x: e.standX, y: e.standY }, a.radius);
      if (a.path.length === 0) a.interactTarget = null;
      return;
    }
    a.interactTarget = null;
    halt(a);
    this.emit({ type: 'leave', actorId: a.id, to: e.to });
  }

  /** Whether the actor is standing by a lit lantern. */
  private litLanternNear(a: Actor): Lantern | undefined {
    return [...this.lanterns.values()].find((l) => l.lit && Math.hypot(l.x - a.x, l.y - a.y) <= TRAVEL_REACH);
  }

  private lightLantern(l: Lantern): void {
    l.lit = true;
    this.heat.push({ x: l.x, y: l.y, w: 0, h: 0, ...this.defs.warmth.heat.lantern });
  }

  private travel(a: Actor, lanternId: number): void {
    const to = this.lanterns.get(lanternId);
    const from = this.litLanternNear(a);
    if (!to?.lit || !from || from === to) return;
    a.cast = null;
    a.attackTarget = a.interactTarget = null;
    this.place(a, to.standX, to.standY);
    this.respawnPoint = { x: to.standX, y: to.standY };
    this.emit({ type: 'travel', actorId: a.id, lanternId: to.id });
  }

  // -- Loot -------------------------------------------------------------------------------------

  private dropLoot(a: Actor): void {
    const table = this.defs.loot.tables[a.type];
    if (!table) return;
    const rng = this.lootRng;
    if (table.presents || a.elite.length > 0) {
      // Bosses and elites always leave something good.
      this.addDrop(a.x, a.y, { kind: 'coins', amount: rng.int(table.coins[0], table.coins[1]) * (a.elite.length > 0 ? 3 : 1) });
      const n = table.presents ?? 2;
      for (let i = 0; i < n; i++) this.dropPresent(a.x, a.y, a.level, i === 0 ? (table.atLeast ?? 'magic') : (table.othersAtLeast ?? 'common'));
      return;
    }
    if (rng.chance(table.coinChance)) {
      this.addDrop(a.x, a.y, { kind: 'coins', amount: rng.int(table.coins[0], table.coins[1]) });
    }
    if (rng.chance(table.presentChance * (1 + this.missedPresents * PITY_PER_MISS))) {
      this.missedPresents = 0;
      this.dropPresent(a.x, a.y, a.level);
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
  private reachFor(a: Actor, targetId: number): void {
    const lantern = this.lanterns.get(targetId);
    if (lantern) return this.reachLantern(a, lantern);
    const exit = this.exits.get(targetId);
    if (exit) return this.reachExit(a, exit);
    const d = this.drops.get(targetId);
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

  /** Recalculate everything that depends on level and worn items. */
  private refreshStats(a: Actor): void {
    const d = this.defs.player;
    const worn = a.inventory!.equipment;
    a.stats = sumStats(SLOT_IDS.map((s) => worn[s]));
    const gained = a.level - 1;
    a.stats.damagePct += d.perLevel.damagePct * gained;
    // Keep the same share of health and mana, so swapping gear can't be used to heal.
    const hp = a.hp / a.maxHp;
    const mana = a.mana / a.maxMana;
    a.maxHp = d.hp + d.perLevel.hp * gained + a.stats.maxHp;
    a.maxMana = d.mana + d.perLevel.mana * gained + a.stats.maxMana;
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
      if (cmd.type === 'respawn' && a.deadTime >= this.defs.player.respawnDelay) {
        if (this.respawnPoint) this.respawn(a, this.respawnPoint);
        else this.emit({ type: 'rise', actorId: a.id });
      }
      return;
    }
    switch (cmd.type) {
      case 'moveTo':
        a.attackTarget = a.interactTarget = null;
        a.path = planPath(this.grid, a, nearSide(this.grid, a, cmd), a.radius);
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
        if (a.interactTarget !== cmd.targetId) a.path = [];
        a.interactTarget = cmd.targetId;
        a.attackTarget = null;
        break;
      case 'travel':
        this.travel(a, cmd.lanternId);
        break;
      case 'travelAway':
        if (this.litLanternNear(a)) this.emit({ type: 'leave', actorId: a.id, to: cmd.to });
        break;
      case 'moveItem':
        if (a.inventory) this.rearrange(a, a.inventory, cmd.itemId, cmd.to);
        break;
      case 'equip': {
        const found = a.inventory && findItem(a.inventory, cmd.itemId);
        if (found) this.rearrange(a, a.inventory!, cmd.itemId, { kind: 'slot', slot: defaultSlot(a.inventory!, found.item.type) });
        break;
      }
      case 'dropRarity': {
        if (!a.inventory) break;
        const ids = a.inventory.bag.filter((e) => e.item.rarity === cmd.rarity).map((e) => e.item.id);
        for (const id of ids) this.rearrange(a, a.inventory, id, { kind: 'ground' });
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
        this.requestCast(a, cmd.skill, cmd.x, cmd.y);
        break;
      case 'respawn':
        break;
    }
  }

  /**
   * The player asked for a spell. The basic attack simply repeats while its button is held, but
   * anything else must never be swallowed: it cuts in once the shard under way has left the
   * staff, or waits a moment if it has to.
   */
  private requestCast(a: Actor, skill: SkillId, x: number, y: number): void {
    if (skill === 'iceShard') {
      this.startCast(a, skill, x, y);
      return;
    }
    const def = this.defs.skills[skill];
    if (a.level < def.level) {
      this.emit({ type: 'unknownSkill', actorId: a.id, skill });
      return;
    }
    const wait = a.cooldowns[skill] ?? 0;
    if (wait > QUEUE_SECONDS) {
      this.emit({ type: 'notReady', actorId: a.id, skill });
      return;
    }
    // Don't let it go to waste.
    if (def.kind === 'shatter' && this.frozenNear(a, def).length === 0) {
      this.emit({ type: 'nothingFrozen', actorId: a.id });
      return;
    }
    if (a.mana >= def.mana && (wait > 0 || a.frozen > 0 || (a.cast && !a.cast.fired))) {
      a.queued = { skill, x, y, left: QUEUE_SECONDS };
      return;
    }
    if (a.cast?.fired) a.cast = null;
    this.startCast(a, skill, x, y);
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
    // Only a throw takes a stand. Anything else she casts without breaking stride.
    if (def.kind === 'projectile') {
      a.path = [];
      a.attackTarget = a.interactTarget = null;
      face(a, x, y);
    } else if (def.kind === 'storm' && !a.moving) face(a, x, y);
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
      // Once the shard is away, a waiting spell needn't wait for her to lower the staff.
      if (c.time >= def.duration || (c.fired && a.queued)) a.cast = null;
    }
    if (a.queued) {
      const q = a.queued;
      q.left -= dt;
      if (!a.cast && (a.cooldowns[q.skill] ?? 0) <= 0) {
        a.queued = null;
        this.startCast(a, q.skill, q.x, q.y);
      } else if (q.left <= 0 && !a.cast) a.queued = null;
    }
    // A move ordered mid-cast waits in `path` until the cast is over.
    a.pace = a.cast && this.defs.skills[a.cast.skill].kind === 'projectile' ? 0 : 1;
    if (a.cast) return;
    if (a.attackTarget !== null) this.approach(a, a.attackTarget);
    else if (a.interactTarget !== null) this.reachFor(a, a.interactTarget);
  }

  /** Go to the nearest place a shard can reach the chosen enemy from, then throw one. */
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
      // A little inside her reach, so arriving there is enough to throw.
      const reach = def.range * COMFORT_RANGE - 0.3;
      a.path = planPathToView(this.grid, this.sight, a, t, reach, a.radius, def.radius + 0.06) ?? planPath(this.grid, a, t, a.radius);
    }
  }

  private fire(a: Actor, skill: SkillId, def: SkillDef, x: number, y: number): void {
    if (def.kind === 'nova') {
      this.novas.push({ ownerId: a.id, skill, x: a.x, y: a.y, r: 0, hit: new Set() });
      this.emit({ type: 'nova', x: a.x, y: a.y, range: def.range, speed: def.speed });
      return;
    }
    if (def.kind === 'storm') {
      const at = this.stormSpot(a, x, y, def.range);
      this.storms.push({ ownerId: a.id, skill, ...at, left: def.lasts!, next: 0.2 });
      this.emit({ type: 'storm', ...at, radius: def.radius, seconds: def.lasts! });
      return;
    }
    if (def.kind === 'shatter') {
      this.shatter(a, def);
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
        kind: 'shard',
        ownerId: a.id,
        skill,
        damage: null,
        speed: def.speed,
        radius: def.radius,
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

  /** As near to the asked-for spot as she can reach and see. */
  private stormSpot(a: Actor, x: number, y: number, range: number): { x: number; y: number } {
    const d = Math.hypot(x - a.x, y - a.y);
    if (d < 1e-6) return { x: a.x, y: a.y };
    for (let r = Math.min(d, range); r > 0; r -= 0.25) {
      const at = { x: a.x + ((x - a.x) / d) * r, y: a.y + ((y - a.y) / d) * r };
      if (hasLineOfSight(this.sight, a, at)) return at;
    }
    return { x: a.x, y: a.y };
  }

  private stepStorms(dt: number): void {
    for (const s of this.storms) {
      const def = this.defs.skills[s.skill];
      s.left -= dt;
      s.next -= dt;
      if (s.next > 0) continue;
      s.next += def.every!;
      for (const t of [...this.actors.values()]) {
        if (t.kind !== 'enemy' || t.dead || Math.hypot(t.x - s.x, t.y - s.y) > def.radius + t.radius) continue;
        if (hasLineOfSight(this.sight, s, t)) this.strikeWith(s.ownerId, def, t, s.x, s.y);
      }
    }
    this.storms = this.storms.filter((s) => s.left > 0);
  }

  private frozenNear(a: Actor, def: SkillDef): Actor[] {
    return [...this.actors.values()].filter(
      (t) => t.kind === 'enemy' && t.frozen > 0 && Math.hypot(t.x - a.x, t.y - a.y) <= def.range && hasLineOfSight(this.sight, a, t),
    );
  }

  /** Everything frozen goes off at once: hard on itself, and hard on its neighbours. */
  private shatter(a: Actor, def: SkillDef): void {
    const frozen = this.frozenNear(a, def);
    if (frozen.length === 0) {
      // They thawed while she raised her staff, so it costs nothing.
      a.mana = Math.min(a.maxMana, a.mana + def.mana);
      a.cooldowns.shatter = 0;
      this.emit({ type: 'nothingFrozen', actorId: a.id });
      return;
    }
    for (const t of frozen) this.emit({ type: 'shatter', actorId: t.id, x: t.x, y: t.y, radius: def.radius });
    for (const t of frozen) {
      const { x, y } = t;
      this.strikeWith(a.id, def, t, a.x, a.y);
      t.frozen = 0;
      for (const o of [...this.actors.values()]) {
        if (o === t || o.kind !== 'enemy' || o.dead || Math.hypot(o.x - x, o.y - y) > def.radius + o.radius) continue;
        if (hasLineOfSight(this.sight, { x, y }, o)) this.strikeWith(a.id, def, o, x, y, def.burst!.power, def.burst!.chill);
      }
    }
  }

  /** Send something at the player. */
  shoot(a: Actor, shot: ShotDef, damage: [number, number], dirX: number, dirY: number): void {
    const id = this.nextId++;
    this.projectiles.set(id, {
      id,
      kind: shot.kind,
      ownerId: a.id,
      skill: null,
      damage: [damage[0] * a.power, damage[1] * a.power],
      speed: shot.speed,
      radius: shot.radius,
      x: a.x,
      y: a.y,
      prevX: a.x,
      prevY: a.y,
      dirX,
      dirY,
      left: shot.range,
      power: 1,
      // Fire racing along the floor doesn't stop for anyone.
      pierce: shot.kind === 'wave' ? Infinity : 0,
      hit: new Set(),
    });
  }

  private addBlast(a: Actor, b: BlastDef): void {
    this.blasts.push({ x: a.x, y: a.y, radius: b.radius, left: b.delay, damage: b.damage, power: a.power });
    this.emit({ type: 'fuse', x: a.x, y: a.y, radius: b.radius, seconds: b.delay });
  }

  private stepBlasts(dt: number): void {
    const due: Blast[] = [];
    for (const b of this.blasts) if ((b.left -= dt) <= 0) due.push(b);
    if (due.length === 0) return;
    this.blasts = this.blasts.filter((b) => b.left > 0);
    for (const b of due) {
      this.emit({ type: 'blast', x: b.x, y: b.y, radius: b.radius });
      for (const t of this.actors.values()) {
        if (t.kind !== 'player' || t.dead || Math.hypot(t.x - b.x, t.y - b.y) > b.radius) continue;
        this.damage(t, this.roll(b.damage) * b.power, { knockback: 5, fromX: b.x, fromY: b.y });
      }
    }
  }

  /** Land a spell on an enemy, with everything the caster's gear adds. */
  private strikeWith(ownerId: number, def: SkillDef, target: Actor, fromX: number, fromY: number, power = 1, chill = def.chill): void {
    const owner = this.actors.get(ownerId);
    const s = owner?.stats;
    if (target.dead) return;
    let amount = this.roll(def.damage);
    if (s) {
      amount += (this.roll([s.weaponMin, s.weaponMax]) + s.coldDamage) * (def.gear ?? 1);
      amount *= 1 + s.damagePct / 100;
      if (target.frozen > 0) amount *= 1 + s.frozenDamage / 100;
      if (s.chillChance > 0 && this.rng.chance(s.chillChance / 100)) chill *= 2;
    }
    this.damage(target, Math.max(1, Math.round(amount * power)), { chill, knockback: def.knockback * power, fromX, fromY });
    if (target.dead && owner && !owner.dead && s) owner.hp = Math.min(owner.maxHp, owner.hp + s.lifeOnKill);
  }

  private stepProjectiles(dt: number): void {
    for (const p of [...this.projectiles.values()]) {
      const foe = p.damage ? 'player' : 'enemy';
      const travel = Math.min(p.left, p.speed * dt);
      p.prevX = p.x;
      p.prevY = p.y;
      p.x += p.dirX * travel;
      p.y += p.dirY * travel;
      p.left -= travel;

      let victim: Actor | null = null;
      let best = Infinity;
      for (const t of this.actors.values()) {
        if (t.kind !== foe || t.dead || p.hit.has(t.id)) continue;
        const d = Math.hypot(t.x - p.x, t.y - p.y);
        if (d < t.radius + p.radius && d < best) {
          best = d;
          victim = t;
        }
      }
      if (victim) {
        p.hit.add(victim.id);
        if (p.damage) this.damage(victim, this.rng.range(...p.damage), { knockback: 2, fromX: p.x - p.dirX, fromY: p.y - p.dirY });
        else this.strikeWith(p.ownerId, this.defs.skills[p.skill!], victim, p.x - p.dirX, p.y - p.dirY, p.power);
        if (p.pierce-- > 0) {
          this.emit({ type: 'impact', kind: p.kind, x: p.x, y: p.y });
          victim = null;
        }
      }
      // Fire that runs along the floor can't climb over what a thrown thing clears.
      const way = p.kind === 'wave' ? this.grid : this.sight;
      if (victim || p.left <= 1e-6 || !way.isWalkablePoint(p.x, p.y)) {
        this.projectiles.delete(p.id);
        this.emit({ type: 'impact', kind: p.kind, x: p.x, y: p.y });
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

  private respawn(a: Actor, at: { x: number; y: number }): void {
    this.revive(a);
    this.place(a, at.x, at.y);
    for (const b of this.actors.values()) if (b.ai && b.ai.mode !== 'idle') sendHome(b);
    this.emit({ type: 'respawn', actorId: a.id });
  }

  private revive(a: Actor): void {
    a.dead = false;
    a.hp = a.maxHp;
    a.mana = a.maxMana;
    a.chill = a.chillTime = a.frozen = 0;
    a.warmth = this.defs.warmth.max;
    a.cold = false;
    a.frostbite = 0;
    a.cooldowns = {};
    a.slowed = 0;
    a.guard = this.defs.player.respawnGuard;
  }

  private stepPacks(dt: number): void {
    if (!this.packsReturn) return;
    for (const p of this.packs) {
      if (p.alive > 0) continue;
      p.empty += dt;
      if (p.empty < PACK_RESPAWN_SECONDS) continue;
      const [x, y] = p.spawn.at;
      const watched = [...this.actors.values()].some(
        (a) => a.kind === 'player' && Math.hypot(a.x - x, a.y - y) < PACK_RESPAWN_DISTANCE,
      );
      const lit = [...this.lanterns.values()].some((l) => l.lit && Math.hypot(l.x - x, l.y - y) < this.defs.warmth.sanctuary);
      if (!watched && !lit) this.spawnPack(p);
    }
  }

  private spawnPack(p: Pack): void {
    const { enemies, at, radius } = p.spawn;
    const types = enemies.flatMap(([type, min, max]) => new Array<string>(this.roll([min, max])).fill(type));
    const n = types.length;
    const led = p.spawn.elite || this.rng.chance(this.eliteChance);
    p.alive = 0;
    p.empty = 0;
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 + this.rng.range(0, 0.8);
      const r = n === 1 ? 0 : radius * this.rng.range(0.4, 1);
      const tile = nearestWalkable(this.grid, Math.floor(at[0] + Math.cos(angle) * r), Math.floor(at[1] + Math.sin(angle) * r));
      if (!tile) continue;
      this.addEnemy(types[i], tile.x + 0.5, tile.y + 0.5, p.group, led && i === 0 && !this.defs.enemies[types[i]].boss);
      p.alive++;
    }
  }
}
