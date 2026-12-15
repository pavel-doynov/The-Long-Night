import { describe, expect, it } from 'vitest';
import { COMBAT_DEFS, TILE_DEFS, VILLAGE_MAP } from '../src/data';
import type { Actor } from '../src/sim/actor';
import { heatAt } from '../src/sim/cold';
import { SIM_DT, World, type Lantern, type SimEvent } from '../src/sim/world';
import { Grid } from '../src/systems/grid';
import { loadMap } from '../src/world/mapLoader';

const W = COMBAT_DEFS.warmth;

function outside() {
  const grid = new Grid(60, 20);
  grid.setBlocked(10, 10, true);
  grid.setBlocked(45, 10, true);
  const world = new World(grid, 1, {
    defs: COMBAT_DEFS,
    outdoors: { campfires: [[30, 5]], houses: [{ x: 20, y: 14, w: 4, h: 3 }] },
    lanterns: [
      { key: 'a', name: 'A', at: [10, 10] },
      { key: 'b', name: 'B', at: [45, 10] },
    ],
  });
  const [a, b] = [...world.lanterns.values()];
  return { world, p: world.addPlayer(3, 3), a, b };
}
function run(world: World, seconds: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    world.step();
    out.push(...world.drainEvents());
  }
  return out;
}
const touch = (world: World, p: Actor, l: Lantern) => {
  world.enqueue({ type: 'interact', actorId: p.id, targetId: l.id });
  return run(world, 8);
};

describe('warmth', () => {
  it('drains outdoors and nowhere else', () => {
    const { world, p } = outside();
    run(world, 10);
    expect(p.warmth).toBeCloseTo(W.max - W.drain * 10, 1);
    const indoors = new World(new Grid(20, 20), 1, { defs: COMBAT_DEFS });
    const q = indoors.addPlayer(5, 5);
    run(indoors, 30);
    expect(q.warmth).toBe(W.max);
  });

  it('comes back beside a fire or a house, and the strongest source counts', () => {
    const { world, p } = outside();
    p.warmth = 20;
    world.place(p, 30.5, 7);
    run(world, 1);
    expect(p.warming).toBe(true);
    expect(p.warmth).toBeCloseTo(20 + W.heat.campfire.rate, 0);
    p.warmth = 20;
    world.place(p, 22, 18);
    run(world, 1);
    expect(p.warmth).toBeCloseTo(20 + W.heat.house.rate, 0);
    const both = [
      { x: 0, y: 0, w: 0, h: 0, radius: 5, rate: 3 },
      { x: 1, y: 0, w: 0, h: 0, radius: 5, rate: 9 },
    ];
    expect(heatAt(both, 0, 0)).toBe(9);
    expect(heatAt(both, 20, 0)).toBe(0);
  });

  it('never goes above full', () => {
    const { world, p } = outside();
    world.place(p, 30.5, 7);
    run(world, 5);
    expect(p.warmth).toBe(W.max);
  });

  it('makes her slower and more fragile when low', () => {
    const { world, p } = outside();
    const dash = () => {
      world.place(p, 3, 3);
      world.enqueue({ type: 'moveTo', actorId: p.id, x: 18, y: 3 });
      run(world, 1.5);
      return p.x - 3;
    };
    const warm = dash();
    world.damage(p, 20, { fromX: 0, fromY: 0 });
    const warmHit = p.maxHp - p.hp;
    p.hp = p.maxHp;
    p.warmth = W.low - 5;
    run(world, 0.1);
    expect(p.cold).toBe(true);
    expect(dash() / warm).toBeCloseTo(W.slow, 1);
    p.hp = p.maxHp;
    world.damage(p, 20, { fromX: 0, fromY: 0 });
    expect((p.maxHp - p.hp) / warmHit).toBeCloseTo(W.vulnerable, 1);
  });

  it('bites once a second at zero, and can kill', () => {
    const { world, p } = outside();
    p.warmth = 0;
    p.sinceHurt = 0;
    const bites = run(world, 5.05).filter((e) => e.type === 'frostbite');
    expect(bites).toHaveLength(5);
    expect(p.hp).toBeLessThan(p.maxHp - 4 * W.frostbite + 5);
    p.hp = 2;
    const ev = run(world, 2);
    expect(p.dead).toBe(true);
    expect(ev.some((e) => e.type === 'death')).toBe(true);
    world.enqueue({ type: 'respawn', actorId: p.id });
    run(world, 0.1);
    world.enqueue({ type: 'respawn', actorId: p.id });
    run(world, 1);
    world.enqueue({ type: 'respawn', actorId: p.id });
    run(world, 0.2);
    expect(p.dead).toBe(false);
    expect(p.warmth).toBeGreaterThan(W.max - 2);
    expect(p.cold).toBe(false);
  });

  it('drains slower with the right gear, but always drains', () => {
    const lost = (retention: number) => {
      const { world, p } = outside();
      p.stats.warmthRetention = retention;
      run(world, 10);
      return W.max - p.warmth;
    };
    expect(lost(50) / lost(0)).toBeCloseTo(0.5, 2);
    expect(lost(500)).toBeGreaterThan(0);
  });
});

