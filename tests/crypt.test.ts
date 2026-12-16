import { describe, expect, it } from 'vitest';
import { COMBAT_DEFS, CRYPT, TILE_DEFS, VILLAGE_MAP } from '../src/data';
import type { Actor, EliteMod } from '../src/sim/actor';
import { Session } from '../src/sim/session';
import { defaultSlot } from '../src/sim/inventory';
import { rollItem, type Item } from '../src/sim/items';
import { Rng } from '../src/sim/rng';
import { SIM_DT, World, type SimEvent } from '../src/sim/world';
import { Grid } from '../src/systems/grid';
import { findPath, hasLineOfSight, nearestWalkable } from '../src/systems/pathfinding';
import { allReachable, generateCrypt } from '../src/world/cryptGen';

const data = { defs: COMBAT_DEFS, village: VILLAGE_MAP, tiles: TILE_DEFS, crypt: CRYPT };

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
const arena = (w = 30, h = 30) => {
  const world = new World(new Grid(w, h), 1, { defs: COMBAT_DEFS });
  return { world, p: world.addPlayer(15, 15) };
};

describe('crypt floors', () => {
  it('can always be finished, whatever the seed', () => {
    CRYPT.floors.forEach((def, i) => {
      for (let seed = 0; seed < 150; seed++) {
        const f = generateCrypt(def, seed * 977 + i);
        const where = `floor ${i + 1}, seed ${seed}`;
        expect(allReachable(f.grid, f.stairsUp.stand), where).toBe(true);
        const goal = f.stairsDown?.stand ?? f.spawns.find((s) => s.enemies[0][0] === 'bishop')!.at;
        const [x, y] = goal.map(Math.floor);
        const path = findPath(f.grid, { x: f.stairsUp.stand[0], y: f.stairsUp.stand[1] }, { x, y });
        expect(path?.at(-1), where).toEqual({ x, y });
        expect(path!.length, where).toBeGreaterThan(12);
        for (const s of f.spawns) expect(nearestWalkable(f.grid, Math.floor(s.at[0]), Math.floor(s.at[1]), 2), where).not.toBeNull();
        for (const [gx, gy] of f.gifts) expect(f.grid.isWalkable(gx, gy), where).toBe(true);
      }
    });
  });

  it('is the same for the same seed and different for another', () => {
    const [def] = CRYPT.floors;
    expect(generateCrypt(def, 5)).toEqual(generateCrypt(def, 5));
    expect(generateCrypt(def, 5).floor).not.toEqual(generateCrypt(def, 6).floor);
  });

  it('keeps the first room safe and gives every floor an elite pack', () => {
    for (const def of CRYPT.floors) {
      for (let seed = 0; seed < 40; seed++) {
        const f = generateCrypt(def, seed);
        const start = f.rooms.find((r) => r.kind === 'start')!;
        for (const s of f.spawns) {
          const inside = s.at[0] >= start.x && s.at[0] < start.x + start.w && s.at[1] >= start.y && s.at[1] < start.y + start.h;
          expect(inside).toBe(false);
        }
        expect(f.spawns.filter((s) => s.elite)).toHaveLength(1);
      }
    }
  });

  it('puts the Bishop at the bottom, with a lantern by the entrance', () => {
    const f = generateCrypt(CRYPT.floors[2], 3);
    expect(f.stairsDown).toBeNull();
    expect(f.altar).not.toBeNull();
    expect(f.lantern).not.toBeNull();
    expect(f.spawns.filter((s) => s.enemies[0][0] === 'bishop')).toHaveLength(1);
  });
});

