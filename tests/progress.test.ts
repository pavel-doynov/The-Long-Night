import { describe, expect, it } from 'vitest';
import { COMBAT_DEFS, CRYPT, TILE_DEFS, VILLAGE_MAP } from '../src/data';
import type { Actor } from '../src/sim/actor';
import type { SkillId } from '../src/sim/defs';
import { xpFor, xpToNext } from '../src/sim/progress';
import { Session, type SaveGame } from '../src/sim/session';
import { SIM_DT, World, type SimEvent } from '../src/sim/world';
import { Grid } from '../src/systems/grid';

const D = COMBAT_DEFS;
const data = { defs: D, village: VILLAGE_MAP, tiles: TILE_DEFS, crypt: CRYPT };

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
const arena = (level = 5) => {
  const world = new World(new Grid(40, 40), 1, { defs: D });
  const p = world.addPlayer(20, 20);
  p.level = level;
  p.guard = 1e9;
  return { world, p };
};
const cast = (world: World, p: Actor, skill: SkillId, x = p.x, y = p.y) => world.enqueue({ type: 'cast', actorId: p.id, skill, x, y });
/** An enemy that stays put and can take a beating. */
const dummy = (world: World, x: number, y: number, type = 'ghoul') => {
  const e = world.addEnemy(type, x, y);
  e.speed = 0;
  e.hp = e.maxHp = 1e6;
  return e;
};

describe('Blizzard', () => {
  it('keeps hitting what stands in it until it freezes, and nothing outside', () => {
    const { world, p } = arena();
    const inside = dummy(world, 25, 20);
    const outside = dummy(world, 25, 25);
    cast(world, p, 'blizzard', 25, 20);
    const ev = run(world, 6);
    const hits = of(ev, 'hit').filter((e) => e.actorId === inside.id);
    expect(hits).toHaveLength(D.skills.blizzard.lasts! / D.skills.blizzard.every!);
    expect(of(ev, 'freeze').some((e) => e.actorId === inside.id)).toBe(true);
    expect(outside.hp).toBe(outside.maxHp);
    expect(p.cooldowns.blizzard).toBeGreaterThan(0);
  });

  it('falls as near as she can reach and see', () => {
    const { world, p } = arena();
    cast(world, p, 'blizzard', 38, 20);
    const [far] = of(run(world, 1), 'storm');
    expect(far.x).toBeCloseTo(20 + D.skills.blizzard.range, 1);

    const grid = new Grid(40, 40);
    for (let y = 0; y < 40; y++) grid.setBlocked(24, y, true);
    const walled = new World(grid, 1, { defs: D });
    const q = walled.addPlayer(20, 20);
    q.level = 5;
    cast(walled, q, 'blizzard', 27, 20);
    const [near] = of(run(walled, 1), 'storm');
    expect(near.x).toBeLessThan(24);
    expect(near.x).toBeGreaterThan(23);
  });

  it('is cast without breaking stride', () => {
    const { world, p } = arena();
    world.enqueue({ type: 'moveTo', actorId: p.id, x: 35, y: 20 });
    run(world, 0.5);
    const v = p.vel;
    cast(world, p, 'blizzard', 25, 25);
    let slowest = Infinity;
    run(world, 0.6, () => (slowest = Math.min(slowest, p.vel)));
    expect(slowest).toBeCloseTo(v, 1);
  });
});

