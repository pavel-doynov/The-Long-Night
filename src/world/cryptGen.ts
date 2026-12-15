import type { SpawnGroup } from '../sim/defs';
import { Rng } from '../sim/rng';
import { Grid } from '../systems/grid';

export interface CryptFloorDef {
  title: string;
  /** Width and height in tiles. */
  size: number;
  /** Rooms to aim for, not counting the boss's. */
  rooms: number;
  /** Presents lying about, waiting to be found. */
  gifts: number;
  eliteChance: number;
  /** Name of a lantern by the entrance, if there is one. */
  lantern?: string;
  boss?: string;
  packs: { weight: number; enemies: [type: string, min: number, max: number][] }[];
}

export interface CryptDef {
  name: string;
  floors: CryptFloorDef[];
}

export interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'start' | 'exit' | 'boss' | 'normal';
}

type Cell = [x: number, y: number];

export interface CryptFloor {
  width: number;
  height: number;
  /** 1 where there's floor, 0 for solid stone. */
  floor: Uint8Array;
  rooms: Room[];
  grid: Grid;
  /** What stops sight and thrown things: low walls, coffins and braziers don't. */
  sight: Grid;
  stairsUp: { at: Cell; stand: Cell };
  stairsDown: { at: Cell; stand: Cell } | null;
  lantern: Cell | null;
  pillars: Cell[];
  coffins: Cell[];
  braziers: Cell[];
  /** The Bishop's altar, against the far wall of his room. */
  altar: Cell | null;
  /** Walk-through clutter. */
  decor: { kind: 'bones' | 'candles' | 'rubble'; x: number; y: number; variant: number }[];
  spawns: SpawnGroup[];
  gifts: Cell[];
}

const BOSS_ROOM = 15;
/** Solid stone kept between rooms. */
const GAP = 3;
const EDGE = 3;
const CORRIDOR = 2;

/** Generate a crypt floor. The same seed always gives the same floor, and every floor can be finished. */
export function generateCrypt(def: CryptFloorDef, seed: number): CryptFloor {
  for (let attempt = 0; attempt < 60; attempt++) {
    const floor = tryGenerate(def, new Rng(seed + attempt * 7919));
    if (floor) return floor;
  }
  throw new Error(`Could not generate "${def.title}" from seed ${seed}`);
}

