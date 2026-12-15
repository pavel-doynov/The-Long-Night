import { describe, expect, it } from 'vitest';
import { COMBAT_DEFS, TILE_DEFS, VILLAGE_MAP } from '../src/data';
import type { Actor } from '../src/sim/actor';
import { FREEZE_STACKS, speedFactor } from '../src/sim/status';
import { SIM_DT, World, type SimEvent } from '../src/sim/world';
import { Grid } from '../src/systems/grid';
import { nearestWalkable } from '../src/systems/pathfinding';
import { loadMap } from '../src/world/mapLoader';

const open = (w = 30, h = 20) => new Grid(w, h);
const make = (grid = open(), seed = 1) => new World(grid, seed, { defs: COMBAT_DEFS });

/** Step for some seconds, collecting events. */
function run(world: World, seconds: number, each?: () => void): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    each?.();
    world.step();
    out.push(...world.drainEvents());
  }
  return out;
}
const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
/** An enemy that just stands there. */
const dummy = (world: World, type: string, x: number, y: number): Actor => {
  const e = world.addEnemy(type, x, y);
  e.frozen = 999;
  return e;
};

describe('Ice Shard', () => {
  it('hits the attacked enemy for damage in range, chills it and costs no mana', () => {
    const world = make();
    const p = world.addPlayer(5, 5);
    const e = world.addEnemy('snowman', 10, 5);
    world.enqueue({ type: 'attack', actorId: p.id, targetId: e.id });
    const hits = of(run(world, 0.8), 'hit');
    expect(hits).toHaveLength(1);
    const [lo, hi] = COMBAT_DEFS.skills.iceShard.damage.map((v, i) => v + (i ? p.stats.weaponMax : p.stats.weaponMin));
    expect(hits[0].amount).toBeGreaterThanOrEqual(lo);
    expect(hits[0].amount).toBeLessThanOrEqual(hi);
    expect(e.hp).toBe(e.maxHp - hits[0].amount);
    expect(e.chill).toBe(1);
    expect(p.mana).toBe(p.maxMana);
  });

  it('walks into range first when the target is far away', () => {
    const world = make();
    const p = world.addPlayer(3, 5);
    const e = dummy(world, 'snowman', 22, 5);
    world.enqueue({ type: 'attack', actorId: p.id, targetId: e.id });
    expect(of(run(world, 5), 'hit')).toHaveLength(1);
    expect(p.x).toBeGreaterThan(10);
  });

  it('stops at walls', () => {
    const grid = open();
    for (let y = 0; y < 20; y++) grid.setBlocked(8, y, true);
    const world = make(grid);
    const p = world.addPlayer(5, 5);
    const e = dummy(world, 'snowman', 10, 5);
    world.enqueue({ type: 'cast', actorId: p.id, skill: 'iceShard', x: 10, y: 5 });
    const ev = run(world, 1);
    expect(of(ev, 'shardHit')).toHaveLength(1);
    expect(e.hp).toBe(e.maxHp);
  });

  it('flies over low obstacles when sight is open', () => {
    const grid = open();
    for (let y = 0; y < 20; y++) grid.setBlocked(8, y, true);
    const world = new World(grid, 1, { defs: COMBAT_DEFS, sight: open() });
    const p = world.addPlayer(5, 5);
    const e = dummy(world, 'snowman', 10, 5);
    world.enqueue({ type: 'cast', actorId: p.id, skill: 'iceShard', x: 10, y: 5 });
    run(world, 1);
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it('holds a move ordered mid-cast until the cast ends', () => {
    const world = make();
    const p = world.addPlayer(5, 5);
    world.enqueue({ type: 'cast', actorId: p.id, skill: 'iceShard', x: 10, y: 5 });
    world.step();
    world.enqueue({ type: 'moveTo', actorId: p.id, x: 5, y: 9 });
    run(world, 0.2);
    expect(p.y).toBe(5);
    run(world, 2);
    expect(p.y).toBeCloseTo(9, 5);
  });
});

describe('Frost Nova', () => {
  it('hits each enemy in reach once, spends mana and goes on cooldown', () => {
    const world = make();
    const p = world.addPlayer(10, 10);
    const near = [dummy(world, 'snowman', 12, 10), dummy(world, 'snowman', 10, 8)];
    const far = dummy(world, 'snowman', 16, 10);
    const cast = () => world.enqueue({ type: 'cast', actorId: p.id, skill: 'frostNova', x: 0, y: 0 });
    cast();
    const hits = of(run(world, 1), 'hit');
    expect(hits.map((h) => h.actorId).sort()).toEqual(near.map((e) => e.id).sort());
    expect(far.hp).toBe(far.maxHp);
    expect(p.mana).toBeLessThan(p.maxMana - 10);
    cast();
    expect(of(run(world, 1), 'nova')).toHaveLength(0);
    run(world, COMBAT_DEFS.skills.frostNova.cooldown);
    cast();
    expect(of(run(world, 1), 'nova')).toHaveLength(1);
  });

  it('does nothing without enough mana', () => {
    const world = make();
    const p = world.addPlayer(10, 10);
    p.mana = 3;
    world.enqueue({ type: 'cast', actorId: p.id, skill: 'frostNova', x: 0, y: 0 });
    const ev = run(world, 0.5);
    expect(of(ev, 'noMana')).toHaveLength(1);
    expect(of(ev, 'nova')).toHaveLength(0);
  });
});

describe('chill and freeze', () => {
  it('slows more with each stack, then freezes solid and wears off', () => {
    const world = make();
    world.addPlayer(1, 1);
    const e = world.addEnemy('snowman', 20, 15);
    const chill = () => world.damage(e, 1, { chill: 1, fromX: 19, fromY: 15 });
    chill();
    const one = speedFactor(e);
    chill();
    expect(one).toBeLessThan(1);
    expect(speedFactor(e)).toBeLessThan(one);
    for (let i = 2; i < FREEZE_STACKS; i++) chill();
    expect(e.frozen).toBeGreaterThan(0);
    expect(speedFactor(e)).toBe(0);
    run(world, 2);
    expect(speedFactor(e)).toBe(1);
  });
});

describe('enemy behaviour', () => {
  it('stays idle until the player comes near, then chases and bites', () => {
    const world = make();
    const p = world.addPlayer(2, 10);
    const e = world.addEnemy('wolf', 20, 10);
    run(world, 2);
    expect(e.ai!.mode).toBe('idle');
    world.place(p, 14, 10);
    const ev = run(world, 4);
    expect(of(ev, 'alert').length).toBeGreaterThan(0);
    expect(of(ev, 'strike').length).toBeGreaterThan(0);
    expect(p.hp).toBeLessThan(p.maxHp);
  });

  it('wakes the whole pack when one is hurt', () => {
    const world = make();
    world.addPlayer(2, 10);
    world.addPacks([{ enemy: 'wolf', count: [4, 4], at: [13, 10], radius: 2 }]);
    const wolves = [...world.actors.values()].filter((a) => a.kind === 'enemy');
    expect(wolves).toHaveLength(4);
    world.damage(wolves[0], 1, { fromX: 2, fromY: 10 });
    expect(wolves.every((w) => w.ai!.mode === 'chase')).toBe(true);
  });

  it('can be dodged by stepping away during the windup', () => {
    const world = make();
    const p = world.addPlayer(10, 10);
    const e = world.addEnemy('snowman', 11, 10);
    e.ai!.attackCooldown = 0;
    let dodged = false;
    const ev = run(world, 1.5, () => {
      if (!dodged && e.ai!.mode === 'windup') {
        dodged = true;
        world.enqueue({ type: 'moveTo', actorId: p.id, x: 4, y: 10 });
      }
    });
    expect(of(ev, 'strike').length).toBeGreaterThan(0);
    expect(p.hp).toBe(p.maxHp);
  });

  it('gives up, walks home and heals when the player gets away', () => {
    const world = make(open(60, 20));
    const p = world.addPlayer(6, 10);
    const e = world.addEnemy('snowman', 10, 10);
    world.damage(e, 20, { fromX: 6, fromY: 10 });
    run(world, 1);
    world.place(p, 50, 10);
    run(world, 12);
    expect(Math.hypot(e.x - 10, e.y - 10)).toBeLessThan(4);
    expect(e.hp).toBe(e.maxHp);
  });

  it('does not stack up on one spot', () => {
    const world = make();
    const p = world.addPlayer(10, 10);
    p.guard = 999;
    const wolves = [0, 1, 2, 3].map(() => world.addEnemy('wolf', 14, 10, 1));
    for (const w of wolves) w.ai!.mode = 'chase';
    run(world, 4);
    for (const a of wolves) for (const b of wolves) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.4);
  });

  it('never ends up inside a wall, however hard it is pushed about', () => {
    const map = loadMap(VILLAGE_MAP, TILE_DEFS);
    const world = new World(map.grid, 3, { defs: COMBAT_DEFS, sight: map.sight });
    const p = world.addPlayer(...map.markers.spawn);
    world.addPacks(map.spawns);
    p.guard = 1e9;
    p.maxMana = p.mana = 1e9;
    for (const [x, y] of [[15, 16], [39, 20], [28, 16], [41, 10], [8, 30]] as const) {
      const spot = nearestWalkable(map.grid, x, y)!;
      world.place(p, spot.x + 0.5, spot.y + 0.5);
      run(world, 8, () => {
        if (world.tick % 30 === 0) world.enqueue({ type: 'cast', actorId: p.id, skill: 'frostNova', x: 0, y: 0 });
        for (const a of world.actors.values()) expect(map.grid.isWalkablePoint(a.x, a.y), `${a.name} at ${a.x},${a.y}`).toBe(true);
      });
    }
  });
});

describe('death', () => {
  it('drops the player, then raises them at the last lantern with full health', () => {
    const world = make();
    const p = world.addPlayer(3, 3);
    world.place(p, 12, 12);
    world.damage(p, 9999, { fromX: 11, fromY: 12 });
    expect(p.dead).toBe(true);
    const rise = () => world.enqueue({ type: 'respawn', actorId: p.id });
    rise();
    world.step();
    expect(p.dead).toBe(true); // too soon
    world.enqueue({ type: 'moveTo', actorId: p.id, x: 5, y: 5 });
    run(world, COMBAT_DEFS.player.respawnDelay + 0.1);
    expect([p.x, p.y]).toEqual([12, 12]);
    rise();
    world.step();
    expect(p.dead).toBe(false);
    expect([p.x, p.y]).toEqual([3, 3]);
    expect(p.hp).toBe(p.maxHp);
  });

  it('brings a wiped-out pack back only after a while and out of sight', () => {
    const world = make(open(60, 20));
    const p = world.addPlayer(5, 5);
    p.guard = 1e9;
    world.addPacks([{ enemy: 'snowman', count: [2, 2], at: [40, 10], radius: 1 }]);
    const enemies = () => [...world.actors.values()].filter((a) => a.kind === 'enemy');
    for (const e of enemies()) world.damage(e, 9999, { fromX: 0, fromY: 0 });
    expect(enemies()).toHaveLength(0);
    world.place(p, 38, 10);
    run(world, 100);
    expect(enemies()).toHaveLength(0);
    world.place(p, 5, 5);
    run(world, 1);
    expect(enemies()).toHaveLength(2);
  });
});

describe('determinism', () => {
  it('plays out a whole fight identically from the same seed and commands', () => {
    const fight = () => {
      const map = loadMap(VILLAGE_MAP, TILE_DEFS);
      const world = new World(map.grid, 77, { defs: COMBAT_DEFS, sight: map.sight });
      const p = world.addPlayer(16, 20.5);
      world.addPacks(map.spawns);
      const ev = run(world, 25, () => {
        if (world.tick % 20 !== 0) return;
        const foe = [...world.actors.values()].find((a) => a.kind === 'enemy' && Math.hypot(a.x - p.x, a.y - p.y) < 8);
        if (foe) world.enqueue({ type: 'attack', actorId: p.id, targetId: foe.id });
        if (world.tick % 200 === 0) world.enqueue({ type: 'cast', actorId: p.id, skill: 'frostNova', x: 0, y: 0 });
      });
      return JSON.stringify([ev, [...world.actors.values()]]);
    };
    expect(fight()).toBe(fight());
  });
});
