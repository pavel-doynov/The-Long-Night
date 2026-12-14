import { describe, expect, it } from 'vitest';
import { Grid } from '../src/systems/grid';
import { findPath, hasLineOfSight, nearestWalkable, planPath, type Vec2 } from '../src/systems/pathfinding';

/** Every step of a tile path is to an adjacent walkable tile and never cuts a blocked corner. */
function expectValidTilePath(grid: Grid, start: Vec2, path: Vec2[]) {
  let prev = start;
  for (const p of path) {
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    expect(Math.max(Math.abs(dx), Math.abs(dy))).toBe(1);
    expect(grid.isWalkable(p.x, p.y)).toBe(true);
    if (dx !== 0 && dy !== 0) {
      expect(grid.isWalkable(prev.x + dx, prev.y)).toBe(true);
      expect(grid.isWalkable(prev.x, prev.y + dy)).toBe(true);
    }
    prev = p;
  }
}

describe('findPath', () => {
  it('walks a straight line in open space', () => {
    const g = Grid.fromAscii(['.....', '.....', '.....']);
    const path = findPath(g, { x: 0, y: 1 }, { x: 4, y: 1 })!;
    expect(path).toHaveLength(4);
    expect(path.at(-1)).toEqual({ x: 4, y: 1 });
  });

  it('goes around a wall', () => {
    const g = Grid.fromAscii([
      '.......', //
      '...#...',
      '...#...',
      '...#...',
      '.......',
    ]);
    const start = { x: 1, y: 2 };
    const path = findPath(g, start, { x: 5, y: 2 })!;
    expect(path.at(-1)).toEqual({ x: 5, y: 2 });
    expectValidTilePath(g, start, path);
  });

  it('never squeezes diagonally between two blocked tiles', () => {
    const g = Grid.fromAscii([
      '#.', //
      '.#',
    ]);
    // (0,1) -> (1,0) would need a diagonal step through a blocked corner; there is no other way.
    const path = findPath(g, { x: 0, y: 1 }, { x: 1, y: 0 })!;
    expect(path.at(-1)).not.toEqual({ x: 1, y: 0 });
  });

  it('returns null when the goal tile is blocked', () => {
    const g = Grid.fromAscii(['..#']);
    expect(findPath(g, { x: 0, y: 0 }, { x: 2, y: 0 })).toBeNull();
  });

  it('heads for the closest reachable tile when the goal is walled off', () => {
    const g = Grid.fromAscii([
      '.....#...', //
      '.....#.x.',
      '.....#...',
    ]);
    const path = findPath(g, { x: 0, y: 1 }, { x: 7, y: 1 })!;
    expect(path.at(-1)!.x).toBe(4);
  });
});

describe('line of sight and nearest walkable', () => {
  const g = Grid.fromAscii([
    '.....', //
    '..#..',
    '.....',
  ]);

  it('is blocked by a wall in between', () => {
    expect(hasLineOfSight(g, { x: 0.5, y: 1.5 }, { x: 4.5, y: 1.5 })).toBe(false);
    expect(hasLineOfSight(g, { x: 0.5, y: 0.5 }, { x: 4.5, y: 0.5 })).toBe(true);
  });

  it('accounts for body radius', () => {
    // A line along row 0 passes just above the wall at (2,1); a fat body clips it.
    expect(hasLineOfSight(g, { x: 0.5, y: 0.8 }, { x: 4.5, y: 0.8 }, 0)).toBe(true);
    expect(hasLineOfSight(g, { x: 0.5, y: 0.8 }, { x: 4.5, y: 0.8 }, 0.3)).toBe(false);
  });

  it('finds the closest walkable tile', () => {
    expect(nearestWalkable(g, 2, 1)).not.toBeNull();
    const n = nearestWalkable(g, 2, 1)!;
    expect(Math.abs(n.x - 2) + Math.abs(n.y - 1)).toBe(1);
  });
});

describe('planPath', () => {
  const g = Grid.fromAscii([
    '..........', //
    '....#.....',
    '....#.....',
    '....#.....',
    '..........',
  ]);

  it('goes straight when nothing is in the way', () => {
    const wp = planPath(g, { x: 0.5, y: 0.5 }, { x: 3.5, y: 0.5 });
    expect(wp).toHaveLength(1);
  });

  it('routes around obstacles with every leg clear', () => {
    const from = { x: 2.5, y: 2.5 };
    const wp = planPath(g, from, { x: 7.5, y: 2.5 }, 0.3);
    expect(wp.length).toBeGreaterThan(1);
    expect(wp.at(-1)).toEqual({ x: 7.5, y: 2.5 });
    let prev = from;
    for (const p of wp) {
      expect(hasLineOfSight(g, prev, p, 0)).toBe(true);
      prev = p;
    }
  });

  it('walks to a neighbouring tile when the target is blocked', () => {
    const wp = planPath(g, { x: 0.5, y: 2.5 }, { x: 4.5, y: 2.5 });
    const end = wp.at(-1)!;
    expect(g.isWalkablePoint(end.x, end.y)).toBe(true);
    expect(Math.hypot(end.x - 4.5, end.y - 2.5)).toBeLessThanOrEqual(1.01);
  });
});
