import type { Grid } from './grid';

export interface Vec2 {
  x: number;
  y: number;
}

const SQRT2 = Math.SQRT2;
// dx, dy, cost
const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

function octile(dx: number, dy: number): number {
  dx = Math.abs(dx);
  dy = Math.abs(dy);
  return dx + dy + (SQRT2 - 2) * Math.min(dx, dy);
}

/** Minimal binary min-heap of grid indices keyed by priority. */
class MinHeap {
  private readonly idx: number[] = [];
  private readonly pri: number[] = [];

  get size(): number {
    return this.idx.length;
  }

  push(i: number, p: number): void {
    let n = this.idx.length;
    this.idx.push(i);
    this.pri.push(p);
    while (n > 0) {
      const parent = (n - 1) >> 1;
      if (this.pri[parent] <= this.pri[n]) break;
      this.swap(n, parent);
      n = parent;
    }
  }

  pop(): number {
    const top = this.idx[0];
    const lastI = this.idx.pop()!;
    const lastP = this.pri.pop()!;
    if (this.idx.length > 0) {
      this.idx[0] = lastI;
      this.pri[0] = lastP;
      let n = 0;
      const len = this.idx.length;
      for (;;) {
        const l = 2 * n + 1;
        const r = l + 1;
        let m = n;
        if (l < len && this.pri[l] < this.pri[m]) m = l;
        if (r < len && this.pri[r] < this.pri[m]) m = r;
        if (m === n) break;
        this.swap(n, m);
        n = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.idx[a], this.idx[b]] = [this.idx[b], this.idx[a]];
    [this.pri[a], this.pri[b]] = [this.pri[b], this.pri[a]];
  }
}

/**
 * A* over tiles with 8-way movement. Diagonal steps may not cut blocked corners.
 * Returns the tiles to walk through (start excluded, goal included), or null if the
 * goal tile itself is blocked. If the goal can't be reached, returns a path to the
 * explored tile closest to it, so clicking into an enclosed area still moves you toward it.
 */
export function findPath(grid: Grid, start: Vec2, goal: Vec2, maxExpanded = 6000): Vec2[] | null {
  const sx = Math.floor(start.x);
  const sy = Math.floor(start.y);
  const gx = Math.floor(goal.x);
  const gy = Math.floor(goal.y);
  if (!grid.isWalkable(gx, gy)) return null;
  if (sx === gx && sy === gy) return [];

  const w = grid.width;
  const n = w * grid.height;
  const g = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new MinHeap();

  const startIdx = sy * w + sx;
  const goalIdx = gy * w + gx;
  g[startIdx] = 0;
  open.push(startIdx, octile(gx - sx, gy - sy));

  let bestIdx = startIdx;
  let bestH = octile(gx - sx, gy - sy);
  let found = false;
  let expanded = 0;

  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goalIdx) {
      found = true;
      break;
    }
    if (++expanded > maxExpanded) break;

    const cx = cur % w;
    const cy = (cur - cx) / w;
    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!grid.isWalkable(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!grid.isWalkable(cx + dx, cy) || !grid.isWalkable(cx, cy + dy))) continue;
      const ni = ny * w + nx;
      if (closed[ni]) continue;
      const ng = g[cur] + cost;
      if (ng < g[ni]) {
        g[ni] = ng;
        came[ni] = cur;
        const h = octile(gx - nx, gy - ny);
        open.push(ni, ng + h);
        if (h < bestH) {
          bestH = h;
          bestIdx = ni;
        }
      }
    }
  }

  const target = found ? goalIdx : bestIdx;
  const path: Vec2[] = [];
  for (let i = target; i !== startIdx && i !== -1; i = came[i]) {
    path.push({ x: i % w, y: Math.floor(i / w) });
  }
  return path.reverse();
}

/**
 * True if a body of the given radius can travel in a straight line from a to b
 * without touching a blocked tile. Samples the segment and its two parallel edges.
 */
export function hasLineOfSight(grid: Grid, a: Vec2, b: Vec2, radius = 0): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return grid.isWalkablePoint(b.x, b.y);
  const steps = Math.ceil(len / 0.1);
  const nx = (-dy / len) * radius;
  const ny = (dx / len) * radius;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    if (!grid.isWalkablePoint(px, py)) return false;
    // Skip the edge checks at the start: the body may already be hugging a wall.
    if (radius > 0 && i > 0) {
      if (!grid.isWalkablePoint(px + nx, py + ny)) return false;
      if (!grid.isWalkablePoint(px - nx, py - ny)) return false;
    }
  }
  return true;
}