describe('Shatter', () => {
  it('blows up frozen enemies, and hurts and chills those beside them', () => {
    const { world, p } = arena();
    const frozen = dummy(world, 24, 20);
    const beside = dummy(world, 25.3, 20);
    const away = dummy(world, 24, 26);
    frozen.frozen = 5;
    cast(world, p, 'shatter');
    const ev = run(world, 0.5);
    expect(of(ev, 'shatter')).toHaveLength(1);
    const lost = (a: Actor) => a.maxHp - a.hp;
    expect(lost(frozen)).toBeGreaterThanOrEqual(D.skills.shatter.damage[0]);
    expect(lost(beside)).toBeGreaterThan(0);
    expect(beside.chill).toBeGreaterThan(0);
    expect(lost(away)).toBe(0);
    expect(frozen.frozen).toBe(0);
  });

  it('costs nothing when nothing is frozen', () => {
    const { world, p } = arena();
    dummy(world, 24, 20);
    const mana = p.mana;
    cast(world, p, 'shatter');
    const ev = run(world, 0.2);
    expect(of(ev, 'nothingFrozen')).toHaveLength(1);
    expect(p.mana).toBeGreaterThanOrEqual(mana);
    expect(p.cooldowns.shatter ?? 0).toBe(0);
  });

  it('goes with Blizzard: a storm, then everything under it bursts', () => {
    const { world, p } = arena();
    for (const [x, y] of [[25, 20], [26, 20.5], [25.4, 21]]) dummy(world, x, y);
    cast(world, p, 'blizzard', 25.4, 20.4);
    const froze = of(run(world, 3.2), 'freeze');
    expect(froze).toHaveLength(3);
    cast(world, p, 'shatter');
    expect(of(run(world, 0.3), 'shatter')).toHaveLength(3);
  });
});

describe('levels', () => {
  it('rise with kills, making her stronger and teaching new spells', () => {
    const { world, p } = arena(1);
    const before = { hp: p.maxHp, mana: p.maxMana, dmg: p.stats.damagePct };
    cast(world, p, 'blizzard', 25, 20);
    expect(of(run(world, 0.5), 'unknownSkill')).toHaveLength(1);
    p.hp = 10;
    let ups: ReturnType<typeof of<'levelUp'>> = [];
    let kills = 0;
    while (p.level < 3) {
      const e = world.addEnemy('ghoul', 30, 30);
      world.damage(e, 1e6, { fromX: 0, fromY: 0 });
      ups = ups.concat(of(world.drainEvents(), 'levelUp'));
      kills++;
      expect(kills).toBeLessThan(50);
    }
    expect(ups.map((e) => e.learned)).toEqual([['blizzard'], ['shatter']]);
    expect(p.maxHp).toBe(before.hp + 2 * D.player.perLevel.hp);
    expect(p.maxMana).toBe(before.mana + 2 * D.player.perLevel.mana);
    expect(p.stats.damagePct).toBe(before.dmg + 2 * D.player.perLevel.damagePct);
    expect(p.hp).toBe(p.maxHp);
  });

  it('carry over what is left, and stop at the top', () => {
    const { world, p } = arena(1);
    world.gainXp(p, xpToNext(D.player, 1) + 7);
    expect([p.level, p.xp]).toEqual([2, 7]);
    world.gainXp(p, 1e7);
    expect([p.level, p.xp]).toEqual([D.player.maxLevel, 0]);
  });

  it('give less for enemies she has outgrown, but always something', () => {
    expect(xpFor(10, 2, 1)).toBe(10);
    expect(xpFor(10, 2, 4)).toBe(10);
    expect(xpFor(10, 2, 6)).toBe(7);
    expect(xpFor(10, 2, 20)).toBe(1);
  });
});

