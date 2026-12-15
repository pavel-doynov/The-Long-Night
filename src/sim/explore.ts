import type { Grid } from '../systems/grid';
import { hasLineOfSight } from '../systems/pathfinding';

/** How far she can make out the shape of a place, tiles. */
const SIGHT = 9;

/**
 * Mark everything that can be seen from a spot on the map, walls included. `isFloor` tells
 * floor from the low walls that can be seen over.
 * Returns the tiles that are new.
 */
export function reveal(explored: Uint8Array, sight: Grid, isFloor: (x: number, y: number) => boolean, x: number, y: number): [x: number, y: number][] {
  const found: [number, number][] = [];
  const mark = (tx: number, ty: number) => {
    if (!sight.inBounds(tx, ty)) return;
    const i = ty * sight.width + tx;
    if (explored[i]) return;
    explored[i] = 1;
    found.push([tx, ty]);
  };
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let ty = cy - SIGHT; ty <= cy + SIGHT; ty++) {
    for (let tx = cx - SIGHT; tx <= cx + SIGHT; tx++) {
      if (!isFloor(tx, ty) || !sight.isWalkable(tx, ty) || Math.hypot(tx + 0.5 - x, ty + 0.5 - y) > SIGHT) continue;
      if (!hasLineOfSight(sight, { x, y }, { x: tx + 0.5, y: ty + 0.5 })) continue;
      // An open tile in view also shows the walls around it.
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx === 0 && dy === 0) || !sight.isWalkable(tx + dx, ty + dy) || !isFloor(tx + dx, ty + dy)) mark(tx + dx, ty + dy);
    }
  }
  return found;
}