function tryGenerate(def: CryptFloorDef, rng: Rng): CryptFloor | null {
  const size = def.size;
  const rooms: Room[] = [];

  if (def.boss) {
    // Somewhere along the far side, leaving the rest of the map for the way there.
    const at = rng.int(EDGE, size - EDGE - BOSS_ROOM);
    const far = size - EDGE - BOSS_ROOM;
    const [x, y] = rng.chance(0.5) ? [at, rng.chance(0.5) ? EDGE : far] : [rng.chance(0.5) ? EDGE : far, at];
    rooms.push({ x, y, w: BOSS_ROOM, h: BOSS_ROOM, kind: 'boss' });
  }
  const wanted = def.rooms + rooms.length;
  for (let i = 0; i < 400 && rooms.length < wanted; i++) {
    const w = rng.int(7, 11);
    const h = rng.int(7, 11);
    const r: Room = { x: rng.int(EDGE, size - EDGE - w), y: rng.int(EDGE, size - EDGE - h), w, h, kind: 'normal' };
    const clash = rooms.some((o) => r.x < o.x + o.w + GAP && o.x < r.x + r.w + GAP && r.y < o.y + o.h + GAP && o.y < r.y + r.h + GAP);
    if (!clash) rooms.push(r);
  }
  if (rooms.length < Math.max(4, wanted - 2)) return null;

  const floor = new Uint8Array(size * size);
  const dig = (x: number, y: number) => {
    if (x >= EDGE && y >= EDGE && x < size - EDGE && y < size - EDGE) floor[y * size + x] = 1;
  };
  const isFloor = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && floor[y * size + x] === 1;
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) dig(x, y);
  connect(rooms, rng, dig);

  // Enter as far as possible from where you need to get to.
  const boss = rooms.find((r) => r.kind === 'boss');
  const start = boss ? farthest(rooms, boss, isFloor, size) : rng.pick(rooms);
  start.kind = 'start';
  const exit = boss ? null : farthest(rooms, start, isFloor, size);
  if (exit) {
    if (exit === start) return null;
    exit.kind = 'exit';
  }

  const grid = new Grid(size, size);
  const sight = new Grid(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      grid.setBlocked(x, y, !isFloor(x, y));
      sight.setBlocked(x, y, !isFloor(x, y) && wallHeight(isFloor, x, y) !== 'low');
    }
  }
  /** Reserve a tile for something you can't walk through. */
  const block = ([x, y]: Cell, tall = false) => {
    grid.setBlocked(x, y, true);
    if (tall) sight.setBlocked(x, y, true);
  };
  /** Tiles along a room's back walls with solid wall behind them, so nothing stands in a doorway. */
  const backWall = (r: Room): Cell[] => {
    const cells: Cell[] = [];
    for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
      if (!isFloor(x - 1, r.y - 1) && !isFloor(x, r.y - 1) && !isFloor(x + 1, r.y - 1)) cells.push([x, r.y]);
    }
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) {
      if (!isFloor(r.x - 1, y - 1) && !isFloor(r.x - 1, y) && !isFloor(r.x - 1, y + 1)) cells.push([r.x, y]);
    }
    return cells;
  };
  const free = (x: number, y: number) => grid.isWalkable(x, y);
  const centre = (r: Room): Cell => [r.x + (r.w >> 1), r.y + (r.h >> 1)];

  // Stairs up stand against a back wall of the first room.
  const entry = backWall(start).filter(([x, y]) => x > start.x + 1 || y > start.y + 1);
  if (entry.length === 0) return null;
  const up = rng.pick(entry);
  block(up);
  const upStand: Cell = up[1] === start.y ? [up[0], up[1] + 1] : [up[0] + 1, up[1]];

  let stairsDown: CryptFloor['stairsDown'] = null;
  if (exit) {
    const at = centre(exit);
    block(at);
    stairsDown = { at, stand: [at[0], at[1] + 1] };
  }

  let lantern: Cell | null = null;
  if (def.lantern) {
    lantern = centre(start);
    if (lantern[0] === upStand[0] && lantern[1] === upStand[1]) return null;
    block(lantern);
  }

  let altar: Cell | null = null;
  const pillars: Cell[] = [];
  const braziers: Cell[] = [];
  const coffins: Cell[] = [];
  if (boss) {
    altar = [boss.x + (boss.w >> 1), boss.y + 1];
    if (!free(...altar)) return null;
    block(altar);
    for (const dx of [3, boss.w - 4]) for (const dy of [4, boss.h - 5]) pillars.push([boss.x + dx, boss.y + dy]);
    for (const [dx, dy] of [[5, 1], [boss.w - 6, 1], [1, 7], [boss.w - 2, 7]]) braziers.push([boss.x + dx, boss.y + dy]);
  }
  for (const r of rooms) {
    if (r.kind === 'boss') continue;
    if (r.w >= 9 && r.h >= 9 && r.kind === 'normal' && rng.chance(0.65)) {
      for (const dx of [2, r.w - 3]) for (const dy of [2, r.h - 3]) pillars.push([r.x + dx, r.y + dy]);
    }
    const wall = shuffled(backWall(r), rng).filter(([x, y]) => free(x, y) && Math.hypot(x - upStand[0], y - upStand[1]) > 1.6);
    for (const c of wall.splice(0, r.kind === 'start' || r.w * r.h > 70 ? 2 : 1)) braziers.push(c);
    if (r.kind !== 'start') for (const c of wall.splice(0, rng.int(0, 3))) coffins.push(c);
  }
  for (const c of pillars) block(c, true);
  for (const c of [...braziers, ...coffins]) block(c);

  if (!allReachable(grid, upStand)) return null;

  const decor: CryptFloor['decor'] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const roll = rng.next();
      if (!free(x, y) || roll > 0.07) continue;
      const kind = roll < 0.028 ? 'bones' : roll < 0.045 ? 'candles' : 'rubble';
      decor.push({ kind, x: x + rng.range(0.2, 0.8), y: y + rng.range(0.2, 0.8), variant: rng.int(0, 255) });
    }
  }

  const spawns: SpawnGroup[] = [];
  const total = def.packs.reduce((s, p) => s + p.weight, 0);
  for (const r of rooms) {
    if (r.kind === 'start') continue;
    const [cx, cy] = centre(r);
    if (r.kind === 'boss') {
      spawns.push({ enemies: [[def.boss!, 1, 1]], at: [cx, r.y + 4], radius: 0 });
      continue;
    }
    let pick = rng.next() * total;
    const pack = def.packs.find((p) => (pick -= p.weight) < 0) ?? def.packs[0];
    spawns.push({ enemies: pack.enemies, at: [cx, cy], radius: Math.min(r.w, r.h) / 2 - 1.5 });
  }
  // At least one pack on every floor has a leader worth hunting.
  const led = spawns.filter((s) => s.enemies[0][0] !== def.boss);
  if (led.length > 0) rng.pick(led).elite = true;

  // Gifts wait in rooms off the beaten track.
  const quiet = shuffled(rooms.filter((r) => r.kind === 'normal'), rng).sort((a, b) => doors(a, isFloor) - doors(b, isFloor));
  const gifts: Cell[] = [];
  for (const r of quiet.slice(0, def.gifts)) {
    const spot = shuffled(cellsOf(r), rng).find(([x, y]) => free(x, y) && x > r.x && y > r.y && x < r.x + r.w - 1 && y < r.y + r.h - 1);
    if (spot) gifts.push(spot);
  }

  return {
    width: size,
    height: size,
    floor,
    rooms,
    grid,
    sight,
    stairsUp: { at: up, stand: upStand },
    stairsDown,
    lantern,
    pillars,
    coffins,
    braziers,
    altar,
    decor,
    spawns,
    gifts,
  };
}