describe('moving between levels', () => {
  const step = (s: Session, seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds / SIM_DT; i++) {
      each?.();
      s.step(SIM_DT);
      for (const e of s.world.drainEvents()) {
        const to = s.handle(e);
        if (to) {
          s.go(to);
          return true;
        }
      }
    }
    return false;
  };
  const take = (s: Session, down: boolean) => {
    const exit = [...s.world.exits.values()].find((e) => e.down === down)!;
    s.player.guard = 1e9;
    s.world.place(s.player, exit.standX, exit.standY);
    s.world.enqueue({ type: 'interact', actorId: s.player.id, targetId: exit.id });
    expect(step(s, 2)).toBe(true);
  };

  it('goes down three floors and back, keeping everything', () => {
    const s = new Session(42, data);
    s.player.inventory!.coins = 77;
    const staff = s.player.inventory!.equipment.weapon!;
    const seen = [s.current.key];
    for (let i = 0; i < 3; i++) {
      take(s, true);
      seen.push(s.current.key);
      expect(s.world.grid.isWalkablePoint(s.player.x, s.player.y)).toBe(true);
    }
    expect(seen).toEqual(['village', 'crypt1', 'crypt2', 'crypt3']);
    expect([...s.world.exits.values()].some((e) => e.down)).toBe(false);
    const deepest = s.world;
    take(s, false);
    take(s, true);
    expect(s.world).toBe(deepest);
    for (let i = 0; i < 3; i++) take(s, false);
    expect(s.current.key).toBe('village');
    expect(s.player.inventory!.coins).toBe(77);
    expect(s.player.inventory!.equipment.weapon).toBe(staff);
    const crypt = [...s.world.exits.values()][0];
    expect(Math.hypot(s.player.x - crypt.x, s.player.y - crypt.y)).toBeLessThan(1.5);
  });

  it('remembers who was killed', () => {
    const s = new Session(8, data);
    take(s, true);
    const foes = () => [...s.world.actors.values()].filter((a) => a.kind === 'enemy');
    const before = foes().length;
    s.world.damage(foes()[0], 1e6, { fromX: 0, fromY: 0 });
    take(s, false);
    step(s, 200, () => (s.player.warmth = 100));
    take(s, true);
    expect(foes()).toHaveLength(before - 1);
  });

  it('never gives two items the same id in different levels', () => {
    const s = new Session(3, data);
    for (let i = 0; i < 3; i++) take(s, true);
    const ids = [...s.levels.values()].flatMap((l) => [...l.world.drops.values()].flatMap((d) => [d.id, d.item?.id ?? -d.id]).concat([...l.world.actors.keys()]));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('raises her at her last lantern, even from another level, and travels between them', () => {
    const s = new Session(11, data);
    const light = () => {
      const l = [...s.world.lanterns.values()][0];
      s.world.place(s.player, l.standX, l.standY);
      s.world.enqueue({ type: 'interact', actorId: s.player.id, targetId: l.id });
      step(s, 1);
      return l;
    };
    const south = light();
    expect(south.lit).toBe(true);
    for (let i = 0; i < 3; i++) take(s, true);
    s.player.guard = 0;
    s.world.damage(s.player, 1e6, { fromX: 0, fromY: 0 });
    expect(s.player.dead).toBe(true);
    step(s, 2);
    s.world.enqueue({ type: 'respawn', actorId: s.player.id });
    expect(step(s, 1)).toBe(true);
    expect(s.current.key).toBe('village');
    expect([s.player.dead, s.player.x, s.player.y]).toEqual([false, south.standX, south.standY]);

    for (let i = 0; i < 3; i++) take(s, true);
    const deep = light();
    s.world.enqueue({ type: 'travelAway', actorId: s.player.id, to: { level: 'village', at: 'lantern', lantern: south.key } });
    expect(step(s, 1)).toBe(true);
    expect([s.current.key, s.player.x, s.player.y]).toEqual(['village', south.standX, south.standY]);
    s.world.enqueue({ type: 'travelAway', actorId: s.player.id, to: { level: 'crypt3', at: 'lantern', lantern: deep.key } });
    expect(step(s, 1)).toBe(true);
    expect(s.current.key).toBe('crypt3');
  });
});

describe('low walls', () => {
  it('can be shot over, while tall ones and solid rock cannot', () => {
    let tried = 0;
    for (let seed = 0; seed < 40; seed++) {
      const f = generateCrypt(CRYPT.floors[1], seed);
      const open = (x: number, y: number) => f.floor[y * f.width + x] === 1 && f.grid.isWalkable(x, y);
      for (let y = 2; y < f.height - 2; y++) {
        for (let x = 2; x < f.width - 2; x++) {
          if (f.floor[y * f.width + x] === 1) continue;
          const low = [[-1, 0], [0, -1], [-1, -1]].some(([dx, dy]) => f.floor[(y + dy) * f.width + x + dx] === 1);
          expect(f.sight.isWalkable(x, y)).toBe(low);
          expect(f.grid.isWalkable(x, y)).toBe(false);
          // A wall one tile thick with floor on both sides: throw straight over it.
          if (!open(x, y - 1) || !open(x, y + 1)) continue;
          const world = new World(f.grid, 1, { defs: COMBAT_DEFS, sight: f.sight });
          const p = world.addPlayer(x + 0.5, y + 1.5);
          const e = world.addEnemy('snowman', x + 0.5, y - 0.5);
          e.frozen = 99;
          world.enqueue({ type: 'attack', actorId: p.id, targetId: e.id });
          expect(of(run(world, 0.5), 'hit')).toHaveLength(1);
          expect(p.y).toBe(y + 1.5);
          tried++;
        }
      }
    }
    expect(tried).toBeGreaterThan(0);
  });
});

describe('the map', () => {
  it('knows the village, and fills in the crypt only as it is explored', () => {
    const s = new Session(5, data);
    expect(s.current.exploredCount).toBe(48 * 48);
    s.go({ level: 'crypt1', at: 'stairs' });
    s.step(SIM_DT);
    const { current: level } = s;
    if (level.kind !== 'crypt') throw new Error('not in the crypt');
    const first = level.exploredCount;
    const tiles = level.map.floor.length;
    expect(first).toBeGreaterThan(30);
    expect(first).toBeLessThan(tiles / 4);
    expect(level.explored[Math.floor(s.player.y) * level.map.width + Math.floor(s.player.x)]).toBe(1);
    const exit = level.map.rooms.find((r) => r.kind === 'exit')!;
    const middle = (exit.y + (exit.h >> 1)) * level.map.width + exit.x + (exit.w >> 1);
    expect(level.explored[middle]).toBe(0);
    s.world.place(s.player, exit.x + (exit.w >> 1) + 0.5, exit.y + (exit.h >> 1) + 1.5);
    s.step(SIM_DT);
    expect(level.explored[middle - 1]).toBe(1);
    expect(level.exploredCount).toBeGreaterThan(first);
    expect(level.exploredCount).toBe(level.explored.reduce((n, v) => n + v, 0));
    // Walking over the same ground adds nothing, and it's still there after leaving.
    const seen = level.exploredCount;
    s.go({ level: 'village', at: 'stairs' });
    s.go({ level: 'crypt1', at: 'stairs' });
    s.step(SIM_DT);
    expect(level.exploredCount).toBe(seen);
  });
});

describe('the village', () => {
  it('has no enemies in its heart', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { world } = new Session(seed, data);
      const foes = [...world.actors.values()].filter((a) => a.kind === 'enemy');
      expect(foes.length).toBeLessThanOrEqual(11);
      for (const e of foes) expect(e.x > 14 && e.x < 33 && e.y > 18 && e.y < 46, `${e.name} at ${e.x},${e.y}`).toBe(false);
    }
  });
});