describe('saving', () => {
  /** A game with a bit of everything: kills, loot on the ground and worn, a lit lantern, two levels seen. */
  const played = () => {
    const s = new Session(77, data);
    const p = s.player;
    p.guard = 1e9;
    const kill = (n: number) => {
      const foes = [...s.world.actors.values()].filter((a) => a.kind === 'enemy' && !a.boss);
      for (const a of foes.slice(0, n)) s.world.damage(a, 1e6, { fromX: 0, fromY: 0 });
    };
    const steps = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) {
        s.step(SIM_DT);
        for (const e of s.world.drainEvents()) s.handle(e);
      }
    };
    kill(4);
    const l = [...s.world.lanterns.values()][0];
    s.world.place(p, l.standX, l.standY);
    s.world.enqueue({ type: 'interact', actorId: p.id, targetId: l.id });
    steps(2);
    s.go({ level: 'crypt1', at: 'stairs' });
    p.guard = 1e9;
    kill(5);
    const present = s.world.dropPresent(p.x, p.y, 3, 'rare');
    steps(0.6);
    s.world.enqueue({ type: 'interact', actorId: p.id, targetId: present.id });
    steps(2);
    const item = [...s.world.drops.values()].find((d) => d.id === present.id)!;
    s.world.enqueue({ type: 'interact', actorId: p.id, targetId: item.id });
    steps(2);
    s.world.enqueue({ type: 'equip', actorId: p.id, itemId: item.item!.id });
    s.world.dropPresent(p.x + 2, p.y, 3, 'legendary');
    steps(0.1);
    return s;
  };
  const through = (s: Session) => Session.restore(JSON.parse(JSON.stringify(s.save())) as SaveGame, data);

  it('brings everything back, through plain text', () => {
    const s = played();
    const r = through(s);
    expect(r.save()).toEqual(s.save());
    expect(r.current.key).toBe('crypt1');
    expect(r.player.level).toBe(s.player.level);
    expect(r.player.xp).toBe(s.player.xp);
    expect(r.player.stats).toEqual(s.player.stats);
    expect(r.player.maxHp).toBe(s.player.maxHp);
    expect(Object.keys(r.player.inventory!.equipment).length).toBeGreaterThan(0);
    expect(r.lanterns().filter((l) => l.lantern.lit)).toHaveLength(1);
    expect(r.current.exploredCount).toBe(s.current.exploredCount);
    const foes = (o: Session) => [...o.world.actors.values()].filter((a) => a.kind === 'enemy').map((a) => [a.id, a.name, a.maxHp, a.speed, a.level, a.elite]);
    expect(foes(r)).toEqual(foes(s));
  });

  it('stays small enough to write often', () => {
    const s = played();
    s.go({ level: 'crypt2', at: 'respawn' });
    s.go({ level: 'crypt3', at: 'respawn' });
    expect(JSON.stringify(s.save()).length).toBeLessThan(60_000);
  });

  it('plays on the same way every time it is loaded', () => {
    const save = played().save();
    const go = () => {
      const s = Session.restore(structuredClone(save), data);
      s.player.guard = 0;
      const foe = [...s.world.actors.values()].find((a) => a.kind === 'enemy')!;
      s.world.place(s.player, foe.x + 1, foe.y);
      for (let i = 0; i < 600; i++) {
        if (i % 20 === 0) s.world.enqueue({ type: 'attack', actorId: s.player.id, targetId: foe.id });
        s.step(SIM_DT);
      }
      return s.save();
    };
    expect(go()).toEqual(go());
  });

  it('never hands out an id twice after loading', () => {
    const r = through(played());
    const ids = () => [...r.player.inventory!.bag.map((b) => b.item.id), ...Object.values(r.player.inventory!.equipment).map((i) => i!.id), ...[...r.world.drops.values()].flatMap((d) => [d.id, d.item?.id ?? -d.id]), ...r.world.actors.keys()];
    r.world.dropPresent(r.player.x, r.player.y, 3);
    r.world.addEnemy('imp', r.player.x, r.player.y);
    expect(new Set(ids()).size).toBe(ids().length);
  });

  it('wakes her at her lantern if it was saved while she lay dead', () => {
    const s = played();
    s.player.guard = 0;
    s.world.damage(s.player, 1e6, { fromX: 0, fromY: 0 });
    const r = through(s);
    expect(r.player.dead).toBe(false);
    expect(r.current.key).toBe('village');
    expect(r.player.hp).toBe(r.player.maxHp);
    const l = r.lanterns().find((o) => o.lantern.lit)!.lantern;
    expect([r.player.x, r.player.y]).toEqual([l.standX, l.standY]);
  });

  it('refuses a save from another version', () => {
    expect(() => Session.restore({ ...played().save(), version: 999 }, data)).toThrow(/version/);
  });
});
