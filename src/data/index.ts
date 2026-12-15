import type { CombatDefs } from '../sim/defs';
import type { MapData, TileDef } from '../world/mapLoader';
import affixesJson from './affixes.json';
import enemiesJson from './enemies.json';
import itemsJson from './items.json';
import lootJson from './loot.json';
import villageJson from './maps/village.json';
import playerJson from './player.json';
import skillsJson from './skills.json';
import tilesJson from './tiles.json';
import warmthJson from './warmth.json';

export const TILE_DEFS = tilesJson as Record<string, TileDef>;
export const VILLAGE_MAP = villageJson as unknown as MapData;
export const COMBAT_DEFS = {
  skills: skillsJson,
  enemies: enemiesJson,
  player: playerJson,
  warmth: warmthJson,
  loot: { ...lootJson, bases: itemsJson, affixes: affixesJson },
} as unknown as CombatDefs;