describe('crypt enemies', () => {
  it('carolers sing from a distance, and the note can be sidestepped', () => {
    const { world, p } = arena();
    const c = world.addEnemy('caroler', 21, 15);
    const ev = run(world, 6);
    expect(of(ev, 'hit').some((h) => h.actorId === p.id)).toBe(true);
    expect(Math.hypot(c.x - p.x, c.y - p.y)).toBeGreaterThan(3);

    const dodge = arena();
    dodge.world.addEnemy('caroler', 21, 15);
    const hits = run(dodge.world, 10, () => {
      for (const n of dodge.world.projectiles.values()) {
        if (n.hit.size === 0 && Math.hypot(n.x - dodge.p.x, n.y - dodge.p.y) < 5 && dodge.p.path.length === 0) {
          const side = dodge.p.y > 15 ? -2.2 : 2.2;
          dodge.world.enqueue({ type: 'moveTo', actorId: dodge.p.id, x: dodge.p.x, y: dodge.p.y + side });
        }
      }
    });
    expect(of(hits, 'hit').filter((h) => h.actorId === dodge.p.id)).toHaveLength(0);
  });

  it('carolers back away when crowded', () => {
    const { world, p } = arena();
    p.guard = 1e9;
    const c = world.addEnemy('caroler', 16.5, 15);
    c.ai!.mode = 'chase';
    c.ai!.attackCooldown = 2;
    run(world, 1.5);
    expect(Math.hypot(c.x - p.x, c.y - p.y)).toBeGreaterThan(2.4);
  });

  it('imps go off a moment after dying, and only if you stay close', () => {
    const blast = (flee: boolean) => {
      const { world, p } = arena();
      const imp = world.addEnemy('imp', 15.8, 15);
      world.damage(imp, 999, { fromX: 14, fromY: 15 });
      if (flee) world.enqueue({ type: 'moveTo', actorId: p.id, x: 11, y: 15 });
      const ev = run(world, 1);
      expect(of(ev, 'blast')).toHaveLength(1);
      return p.hp < p.maxHp;
    };
    expect(blast(false)).toBe(true);
    expect(blast(true)).toBe(false);
  });

  it('are tougher further down', () => {
    const deep = new World(new Grid(20, 20), 1, { defs: COMBAT_DEFS, depth: 3 });
    const top = new World(new Grid(20, 20), 1, { defs: COMBAT_DEFS, depth: 1 });
    const [a, b] = [deep.addEnemy('ghoul', 5, 5), top.addEnemy('ghoul', 5, 5)];
    expect(a.maxHp).toBeGreaterThan(b.maxHp);
    expect(a.power).toBeGreaterThan(b.power);
    expect(a.level).toBe(b.level + 2);
  });
});

