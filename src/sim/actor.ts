import type { Vec2 } from '../systems/pathfinding';
import type { SkillId } from './defs';
import type { Inventory } from './inventory';
import { emptyStats, type Stats } from './stats';

export interface CastState {
  skill: SkillId;
  /** Aim point in world tiles. */
  x: number;
  y: number;
  time: number;
  fired: boolean;
}

/** idle: near home. chase: after the player. windup/recover: around a strike. return: going home. */
export type AiMode = 'idle' | 'chase' | 'windup' | 'recover' | 'return';

export type EliteMod = 'frenzied' | 'burning' | 'frostbound';

export interface AiState {
  mode: AiMode;
  /** Seconds left in the current timed mode, or until the next idle wander. */
  timer: number;
  /** Seconds until it may strike again. */
  attackCooldown: number;
  /** Seconds until it re-plans its route. */
  repath: number;
  homeX: number;
  homeY: number;
  /** Packs share a group: anger one and they all come. */
  group: number;
  /** Bosses: the attack under way, time until each can be used again, and their temper. */
  move: string | null;
  cooldowns: Record<string, number>;
  awake: boolean;
  enraged: boolean;
}

export interface Actor {
  id: number;
  kind: 'player' | 'enemy';
  /** Key into the enemy data, or 'player'. */
  type: string;
  name: string;
  x: number;
  y: number;
  /** Position at the start of the last step, for render interpolation. */
  prevX: number;
  prevY: number;
  radius: number;
  /** Top speed, tiles per second, before slows. */
  speed: number;
  /** Fraction of top speed it wants to use (wandering is slower than chasing). */
  pace: number;
  /** Current speed, tiles per second. */
  vel: number;
  path: Vec2[];
  moving: boolean;
  /** Direction it faces in world space (unit vector). */
  dirX: number;
  dirY: number;
  mass: number;
  /** Damage dealt is multiplied by this. */
  power: number;
  /** How fast it acts: 1 is normal. */
  haste: number;
  level: number;
  /** Players: experience gathered towards the next level. */
  xp: number;
  /** What makes it an elite, if it is one. */
  elite: EliteMod[];
  boss: boolean;
  /** Called up by a boss: worth nothing, and dies with him. */
  summoned: boolean;
  /** Seconds left being slowed by something nearby. */
  slowed: number;
  /** Knockback velocity, tiles per second, fading out. */
  knockX: number;
  knockY: number;

  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  dead: boolean;
  /** Seconds since it died. */
  deadTime: number;
  /** Seconds since it last took damage. */
  sinceHurt: number;
  /** Seconds it can't be hurt (after respawning). */
  guard: number;

  /** Players only: 0 is freezing to death. */
  warmth: number;
  /** Near a source of heat. */
  warming: boolean;
  /** Low on warmth: slower, and hurt more. */
  cold: boolean;
  /** Seconds towards the next bite of frost once warmth has run out. */
  frostbite: number;

  /** Chill stacks, and seconds until they wear off. */
  chill: number;
  chillTime: number;
  /** Seconds left frozen solid. */
  frozen: number;

  cooldowns: Partial<Record<SkillId, number>>;
  cast: CastState | null;
  /** A spell asked for while she was busy, and how long it stays wanted (seconds). */
  queued: { skill: SkillId; x: number; y: number; left: number } | null;
  /** Enemy the player has been told to attack, until one shot is fired. */
  attackTarget: number | null;
  /** A drop or lantern the player is walking over to use. */
  interactTarget: number | null;
  ai: AiState | null;
  inventory: Inventory | null;
  /** Totals from everything worn. */
  stats: Stats;
}

type Required = Pick<Actor, 'id' | 'kind' | 'type' | 'name' | 'x' | 'y' | 'radius' | 'speed' | 'hp'>;

export function createActor(init: Required & Partial<Actor>): Actor {
  return {
    prevX: init.x,
    prevY: init.y,
    pace: 1,
    vel: 0,
    path: [],
    moving: false,
    dirX: Math.SQRT1_2,
    dirY: Math.SQRT1_2,
    mass: 1,
    power: 1,
    haste: 1,
    level: 1,
    xp: 0,
    elite: [],
    boss: false,
    summoned: false,
    slowed: 0,
    knockX: 0,
    knockY: 0,
    maxHp: init.hp,
    mana: 0,
    maxMana: 0,
    dead: false,
    deadTime: 0,
    sinceHurt: 999,
    guard: 0,
    warmth: 0,
    warming: false,
    cold: false,
    frostbite: 0,
    chill: 0,
    chillTime: 0,
    frozen: 0,
    cooldowns: {},
    cast: null,
    queued: null,
    attackTarget: null,
    interactTarget: null,
    ai: null,
    inventory: null,
    stats: emptyStats(),
    ...init,
  };
}
