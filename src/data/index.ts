import tilesJson from './tiles.json';
import villageJson from './maps/village.json';
import type { MapData, TileDef } from '../world/mapLoader';

export const TILE_DEFS = tilesJson as Record<string, TileDef>;
export const VILLAGE_MAP = villageJson as unknown as MapData;