describe('elites', () => {
  const leader = (world: World, mod: EliteMod): Actor => {
    for (let i = 0; i < 500; i++) {
      const e = world.addEnemy('ghoul', 20, 15, undefined, true);
      if (e.elite.length === 1 && e.elite[0] === mod) return e;
      world.actors.delete(e.id);
    }
    throw new Error(`never rolled ${mod}`);
  };

  it('are named, tougher and always drop something good', () => {
    const { world } = arena();
    const e = leader(world, 'frenzied');
    const plain = world.addEnemy('ghoul', 2, 2);
    expect(e.name).toContain('Frenzied');
    expect(e.maxHp).toBeGreaterThan(plain.maxHp * 2);
    expect(e.speed).toBeGreaterThan(plain.speed);
    world.damage(e, 1e6, { fromX: 0, fromY: 0 });
    const presents = [...world.drops.values()].filter((d) => d.kind === 'present');
    expect(presents.length).toBeGreaterThanOrEqual(2);
    expect(presents.some((d) => d.item!.rarity !== 'common')).toBe(true);
  });

  it('the burning explode, and the frostbound slow you when near', () => {
    const a = arena();
    a.world.damage(leader(a.world, 'burning'), 1e6, { fromX: 0, fromY: 0 });
    expect(of(run(a.world, 1.5), 'blast')).toHaveLength(1);

    const speedNear = (mod: EliteMod) => {
      const { world, p } = arena();
      const e = leader(world, mod);
      p.guard = 1e9;
      world.place(e, 16, 15);
      e.speed = 0;
      run(world, 0.2);
      const x = p.x;
      world.enqueue({ type: 'moveTo', actorId: p.id, x: 13.5, y: 15 });
      run(world, 0.25);
      return x - p.x;
    };
    expect(speedNear('frostbound')).toBeLessThan(speedNear('burning') * 0.8);
  });
});

