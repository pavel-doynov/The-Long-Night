import { Grid } from '../systems/grid';
import { Rng } from '../sim/rng';

export type PropKind = 'tree' | 'rock' | 'tomb' | 'block' | 'shrine' | 'campfire';

export interface BlockDef {
  height: number;
  wall: string;
  top: string;
  windows?: boolean;
}

export interface TileDef {
  walkable: boolean;
  /** Ground colour drawn under the tile (props stand on it). */
  color: string;
  pattern?: 'furrows' | 'ice' | 'planks' | 'stairs';
  prop?: PropKind;
  block?: BlockDef;
}

type Rect = [x: number, y: number, w: number, h: number];
type Cell = [x: number, y: number];

export type MapLayer =
  | { tile: string; border: number }
  | { tile: string; rect: Rect }
  | { tile: string; points: Cell[] }
  | { scatter: string; rect: Rect; density: number; on?: string };

export interface MapMarkers {
  spawn: [number, number];
  shrine: Cell;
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
}

export interface LevelMap {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Tile id per cell, row-major. */
  tiles: string[];
  /** Stable per-cell random byte, used for visual variety (tree shape, windows...). */
  variant: Uint8Array;
  grid: Grid;
  markers: MapMarkers;
}

/** Scattered props keep this distance (in tiles) from markers so spawn points and shrines stay clear. */
const MARKER_CLEARANCE = 2.5;

/** Build a playable map from handcrafted layer data. Pure and deterministic for a given seed. */
export function loadMap(data: MapData, defs: Record<string, TileDef>): LevelMap {
  const { width: w, height: h } = data;
  const tiles: string[] = new Array(w * h).fill(data.fill);
  const rng = new Rng(data.seed);

  const check = (id: string) => {
    if (!defs[id]) throw new Error(`Map "${data.id}" uses unknown tile "${id}"`);
  };
  const set = (x: number, y: number, id: string) => {
    if (x >= 0 && y >= 0 && x < w && y < h) tiles[y * w + x] = id;
  };
  const get = (x: number, y: number) => tiles[y * w + x];

  const m = data.markers;
  const markerCells: Cell[] = [
    [Math.floor(m.spawn[0]), Math.floor(m.spawn[1])],
    m.shrine,
    m.crypt,
    ...m.campfires,
  ];
  const nearMarker = (x: number, y: number) =>
    markerCells.some(([mx, my]) => Math.hypot(mx - x, my - y) < MARKER_CLEARANCE);

  check(data.fill);
  for (const layer of data.layers) {
    if ('scatter' in layer) {
      check(layer.scatter);
      const on = layer.on ?? data.fill;
      const [rx, ry, rw, rh] = layer.rect;
      for (let y = ry; y < ry + rh; y++) {
        for (let x = rx; x < rx + rw; x++) {
          // Roll for every cell, even ones we skip, so editing one area doesn't reshuffle the others.
          const roll = rng.next();
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          if (get(x, y) !== on || nearMarker(x, y)) continue;
          if (roll < layer.density) set(x, y, layer.scatter);
        }
      }
    } else if ('border' in layer) {
      check(layer.tile);
      const b = layer.border;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (x < b || y < b || x >= w - b || y >= h - b) set(x, y, layer.tile);
        }
      }
    } else if ('rect' in layer) {
      check(layer.tile);
      const [rx, ry, rw, rh] = layer.rect;
      for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) set(x, y, layer.tile);
    } else {
      check(layer.tile);
      for (const [x, y] of layer.points) set(x, y, layer.tile);
    }
  }

  set(m.shrine[0], m.shrine[1], 'shrine');
  set(m.crypt[0], m.crypt[1], 'crypt');
  for (const [x, y] of m.campfires) set(x, y, 'campfire');

  const variant = new Uint8Array(w * h);
  for (let i = 0; i < variant.length; i++) variant[i] = rng.int(0, 255);

  const grid = new Grid(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) grid.setBlocked(x, y, !defs[get(x, y)].walkable);
  }

  return { id: data.id, name: data.name, width: w, height: h, tiles, variant, grid, markers: m };
}