/**
 * How high the stone at a tile stands. Walls with floor behind them (further from the viewer) are
 * cut low so they don't hide it, and what looks low can be seen and shot over. Null if it's out of view.
 */
export function wallHeight(isFloor: (x: number, y: number) => boolean, x: number, y: number): 'low' | 'tall' | null {
  if (isFloor(x - 1, y) || isFloor(x, y - 1) || isFloor(x - 1, y - 1)) return 'low';
  if (isFloor(x + 1, y) || isFloor(x, y + 1) || isFloor(x + 1, y + 1) || isFloor(x + 1, y - 1) || isFloor(x - 1, y + 1)) return 'tall';
  return null;
}

function cellsOf(r: Room): Cell[] {
  const out: Cell[] = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push([x, y]);
  return out;
}

function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Roughly how open a room is: floor tiles just outside its walls. */
function doors(r: Room, isFloor: (x: number, y: number) => boolean): number {
  let n = 0;
  for (let x = r.x; x < r.x + r.w; x++) n += +isFloor(x, r.y - 1) + +isFloor(x, r.y + r.h);
  for (let y = r.y; y < r.y + r.h; y++) n += +isFloor(r.x - 1, y) + +isFloor(r.x + r.w, y);
  return n;
}

/** Join every room with corridors: the shortest network, plus a couple of loops so you can be chased in circles. */
function connect(rooms: Room[], rng: Rng, dig: (x: number, y: number) => void): void {
  const mid = (r: Room) => ({ x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) });
  const dist = (a: Room, b: Room) => Math.abs(mid(a).x - mid(b).x) + Math.abs(mid(a).y - mid(b).y);
  const corridor = (a: Room, b: Room) => {
    const p = mid(a);
    const q = mid(b);
    const alongX = (y: number) => {
      for (let x = Math.min(p.x, q.x); x <= Math.max(p.x, q.x) + CORRIDOR - 1; x++) for (let k = 0; k < CORRIDOR; k++) dig(x, y + k);
    };
    const alongY = (x: number) => {
      for (let y = Math.min(p.y, q.y); y <= Math.max(p.y, q.y) + CORRIDOR - 1; y++) for (let k = 0; k < CORRIDOR; k++) dig(x + k, y);
    };
    if (rng.chance(0.5)) {
      alongX(p.y);
      alongY(q.x);
    } else {
      alongY(p.x);
      alongX(q.y);
    }
  };

  const normal = rooms.filter((r) => r.kind !== 'boss');
  const joined = [normal[0]];
  const waiting = normal.slice(1);
  const links = new Set<string>();
  const link = (a: Room, b: Room) => {
    links.add([rooms.indexOf(a), rooms.indexOf(b)].sort((x, y) => x - y).join());
    corridor(a, b);
  };
  while (waiting.length > 0) {
    let best: [Room, Room] = [joined[0], waiting[0]];
    for (const a of joined) for (const b of waiting) if (dist(a, b) < dist(...best)) best = [a, b];
    link(...best);
    joined.push(best[1]);
    waiting.splice(waiting.indexOf(best[1]), 1);
  }
  for (let i = 0, added = 0; i < 20 && added < 2; i++) {
    const a = rng.pick(normal);
    const b = rng.pick(normal);
    const key = [rooms.indexOf(a), rooms.indexOf(b)].sort((x, y) => x - y).join();
    if (a === b || links.has(key) || dist(a, b) > 26) continue;
    link(a, b);
    added++;
  }
  // One way in to the boss.
  const boss = rooms.find((r) => r.kind === 'boss');
  if (boss) corridor([...normal].sort((a, b) => dist(a, boss) - dist(b, boss))[0], boss);
}

