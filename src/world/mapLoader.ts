import { Grid } from '../systems/grid';
import type { SpawnGroup } from '../sim/defs';
import { Rng } from '../sim/rng';

export type PropKind =
  | 'tree'
  | 'rock'
  | 'tomb'
  | 'well'
  | 'stall'
  | 'lamp'
  | 'crate'
  | 'barrel'
  | 'shrine'
  | 'campfire'
  | 'bridge'
  | 'crypt';

export interface TileDef {
  walkable: boolean;
  /** Blocks walking but not sight or projectiles (ice, crates, graves, thin posts). */
  low?: boolean;
  /** Ground colour painted under the tile (props stand on it). */
  color: string;
  pattern?: 'furrows' | 'ice';
  prop?: PropKind;
}

export type StructureKind = 'house' | 'church';
export type DecorKind = 'shrub' | 'grass';

type Rect = [x: number, y: number, w: number, h: number];
type Cell = [x: number, y: number];

export type MapLayer =
  | { tile: string; border: number }
  | { tile: string; rect: Rect }
  | { tile: string; points: Cell[] }
  | { scatter: string; rect: Rect; density: number; on?: string }
  | { structure: StructureKind; rect: Rect }
  | { decor: DecorKind; rect: Rect; density: number };

/** A lantern shrine: dark until a player lights it, then a waypoint. */
export interface LanternMark {
  /** Stable name for saves. */
  key: string;
  name: string;
  at: Cell;
}

export interface MapMarkers {
  spawn: [number, number];
  lanterns: LanternMark[];
  crypt: Cell;
  campfires: Cell[];
}

export interface MapData {
  id: string;
  name: string;
  width: number;
  height: number;
  seed: number;
  fill: string;
  layers: MapLayer[];
  markers: MapMarkers;
  spawns?: SpawnGroup[];
}

/** A multi-tile building. Its footprint is blocked; it's drawn as one sprite. */
export interface Structure {
  kind: StructureKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Seed for its look (wall colour, which windows are lit...). */
  seed: number;
}

/** Small walk-through decoration (dead grass, shrubs). Purely visual. */
export interface Decor {
  kind: DecorKind;
  x: number;
  y: number;
  variant: number;
}

export interface LevelMap {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Tile id per cell, row-major. */
  tiles: string[];
  /** Stable per-cell random byte, used for visual variety (tree shape, rotation...). */
  variant: Uint8Array;
  grid: Grid;
  /** Like `grid`, but only things tall enough to stop sight and projectiles. */
  sight: Grid;
  markers: MapMarkers;
  spawns: SpawnGroup[];
  structures: Structure[];
  decor: Decor[];
}

/** Scattered things keep this distance (in tiles) from markers so spawn points and shrines stay clear. */
const MARKER_CLEARANCE = 2.5;
export const STRUCTURE_TILE = 'structure';

/** Build a playable map from handcrafted layer data. Pure and deterministic for a given seed. */
export function loadMap(data: MapData, defs: Record<string, TileDef>): LevelMap {
  const { width: w, height: h } = data;
  const tiles: string[] = new Array(w * h).fill(data.fill);
  const rng = new Rng(data.seed);
  const structures: Structure[] = [];
  const decor: Decor[] = [];

  const check = (id: string) => {
    if (!defs[id]) throw new Error(`Map "${data.id}" uses unknown tile "${id}"`);
  };
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  const set = (x: number, y: number, id: string) => {
    if (inside(x, y)) tiles[y * w + x] = id;
  };
  const get = (x: number, y: number) => tiles[y * w + x];
  const eachCell = ([rx, ry, rw, rh]: Rect, fn: (x: number, y: number) => void) => {
    for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) fn(x, y);
  };

  const m = data.markers;
  const markerCells: Cell[] = [
    [Math.floor(m.spawn[0]), Math.floor(m.spawn[1])],
    ...m.lanterns.map((l) => l.at),
    m.crypt,
    ...m.campfires,
  ];
  const nearMarker = (x: number, y: number) =>
    markerCells.some(([mx, my]) => Math.hypot(mx - x, my - y) < MARKER_CLEARANCE);

  check(data.fill);
  check(STRUCTURE_TILE);
  for (const layer of data.layers) {
    if ('scatter' in layer) {
      check(layer.scatter);
      const on = layer.on ?? data.fill;
      eachCell(layer.rect, (x, y) => {
        // Roll for every cell, even ones we skip, so editing one area doesn't reshuffle the others.
        const roll = rng.next();
        if (!inside(x, y) || get(x, y) !== on || nearMarker(x, y)) return;
        if (roll < layer.density) set(x, y, layer.scatter);
      });
    } else if ('decor' in layer) {
      eachCell(layer.rect, (x, y) => {
        const roll = rng.next();
        const jx = rng.range(0.2, 0.8);
        const jy = rng.range(0.2, 0.8);
        const variant = rng.int(0, 255);
        if (!inside(x, y) || get(x, y) !== data.fill || nearMarker(x, y)) return;
        if (roll < layer.density) decor.push({ kind: layer.decor, x: x + jx, y: y + jy, variant });
      });
    } else if ('structure' in layer) {
      const [x, y, sw, sh] = layer.rect;
      structures.push({ kind: layer.structure, x, y, w: sw, h: sh, seed: rng.int(0, 0x7fffffff) });
      eachCell(layer.rect, (cx, cy) => set(cx, cy, STRUCTURE_TILE));
    } else if ('border' in layer) {
      check(layer.tile);
      const b = layer.border;
      eachCell([0, 0, w, h], (x, y) => {
        if (x < b || y < b || x >= w - b || y >= h - b) set(x, y, layer.tile);
      });
    } else if ('rect' in layer) {
      check(layer.tile);
      eachCell(layer.rect, (x, y) => set(x, y, layer.tile));
    } else {
      check(layer.tile);
      for (const [x, y] of layer.points) set(x, y, layer.tile);
    }
  }

  for (const l of m.lanterns) set(l.at[0], l.at[1], 'shrine');
  set(m.crypt[0], m.crypt[1], 'crypt');
  for (const [x, y] of m.campfires) set(x, y, 'campfire');

  const variant = new Uint8Array(w * h);
  for (let i = 0; i < variant.length; i++) variant[i] = rng.int(0, 255);

  const grid = new Grid(w, h);
  const sight = new Grid(w, h);
  eachCell([0, 0, w, h], (x, y) => {
    const def = defs[get(x, y)];
    grid.setBlocked(x, y, !def.walkable);
    sight.setBlocked(x, y, !def.walkable && !def.low);
  });

  // Decor scattered before later layers may now sit under a building or prop: drop those.
  const kept = decor.filter((d) => get(Math.floor(d.x), Math.floor(d.y)) === data.fill);

  return { id: data.id, name: data.name, width: w, height: h, tiles, variant, grid, sight, markers: m, spawns: data.spawns ?? [], structures, decor: kept };
}
