import { describe, expect, it } from 'vitest';
import { COMBAT_DEFS, TILE_DEFS, VILLAGE_MAP } from '../src/data';
import { Grid } from '../src/systems/grid';
import { findPath } from '../src/systems/pathfinding';
import { World } from '../src/sim/world';
import { loadMap } from '../src/world/mapLoader';

function runUntilStopped(world: World, maxTicks = 5000) {
  for (let i = 0; i < maxTicks; i++) {
    world.step();
    if ([...world.actors.values()].every((a) => a.path.length === 0)) return i;
  }
  throw new Error('actors never stopped');
}

describe('World movement', () => {
  it('moves the player to the clicked point without entering walls', () => {
    const grid = Grid.fromAscii([
      '..........', //
      '....#.....',
      '....#.....',
      '....#.....',
      '..........',
    ]);
    const world = new World(grid, 1, { defs: COMBAT_DEFS });
    const p = world.addPlayer(1.5, 2.5);
    world.enqueue({ type: 'moveTo', actorId: p.id, x: 8.5, y: 2.5 });
    for (let i = 0; i < 600 && (i === 0 || p.path.length > 0); i++) {
      world.step();
      expect(grid.isWalkablePoint(p.x, p.y)).toBe(true);
    }
    expect(p.x).toBeCloseTo(8.5, 5);
    expect(p.y).toBeCloseTo(2.5, 5);
  });

  it('is deterministic: same commands, same result', () => {
    const run = () => {
      const map = loadMap(VILLAGE_MAP, TILE_DEFS);
      const world = new World(map.grid, 5, { defs: COMBAT_DEFS });
      const p = world.addPlayer(...map.markers.spawn);
      world.enqueue({ type: 'moveTo', actorId: p.id, x: 20.3, y: 28.7 });
      runUntilStopped(world);
      world.enqueue({ type: 'moveTo', actorId: p.id, x: 10.1, y: 31.2 });
      runUntilStopped(world);
      return [p.x, p.y, world.tick];
    };
    expect(run()).toEqual(run());
  });
});

describe('Village map', () => {
  const map = loadMap(VILLAGE_MAP, TILE_DEFS);
  const spawn = { x: Math.floor(map.markers.spawn[0]), y: Math.floor(map.markers.spawn[1]) };

  it('loads with the declared size and a walkable spawn', () => {
    expect(map.tiles).toHaveLength(48 * 48);
    expect(map.grid.isWalkable(spawn.x, spawn.y)).toBe(true);
  });

  it('is identical every time it loads', () => {
    const again = loadMap(VILLAGE_MAP, TILE_DEFS);
    expect(again.tiles).toEqual(map.tiles);
    expect(again.variant).toEqual(map.variant);
  });

  it('blocks building footprints and keeps decor off blocked tiles', () => {
    expect(map.structures.length).toBe(9);
    for (const s of map.structures) {
      for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) expect(map.grid.isWalkable(x, y)).toBe(false);
    }
    expect(map.decor.length).toBeGreaterThan(0);
    for (const d of map.decor) expect(map.grid.isWalkablePoint(d.x, d.y)).toBe(true);
  });

  it('eases in and out: starts slower than top speed and arrives exactly', () => {
    const world = new World(map.grid, 1, { defs: COMBAT_DEFS });
    const p = world.addPlayer(...map.markers.spawn);
    world.enqueue({ type: 'moveTo', actorId: p.id, x: 22.5, y: 36.5 });
    world.step();
    expect(p.vel).toBeLessThan(p.speed);
    for (let i = 0; i < 20; i++) world.step();
    expect(p.vel).toBeCloseTo(p.speed, 5);
    runUntilStopped(world);
    expect(p.y).toBeCloseTo(36.5, 5);
    expect(p.vel).toBe(0);
  });

  it('sheds speed on a reversal and gets it back quickly', () => {
    const world = new World(map.grid, 1, { defs: COMBAT_DEFS });
    const p = world.addPlayer(22.5, 43.5);
    world.enqueue({ type: 'moveTo', actorId: p.id, x: 22.5, y: 33.5 });
    for (let i = 0; i < 40; i++) world.step();
    expect(p.vel).toBeCloseTo(p.speed, 5);
    world.enqueue({ type: 'moveTo', actorId: p.id, x: 22.5, y: 43.5 });
    world.step();
    expect(p.vel).toBeLessThan(p.speed * 0.5);
    for (let i = 0; i < 10; i++) world.step();
    expect(p.vel).toBeCloseTo(p.speed, 5);
  });

  it('lets the player reach the crypt, every lantern, every campfire and the far side of the bridge', () => {
    const reach = (x: number, y: number) => {
      const path = findPath(map.grid, spawn, { x, y });
      expect(path, `no path to ${x},${y}`).not.toBeNull();
      expect(path!.at(-1)).toEqual({ x, y });
    };
    reach(map.markers.crypt[0], map.markers.crypt[1]);
    // Shrine and campfires are blocked props: reach a tile next to them.
    for (const l of map.markers.lanterns) reach(l.at[0], l.at[1] + 1);
    for (const [x, y] of map.markers.campfires) reach(x, y - 1);
    reach(40, 30);
  });
});
