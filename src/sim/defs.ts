/** Shapes of the data files that drive combat. Pure types, no logic. */
import type { EliteMod } from './actor';
import type { BishopDefs } from './bishop';
import type { WarmthDefs } from './cold';
import type { LootDefs } from './items';

export type SkillId = 'iceShard' | 'frostNova' | 'blizzard' | 'shatter';

export interface SkillDef {
  name: string;
  description: string;
  /** Level at which she learns it. */
  level: number;
  mana: number;
  /** Seconds before it can be used again. */
  cooldown: number;
  /** Seconds from starting the cast to the effect. */
  windup: number;
  /** Seconds the whole cast takes. */
  duration: number;
  damage: [min: number, max: number];
  /** Share of the weapon's damage each hit adds. All of it unless given. */
  gear?: number;
  /** Chill stacks applied on hit. */
  chill: number;
  knockback: number;
  /** projectile: thrown, standing still. nova: a ring around her. storm: an area that keeps hitting. shatter: frozen enemies explode. */
  kind: 'projectile' | 'nova' | 'storm' | 'shatter';
  /** Tiles per second the projectile or ring travels. */
  speed: number;
  /** Tiles it reaches. */
  range: number;
  radius: number;
  /** Storms: seconds they last, and between hits. */
  lasts?: number;
  every?: number;
  /** Shatter: what reaches enemies around the one that explodes. */
  burst?: { power: number; chill: number };
}

export interface EnemyDef {
  name: string;
  /** Sets how good its loot can be. */
  level: number;
  /** Experience for killing it. */
  xp: number;
  hp: number;
  speed: number;
  radius: number;
  /** Resistance to being knocked back or pushed around. */
  mass: number;
  aggroRange: number;
  /** Gives up the chase beyond this distance. */
  loseRange: number;
  /** Ignores freezing, and thinks for itself. */
  boss?: boolean;
  attack: {
    damage: [min: number, max: number];
    range: number;
    windup: number;
    recover: number;
    cooldown: number;
    /** Ranged attackers back away when the player is closer than this. */
    keepAway?: number;
    projectile?: ShotDef;
  };
  /** Goes off a moment after it dies. */
  deathBlast?: BlastDef;
}

/** Something an enemy sends flying. */
export interface ShotDef {
  kind: 'note' | 'coal' | 'wave';
  speed: number;
  radius: number;
  range: number;
}

export interface BlastDef {
  delay: number;
  radius: number;
  damage: [min: number, max: number];
}

/** Pack leaders: tougher, named, and with a trick or two. */
export interface EliteDefs {
  hp: number;
  power: number;
  /** Experience is multiplied by this. */
  xp: number;
  secondModChance: number;
  names: string[];
  mods: Record<EliteMod, { label: string; color: string }>;
  /** Haste of the frenzied. */
  frenzy: number;
  aura: { radius: number };
  burningBlast: BlastDef;
}

export interface PlayerDef {
  name: string;
  hp: number;
  mana: number;
  manaRegen: number;
  hpRegen: number;
  /** Health per second once she hasn't been hurt for `restingAfter` seconds. */
  hpRegenResting: number;
  restingAfter: number;
  speed: number;
  radius: number;
  respawnDelay: number;
  /** Seconds of safety after rising again. */
  respawnGuard: number;
  maxLevel: number;
  /** Experience to the next level: base + linear × level + square × level². */
  xpCurve: [base: number, linear: number, square: number];
  /** Gained with every level. */
  perLevel: { hp: number; mana: number; damagePct: number };
}

/** A pack of enemies placed on the map. */
export interface SpawnGroup {
  enemies: [type: string, min: number, max: number][];
  /** Its first member is certain to be an elite. */
  elite?: boolean;
  at: [x: number, y: number];
  radius: number;
}

export interface CombatDefs {
  skills: Record<SkillId, SkillDef>;
  enemies: Record<string, EnemyDef>;
  player: PlayerDef;
  warmth: WarmthDefs;
  loot: LootDefs;
  elites: EliteDefs;
  bishop: BishopDefs;
}