describe('the Coal Bishop', () => {
  const lair = () => {
    const a = arena();
    const b = a.world.addEnemy('bishop', 20, 15, 5);
    return { ...a, b };
  };

  it('wakes, throws coal and calls imps', () => {
    const { world, p } = lair();
    p.maxHp = p.hp = 1e9;
    const ev = run(world, 12);
    expect(of(ev, 'bossWake')).toHaveLength(1);
    const moves = new Set(of(ev, 'strike').map((e) => e.move));
    expect(moves.has('volley')).toBe(true);
    expect(moves.has('summon')).toBe(true);
    expect(moves.has('wave')).toBe(false);
    expect(of(ev, 'summon').length).toBeGreaterThan(1);
  });

  it('flies into a rage below half health and sends fire along the floor', () => {
    const { world, p, b } = lair();
    p.guard = 1e9;
    run(world, 1);
    const speed = b.haste;
    world.damage(b, b.maxHp * 0.55, { fromX: 0, fromY: 0 });
    const ev = run(world, 8);
    expect(of(ev, 'bossRage')).toHaveLength(1);
    expect(b.haste).toBeGreaterThan(speed);
    expect(of(ev, 'strike').some((e) => e.move === 'wave')).toBe(true);
  });

  it('never freezes, never calls more imps than he should, and recovers if you die', () => {
    const { world, p, b } = lair();
    p.guard = 1e9;
    for (let i = 0; i < 12; i++) world.damage(b, 1, { chill: 6, fromX: 0, fromY: 0 });
    expect(b.frozen).toBe(0);
    let most = 0;
    run(world, 50, () => {
      most = Math.max(most, [...world.actors.values()].filter((a) => a.type === 'imp').length);
    });
    expect(most).toBeGreaterThan(2);
    expect(most).toBeLessThanOrEqual(COMBAT_DEFS.bishop.maxMinions);
    p.guard = 0;
    world.damage(b, 200, { fromX: 0, fromY: 0 });
    world.damage(p, 1e6, { fromX: 0, fromY: 0 });
    run(world, 15);
    expect(b.hp).toBe(b.maxHp);
    expect(b.ai!.enraged).toBe(false);
  });

  it('leaves at least one rare or better, and takes his imps with him', () => {
    for (let i = 0; i < 20; i++) {
      const world = new World(new Grid(30, 30), i, { defs: COMBAT_DEFS, depth: 3 });
      const p = world.addPlayer(15, 15);
      p.guard = 1e9;
      const b = world.addEnemy('bishop', 20, 15, 5);
      run(world, 8);
      const ev0 = world.drops.size;
      world.damage(b, 1e6, { fromX: 0, fromY: 0 });
      expect(of(world.drainEvents(), 'bossDead')).toHaveLength(1);
      expect([...world.actors.values()].filter((a) => a.kind === 'enemy')).toHaveLength(0);
      const loot = [...world.drops.values()].filter((d) => d.kind === 'present').map((d) => d.item!.rarity);
      expect(world.drops.size).toBeGreaterThan(ev0);
      expect(loot.some((r) => r === 'rare' || r === 'legendary')).toBe(true);
    }
  });
});