/** Closest walkable tile to (tx, ty), searching outward in square rings. */
export function nearestWalkable(grid: Grid, tx: number, ty: number, maxRadius = 15): Vec2 | null {
  if (grid.isWalkable(tx, ty)) return { x: tx, y: ty };
  for (let r = 1; r <= maxRadius; r++) {
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (!grid.isWalkable(tx + dx, ty + dy)) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = { x: tx + dx, y: ty + dy };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Walk to the closest place from which something at `target` is within `range` and in clear view,
 * which may well be on this side of a river or wall. Returns null if there is no such place.
 */
export function planPathToView(grid: Grid, sight: Grid, from: Vec2, target: Vec2, range: number, radius: number, shotRadius: number): Vec2[] | null {
  const w = grid.width;
  const cost = new Float64Array(w * grid.height).fill(Infinity);
  const closed = new Uint8Array(w * grid.height);
  const open = new MinHeap();
  const start = Math.floor(from.y) * w + Math.floor(from.x);
  cost[start] = 0;
  open.push(start, 0);
  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const spot = { x: cx + 0.5, y: cy + 0.5 };
    if (Math.hypot(spot.x - target.x, spot.y - target.y) <= range && hasLineOfSight(sight, spot, target, shotRadius)) {
      return planPath(grid, from, spot, radius);
    }
    for (const [dx, dy, step] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!grid.isWalkable(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!grid.isWalkable(nx, cy) || !grid.isWalkable(cx, ny))) continue;
      const ni = ny * w + nx;
      const c = cost[cur] + step;
      if (closed[ni] || c >= cost[ni]) continue;
      cost[ni] = c;
      open.push(ni, c);
    }
  }
  return null;
}

/**
 * Where to go when a point that can't be stood on is clicked: up to it on this side, rather than
 * around to the other. Returns the point itself if it's fine, or too deep inside something to tell.
 */
export function nearSide(grid: Grid, from: Vec2, to: Vec2, maxBack = 3.5): Vec2 {
  if (grid.isWalkablePoint(to.x, to.y)) return to;
  const d = Math.hypot(from.x - to.x, from.y - to.y);
  for (let back = 0.1; back < Math.min(d, maxBack); back += 0.1) {
    const x = to.x + ((from.x - to.x) * back) / d;
    const y = to.y + ((from.y - to.y) * back) / d;
    if (grid.isWalkablePoint(x, y)) return { x, y };
  }
  return to;
}

/** Keep a point inside its tile far enough from blocked neighbours that a body of `radius` fits. */
function clampInTile(grid: Grid, p: Vec2, radius: number): Vec2 {
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  let { x, y } = p;
  if (!grid.isWalkable(tx - 1, ty)) x = Math.max(x, tx + radius);
  if (!grid.isWalkable(tx + 1, ty)) x = Math.min(x, tx + 1 - radius);
  if (!grid.isWalkable(tx, ty - 1)) y = Math.max(y, ty + radius);
  if (!grid.isWalkable(tx, ty + 1)) y = Math.min(y, ty + 1 - radius);
  return { x, y };
}

/** Drop waypoints that can be skipped with a straight line (greedy string pulling). */
export function smoothPath(grid: Grid, from: Vec2, points: Vec2[], radius: number): Vec2[] {
  const out: Vec2[] = [];
  let anchor = from;
  let i = 0;
  while (i < points.length) {
    let j = i;
    while (j + 1 < points.length && hasLineOfSight(grid, anchor, points[j + 1], radius)) j++;
    out.push(points[j]);
    anchor = points[j];
    i = j + 1;
  }
  return out;
}

/**
 * Plan world-space waypoints from `from` to `to` for a body of `radius`.
 * Clicking a blocked tile walks to the nearest walkable one. Returns [] if there's nowhere to go.
 */
export function planPath(grid: Grid, from: Vec2, to: Vec2, radius = 0.3): Vec2[] {
  let goalTile: Vec2 = { x: Math.floor(to.x), y: Math.floor(to.y) };
  let dest: Vec2;
  if (grid.isWalkable(goalTile.x, goalTile.y)) {
    dest = clampInTile(grid, to, radius);
  } else {
    const n = nearestWalkable(grid, goalTile.x, goalTile.y);
    if (!n) return [];
    goalTile = n;
    dest = { x: n.x + 0.5, y: n.y + 0.5 };
  }

  if (hasLineOfSight(grid, from, dest, radius)) return [dest];

  const tiles = findPath(grid, from, goalTile);
  if (!tiles) return [];
  if (tiles.length === 0) return [dest];

  const pts = tiles.map((t) => ({ x: t.x + 0.5, y: t.y + 0.5 }));
  const last = tiles[tiles.length - 1];
  if (last.x === goalTile.x && last.y === goalTile.y) pts[pts.length - 1] = dest;
  return smoothPath(grid, from, pts, radius);
}
