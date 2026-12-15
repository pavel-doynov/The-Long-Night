/** Shapes of the data files that drive combat. Pure types, no logic. */
import type { WarmthDefs } from './cold';
import type { LootDefs } from './items';

export type SkillId = 'iceShard' | 'frostNova';

export interface SkillDef {
  name: string;
  description: string;
  mana: number;
  /** Seconds before it can be used again. */
  cooldown: number;
  /** Seconds from starting the cast to the effect. */
  windup: number;
  /** Seconds the whole cast takes; the caster stands still for it. */
  duration: number;
  damage: [min: number, max: number];
  /** Chill stacks applied on hit. */
  chill: number;
  knockback: number;
  kind: 'projectile' | 'nova';
  /** Tiles per second the projectile or ring travels. */
  speed: number;
  /** Tiles it reaches. */
  range: number;
  radius: number;
}

export interface EnemyDef {
  name: string;
  /** Sets how good its loot can be. */
  level: number;
  hp: number;
  speed: number;
  radius: number;
  /** Resistance to being knocked back or pushed around. */
  mass: number;
  aggroRange: number;
  /** Gives up the chase beyond this distance. */
  loseRange: number;
  attack: { damage: [min: number, max: number]; range: number; windup: number; recover: number; cooldown: number };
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
}

/** A pack of enemies placed on the map. */
export interface SpawnGroup {
  enemy: string;
  count: [min: number, max: number];
  at: [x: number, y: number];
  radius: number;
}

export interface CombatDefs {
  skills: Record<SkillId, SkillDef>;
  enemies: Record<string, EnemyDef>;
  player: PlayerDef;
  warmth: WarmthDefs;
  loot: LootDefs;
}