/** Plays badly but honestly: shoots what it sees, steps away when crowded, novas when surrounded. */
function bot(world: World, p: Actor): void {
  if (p.dead || world.tick % 6 !== 0) return;
  const foes = [...world.actors.values()].filter((a) => a.kind === 'enemy');
  const near = foes
    .map((a) => ({ a, d: Math.hypot(a.x - p.x, a.y - p.y) }))
    .filter(({ a, d }) => d < 8 && hasLineOfSight(world.sight, p, a, 0.16))
    .sort((x, y) => x.d - y.d);
  if (near.length === 0) return;
  if (near.filter((n) => n.d < 2.6).length >= 2 && p.mana >= 20 && !p.cooldowns.frostNova) {
    world.enqueue({ type: 'cast', actorId: p.id, skill: 'frostNova', x: p.x, y: p.y });
    return;
  }
  const { a, d } = near[0];
  const danger = [...world.projectiles.values()].find((s) => s.damage && Math.hypot(s.x - p.x, s.y - p.y) < 2.6 && (p.x - s.x) * s.dirX + (p.y - s.y) * s.dirY > 0);
  if (danger || (d < 2 && world.tick % 60 < 24)) {
    // Step sideways from shots, backwards from bodies.
    const [ux, uy] = danger ? [-danger.dirY, danger.dirX] : [(p.x - a.x) / (d || 1), (p.y - a.y) / (d || 1)];
    for (const s of [1, -1]) {
      const to = { x: p.x + ux * 2.2 * s, y: p.y + uy * 2.2 * s };
      if (!hasLineOfSight(world.grid, p, to, 0.3)) continue;
      world.enqueue({ type: 'moveTo', actorId: p.id, ...to });
      return;
    }
  }
  world.enqueue({ type: 'attack', actorId: p.id, targetId: a.id });
}

/** Be as far along as you typically would be by now, wearing the best of what you found. */
function gearUp(s: Session, presents: number, seed: number): void {
  const rng = new Rng(seed);
  const rank = { common: 0, magic: 1, rare: 2, legendary: 3 };
  const worth = (i?: Item) => (i ? rank[i.rarity] * 10 + (i.damage?.[1] ?? 0) * 3 + (i.armor ?? 0) : -1);
  s.player.level = 6;
  const gear = s.player.inventory!.equipment;
  for (let n = 0; n < presents; n++) {
    const item = rollItem(rng, COMBAT_DEFS.loot, { id: 9e6 + n, level: 3 });
    const slot = defaultSlot(s.player.inventory!, item.type);
    if (worth(item) > worth(gear[slot])) gear[slot] = item;
  }
  // Any change to what's worn brings the totals up to date.
  const w = gear.weapon!;
  s.world.enqueue({ type: 'unequip', actorId: s.player.id, slot: 'weapon' });
  s.world.step();
  s.world.enqueue({ type: 'equip', actorId: s.player.id, itemId: w.id });
  s.world.step();
  s.player.hp = s.player.maxHp;
}

/** Fight the Bishop, alone in his vault, with the bot at the controls. */
function bossFight(seed: number, presents: number) {
  const s = new Session(seed, data);
  if (presents > 0) gearUp(s, presents, seed);
  const { world } = s.level('crypt3');
  const b = [...world.actors.values()].find((a) => a.boss)!;
  for (const a of [...world.actors.values()]) if (!a.boss && a.kind === 'enemy') world.actors.delete(a.id);
  s.go({ level: 'crypt3', at: 'respawn' });
  world.place(s.player, b.x, b.y + 5);
  let seconds = 0;
  while (!s.player.dead && !b.dead && seconds < 240) {
    run(world, 1, () => bot(world, s.player));
    seconds++;
  }
  return { won: b.dead, seconds, bossLeft: Math.round((b.hp / b.maxHp) * 100) };
}

describe('balance', () => {
  it('the Bishop is hard in starting gear, and beatable with what the way down provides', () => {
    const results = [0, 18].map((presents) => Array.from({ length: 16 }, (_, seed) => bossFight(seed, presents)));
    for (const [i, r] of results.entries()) {
      console.log(`${i ? 'Geared' : 'Starting gear'}: ${r.filter((x) => x.won).length}/16 wins. ${r.map((x) => `${x.seconds}s:${x.bossLeft}%`).join('  ')}`);
    }
    const [bare, geared] = results.map((r) => r.filter((x) => x.won).length);
    expect(bare).toBeLessThan(8);
    expect(geared).toBeGreaterThan(bare);
  }, 60_000);
});