/** Walking distance from a room's middle to everywhere. */
function distances(from: Room, isFloor: (x: number, y: number) => boolean, size: number): Int32Array {
  const d = new Int32Array(size * size).fill(-1);
  const queue = [(from.y + (from.h >> 1)) * size + from.x + (from.w >> 1)];
  d[queue[0]] = 0;
  for (let i = 0; i < queue.length; i++) {
    const x = queue[i] % size;
    const y = (queue[i] - x) / size;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const n = ny * size + nx;
      if (!isFloor(nx, ny) || d[n] >= 0) continue;
      d[n] = d[queue[i]] + 1;
      queue.push(n);
    }
  }
  return d;
}

function farthest(rooms: Room[], from: Room, isFloor: (x: number, y: number) => boolean, size: number): Room {
  const d = distances(from, isFloor, size);
  const at = (r: Room) => d[(r.y + (r.h >> 1)) * size + r.x + (r.w >> 1)];
  return rooms.filter((r) => r !== from).reduce((best, r) => (at(r) > at(best) ? r : best));
}

/** True if every walkable tile can be walked to from here. */
export function allReachable(grid: Grid, [sx, sy]: readonly [number, number]): boolean {
  if (!grid.isWalkable(sx, sy)) return false;
  const seen = new Uint8Array(grid.width * grid.height);
  const queue: [number, number][] = [[sx, sy]];
  seen[sy * grid.width + sx] = 1;
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as [number, number][]) {
      if (!grid.isWalkable(nx, ny) || seen[ny * grid.width + nx]) continue;
      seen[ny * grid.width + nx] = 1;
      queue.push([nx, ny]);
    }
  }
  let walkable = 0;
  for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) if (grid.isWalkable(x, y)) walkable++;
  return walkable === queue.length;
}