describe('lanterns', () => {
  it('is lit by walking up to it, warming her and becoming the place she rises', () => {
    const { world, p, a } = outside();
    p.warmth = 10;
    const ev = touch(world, p, a);
    expect(ev.filter((e) => e.type === 'lanternLit')).toHaveLength(1);
    expect(a.lit).toBe(true);
    expect(p.warmth).toBe(W.max);
    expect(world.respawnPoint).toEqual({ x: a.standX, y: a.standY });
    expect(world.grid.isWalkablePoint(a.standX, a.standY)).toBe(true);
    // Its heat lasts.
    p.warmth = 50;
    run(world, 1);
    expect(p.warmth).toBeGreaterThan(58);
  });

  it('offers travel when used again, but only between lit lanterns', () => {
    const { world, p, a, b } = outside();
    touch(world, p, a);
    expect(touch(world, p, a).some((e) => e.type === 'lanternUse')).toBe(true);
    const go = (l: Lantern) => {
      world.enqueue({ type: 'travel', actorId: p.id, lanternId: l.id });
      return run(world, 0.1).some((e) => e.type === 'travel');
    };
    expect(go(b)).toBe(false);
    world.place(p, b.standX, b.standY);
    touch(world, p, b);
    expect(go(a)).toBe(true);
    expect([p.x, p.y]).toEqual([a.standX, a.standY]);
    expect(world.respawnPoint).toEqual({ x: a.standX, y: a.standY });
    world.place(p, 25, 10);
    expect(go(b)).toBe(false);
  });

  it('keeps wiped-out packs from returning nearby', () => {
    const returns = (lit: boolean) => {
      const { world, p, b } = outside();
      p.guard = 1e9;
      world.addPacks([{ enemy: 'snowman', count: [2, 2], at: [42, 8], radius: 1 }]);
      for (const e of [...world.actors.values()]) if (e.kind === 'enemy') world.damage(e, 9999, { fromX: 0, fromY: 0 });
      b.lit = lit;
      world.place(p, 10, 8);
      for (let i = 0; i < 100; i++) {
        p.warmth = 100;
        run(world, 1);
      }
      return [...world.actors.values()].some((e) => e.kind === 'enemy');
    };
    expect(returns(false)).toBe(true);
    expect(returns(true)).toBe(false);
  });
});

describe('the village', () => {
  it('can be crossed from any fire to the next without freezing', () => {
    const map = loadMap(VILLAGE_MAP, TILE_DEFS);
    const world = new World(map.grid, 1, {
      defs: COMBAT_DEFS,
      sight: map.sight,
      lanterns: map.markers.lanterns,
      outdoors: { campfires: map.markers.campfires, houses: map.structures.filter((s) => s.kind === 'house') },
    });
    const p = world.addPlayer(...map.markers.spawn);
    for (const l of world.lanterns.values()) {
      world.enqueue({ type: 'interact', actorId: p.id, targetId: l.id });
      let coldest: number = W.max;
      for (let i = 0; i < 60 && !l.lit; i++) {
        run(world, 1);
        if (!l.lit) coldest = Math.min(coldest, p.warmth);
      }
      expect(l.lit, l.name).toBe(true);
      expect(coldest, l.name).toBeGreaterThan(W.low);
    }
  });
});
