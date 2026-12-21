import { describe, expect, it } from 'vitest';
import { COMBAT_DEFS } from '../src/data';
import type { Actor } from '../src/sim/actor';
import { addToBag, BAG_H, BAG_W, canMove, createInventory, moveItem, type Inventory } from '../src/sim/inventory';
import { plainItem, RARITIES, rollItem, rollRarity, type Item, type ItemType, type Rarity } from '../src/sim/items';
import { Rng } from '../src/sim/rng';
import { armorFactor, STAT_IDS, sumStats, type StatId } from '../src/sim/stats';
import { SIM_DT, World, type Drop, type SimEvent } from '../src/sim/world';
import { Grid } from '../src/systems/grid';

const loot = COMBAT_DEFS.loot;
const roll = (seed: number, rarity?: Rarity, level = 3, type?: ItemType) => rollItem(new Rng(seed), loot, { id: seed, level, rarity, type });
let nextId = 1000;
const make = (base: string): Item => plainItem(new Rng(1), loot, base, { id: nextId++, level: 1 });

describe('item data', () => {
  it('only refers to stats, bases and types that exist', () => {
    const stats = new Set<string>(STAT_IDS);
    for (const a of Object.values(loot.affixes)) expect(stats.has(a.stat)).toBe(true);
    for (const b of Object.values(loot.bases)) if (b.implicit) expect(stats.has(b.implicit.stat)).toBe(true);
    for (const l of Object.values(loot.legendaries)) {
      expect(loot.bases[l.base]).toBeDefined();
      for (const m of l.mods) expect(stats.has(m.stat)).toBe(true);
    }
    for (const type of Object.keys(COMBAT_DEFS.enemies)) expect(loot.tables[type]).toBeDefined();
  });

  it('offers enough different affixes for a full rare in every slot', () => {
    for (const type of new Set(Object.values(loot.bases).map((b) => b.type))) {
      const pool = Object.values(loot.affixes).filter((a) => a.types.includes(type));
      const usable = Math.min(3, pool.filter((a) => a.kind === 'prefix').length) + Math.min(3, pool.filter((a) => a.kind === 'suffix').length);
      expect(usable, type).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('rolling items', () => {
  it('gives the same item for the same seed', () => {
    for (let s = 0; s < 50; s++) expect(roll(s)).toEqual(roll(s));
  });

  it('gives each rarity the right number of affixes, never repeating one', () => {
    for (const rarity of ['common', 'magic', 'rare'] as const) {
      const [min, max] = loot.rarities[rarity].affixes;
      const seen = new Set<number>();
      for (let s = 0; s < 400; s++) {
        const item = roll(s, rarity);
        const n = item.mods.length - (loot.bases[item.base].implicit ? 1 : 0);
        expect(n).toBeGreaterThanOrEqual(min);
        expect(n).toBeLessThanOrEqual(max);
        seen.add(n);
        const rolled = item.mods.slice(item.mods.length - n).map((m) => m.stat);
        expect(new Set(rolled).size).toBe(rolled.length);
      }
      expect(seen.size).toBe(max - min + 1);
    }
  });

  it('only puts affixes where they belong', () => {
    for (let s = 0; s < 400; s++) {
      const item = roll(s, 'rare');
      const own = loot.bases[item.base].implicit?.stat;
      for (const m of item.mods) {
        if (m.stat === own) continue;
        expect(Object.values(loot.affixes).some((a) => a.stat === m.stat && a.types.includes(item.type))).toBe(true);
      }
    }
  });

  it('names magic items after their affixes and gives rares a name of their own', () => {
    const boots = Array.from({ length: 200 }, (_, s) => roll(s, 'magic', 1, 'boots')).find((i) => i.mods.some((m) => m.stat === 'moveSpeed'))!;
    expect(boots.name).toContain('Felt Boots of the Sleigh');
    expect(roll(5, 'rare').name).not.toContain(loot.bases[roll(5, 'rare').base].name);
  });

  it('gives legendaries their own name, effect and story', () => {
    const names = new Set(Array.from({ length: 200 }, (_, s) => roll(s, 'legendary')).map((i) => i.name));
    expect(names.size).toBe(Object.keys(loot.legendaries).length);
    expect(roll(1, 'legendary').effect).toBeTruthy();
  });

  it('respects item level', () => {
    for (let s = 0; s < 200; s++) expect(loot.bases[roll(s, 'common', 1).base].level).toBe(1);
  });

  it('follows the rarity weights, and can be told a minimum', () => {
    const rng = new Rng(9);
    const n = 20000;
    const count: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const r = rollRarity(rng, loot);
      count[r] = (count[r] ?? 0) + 1;
    }
    const total = RARITIES.reduce((s, r) => s + loot.rarities[r].weight, 0);
    for (const r of RARITIES) expect(Math.abs(count[r] / n - loot.rarities[r].weight / total)).toBeLessThan(0.012);
    for (let i = 0; i < 500; i++) expect(['rare', 'legendary']).toContain(rollRarity(rng, loot, 'rare'));
  });
});

/** No two items overlap and nothing sticks out of the bag. */
function expectTidy(inv: Inventory) {
  const cells = new Set<number>();
  for (const e of inv.bag) {
    for (let y = e.y; y < e.y + e.item.h; y++) {
      for (let x = e.x; x < e.x + e.item.w; x++) {
        expect(x >= 0 && y >= 0 && x < BAG_W && y < BAG_H).toBe(true);
        expect(cells.has(y * BAG_W + x)).toBe(false);
        cells.add(y * BAG_W + x);
      }
    }
  }
}

describe('inventory', () => {
  it('packs items until full, then refuses', () => {
    const inv = createInventory();
    let n = 0;
    while (addToBag(inv, make('woolCap'))) n++;
    expect(n).toBe((BAG_W * BAG_H) / 4);
    expectTidy(inv);
  });

  it('only accepts matching items in a slot, and rings on either hand', () => {
    const inv = createInventory();
    const cap = make('woolCap');
    const ring = make('copperBand');
    addToBag(inv, cap);
    addToBag(inv, ring);
    expect(moveItem(inv, cap.id, { kind: 'slot', slot: 'weapon' }).ok).toBe(false);
    expect(inv.bag).toHaveLength(2);
    expect(moveItem(inv, cap.id, { kind: 'slot', slot: 'helm' }).ok).toBe(true);
    expect(moveItem(inv, ring.id, { kind: 'slot', slot: 'ring2' }).ok).toBe(true);
    expect(moveItem(inv, ring.id, { kind: 'slot', slot: 'ring1' }).ok).toBe(true);
    expect(inv.equipment.ring1).toBe(ring);
    expect(inv.equipment.ring2).toBeUndefined();
    expect(inv.bag).toHaveLength(0);
  });

  it('swaps with what is worn, leaving the old item where the new one was', () => {
    const inv = createInventory();
    const [a, b] = [make('woolCap'), make('pointedHat')];
    inv.equipment.helm = a;
    inv.bag.push({ item: b, x: 6, y: 1 });
    expect(moveItem(inv, b.id, { kind: 'slot', slot: 'helm' }).ok).toBe(true);
    expect(inv.equipment.helm).toBe(b);
    expect(inv.bag).toEqual([{ item: a, x: 6, y: 1 }]);
  });

  it('swaps one item in the bag but refuses to displace two', () => {
    const inv = createInventory();
    const [cap, ring1, ring2] = [make('woolCap'), make('copperBand'), make('copperBand')];
    inv.bag.push({ item: cap, x: 0, y: 0 }, { item: ring1, x: 5, y: 0 }, { item: ring2, x: 6, y: 1 });
    const before = structuredClone(inv.bag);
    expect(canMove(inv, cap.id, { kind: 'bag', x: 5, y: 0 })).toBe(false);
    expect(moveItem(inv, cap.id, { kind: 'bag', x: 5, y: 0 }).ok).toBe(false);
    expect(inv.bag).toEqual(before);
    expect(moveItem(inv, cap.id, { kind: 'bag', x: 6, y: 1 }).ok).toBe(true);
    expect(inv.bag).toHaveLength(3);
    expectTidy(inv);
  });

  it('can nudge an item onto cells it already covers', () => {
    const inv = createInventory();
    const robe = make('patchedRobe');
    addToBag(inv, robe);
    expect(moveItem(inv, robe.id, { kind: 'bag', x: 1, y: 1 }).ok).toBe(true);
    expect(inv.bag).toEqual([{ item: robe, x: 1, y: 1 }]);
  });

  it('never loses, copies or overlaps items under random shuffling', () => {
    const rng = new Rng(4);
    const inv = createInventory();
    for (let i = 0; i < 9; i++) addToBag(inv, rollItem(rng, loot, { id: i + 1, level: 4 }));
    const all = () => [...inv.bag.map((e) => e.item.id), ...Object.values(inv.equipment).map((i) => i!.id)].sort((a, b) => a - b);
    const start = all();
    const slots = ['weapon', 'helm', 'chest', 'gloves', 'boots', 'amulet', 'ring1', 'ring2'] as const;
    for (let i = 0; i < 4000; i++) {
      const to = rng.chance(0.4)
        ? ({ kind: 'slot', slot: rng.pick(slots) } as const)
        : ({ kind: 'bag', x: rng.int(-1, BAG_W), y: rng.int(-1, BAG_H) } as const);
      moveItem(inv, rng.pick(start), to);
      expect(all()).toEqual(start);
      expectTidy(inv);
    }
  });
});

// ---------------------------------------------------------------------------------------------

function arena() {
  const world = new World(new Grid(30, 20), 1, { defs: COMBAT_DEFS });
  const p = world.addPlayer(10, 10);
  return { world, p };
}
function run(world: World, seconds: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    world.step();
    out.push(...world.drainEvents());
  }
  return out;
}
/** Put on an item with exactly these stats. */
function wear(world: World, p: Actor, mods: Partial<Record<StatId, number>>, extra: Partial<Item> = {}) {
  const item = { ...make('copperBand'), mods: Object.entries(mods).map(([stat, value]) => ({ stat: stat as StatId, value: value! })), ...extra };
  addToBag(p.inventory!, item);
  world.enqueue({ type: 'equip', actorId: p.id, itemId: item.id });
  world.step();
  world.drainEvents();
  return item;
}
const onGround = (world: World, kind: Drop['kind']) => [...world.drops.values()].filter((d) => d.kind === kind);

describe('drops', () => {
  it('always gives a present early on, and opens, reveals and picks it up', () => {
    const { world, p } = arena();
    world.place(p, 3, 3);
    const e = world.addEnemy('snowman', 15, 12);
    for (let i = 0; i < 3 && onGround(world, 'present').length === 0; i++) {
      world.damage(world.addEnemy('snowman', 15, 12), 999, { fromX: 0, fromY: 0 });
    }
    e.frozen = 999;
    world.actors.delete(e.id);
    const [present] = onGround(world, 'present');
    expect(present).toBeDefined();
    world.enqueue({ type: 'interact', actorId: p.id, targetId: present.id });
    const ev = run(world, 6);
    expect(ev.some((x) => x.type === 'unwrapStart')).toBe(true);
    expect(ev.some((x) => x.type === 'unwrapped')).toBe(true);
    expect(world.drops.get(present.id)!.kind).toBe('item');
    expect(p.inventory!.bag).toHaveLength(0);
    world.enqueue({ type: 'interact', actorId: p.id, targetId: present.id });
    run(world, 2);
    expect(world.drops.has(present.id)).toBe(false);
    expect(p.inventory!.bag.map((b) => b.item.id)).toEqual([present.item!.id]);
  });

  it('opens presents and gathers coins when walked over', () => {
    const { world, p } = arena();
    for (let i = 0; i < 25; i++) world.damage(world.addEnemy('snowman', 15, 10), 999, { fromX: 0, fromY: 0 });
    const coins = onGround(world, 'coins');
    const presents = onGround(world, 'present');
    expect(coins.length).toBeGreaterThan(5);
    const worth = coins.reduce((s, c) => s + c.amount, 0);
    for (const d of [...coins, ...presents]) {
      world.enqueue({ type: 'moveTo', actorId: p.id, x: d.x, y: d.y });
      run(world, 2.5);
    }
    expect(p.inventory!.coins).toBe(worth);
    expect(onGround(world, 'coins')).toHaveLength(0);
    expect(onGround(world, 'present')).toHaveLength(0);
  });

  it('can guarantee a minimum rarity, for bosses', () => {
    const { world } = arena();
    for (let i = 0; i < 100; i++) expect(['rare', 'legendary']).toContain(world.dropPresent(20, 15, 3, 'rare').item!.rarity);
  });

  it('leaves an item on the ground when the bag is full', () => {
    const { world, p } = arena();
    while (addToBag(p.inventory!, make('copperBand')));
    const d = world.dropPresent(11, 10, 2);
    run(world, 0.5);
    world.enqueue({ type: 'interact', actorId: p.id, targetId: d.id });
    run(world, 1.5);
    world.enqueue({ type: 'interact', actorId: p.id, targetId: d.id });
    const ev = run(world, 1);
    expect(ev.some((x) => x.type === 'bagFull')).toBe(true);
    expect(world.drops.has(d.id)).toBe(true);
  });

  it('drops every common item in the bag at once, and keeps the rest', () => {
    const { world, p } = arena();
    const inv = p.inventory!;
    const worn = inv.equipment.weapon!;
    const commons = [make('copperBand'), make('woolCap'), make('copperBand')];
    const keep = roll(7, 'magic');
    for (const item of [...commons, keep]) expect(addToBag(inv, item)).toBe(true);
    expect(commons.every((c) => c.rarity === 'common')).toBe(true);
    world.enqueue({ type: 'dropRarity', actorId: p.id, rarity: 'common' });
    run(world, 0.5);
    expect(inv.bag.map((e) => e.item)).toEqual([keep]);
    expect(inv.equipment.weapon).toBe(worn);
    expect(onGround(world, 'item').map((d) => d.item!.id).sort()).toEqual(commons.map((c) => c.id).sort());
    // Room again for what was left lying because the bag was full.
    expectTidy(inv);
  });

  it('puts a discarded item on the ground, where it can be picked up again', () => {
    const { world, p } = arena();
    const staff = p.inventory!.equipment.weapon!;
    world.enqueue({ type: 'moveItem', actorId: p.id, itemId: staff.id, to: { kind: 'ground' } });
    run(world, 1);
    expect(p.inventory!.equipment.weapon).toBeUndefined();
    expect(p.stats.weaponMax).toBe(0);
    const [d] = onGround(world, 'item');
    world.enqueue({ type: 'interact', actorId: p.id, targetId: d.id });
    run(world, 2);
    expect(p.inventory!.bag[0].item).toBe(staff);
  });
});

describe('gear changes the fight', () => {
  const hitFor = (mods: Partial<Record<StatId, number>>, setup?: (e: Actor) => void) => {
    const { world, p } = arena();
    wear(world, p, mods);
    const e = world.addEnemy('snowman', 14, 10);
    e.maxHp = e.hp = 100000;
    setup?.(e);
    let total = 0;
    let n = 0;
    for (let i = 0; i < 60; i++) {
      world.place(e, 14, 10);
      e.chill = 0;
      world.enqueue({ type: 'cast', actorId: p.id, skill: 'iceShard', x: 14, y: 10 });
      for (const ev of run(world, 0.8)) {
        if (ev.type === 'hit' && ev.actorId === e.id) {
          total += ev.amount;
          n++;
        }
      }
      p.hp = p.maxHp;
    }
    return { average: total / n, hits: n };
  };

  it('more damage, from percentages, cold damage and frozen targets', () => {
    const plain = hitFor({}).average;
    expect(hitFor({ damagePct: 100 }).average / plain).toBeCloseTo(2, 0);
    expect(hitFor({ coldDamage: 5 }).average - plain).toBeCloseTo(5, 0);
    const freeze = (e: Actor) => void (e.frozen = 1e9);
    expect(hitFor({ frozenDamage: 100 }, freeze).average / plain).toBeCloseTo(2, 0);
  });

  it('health, mana and speed, without healing', () => {
    const { world, p } = arena();
    const [hp, mana, speed] = [p.maxHp, p.maxMana, p.speed];
    p.hp = hp / 2;
    const item = wear(world, p, { maxHp: 50, maxMana: 20, moveSpeed: 10 });
    expect([p.maxHp, p.maxMana]).toEqual([hp + 50, mana + 20]);
    expect(p.speed).toBeCloseTo(speed * 1.1);
    expect(p.hp / p.maxHp).toBeCloseTo(0.5, 2);
    world.enqueue({ type: 'unequip', actorId: p.id, slot: 'ring1' });
    world.step();
    expect([p.maxHp, p.maxMana, p.speed]).toEqual([hp, mana, speed]);
    expect(p.inventory!.bag.map((b) => b.item)).toEqual([item]);
  });

  it('armor softens hits', () => {
    const { world, p } = arena();
    wear(world, p, { armor: 60 });
    world.damage(p, 20, { fromX: 0, fromY: 0 });
    expect(p.maxHp - p.hp).toBe(10);
    expect(armorFactor(0)).toBe(1);
    expect(armorFactor(1e6)).toBeGreaterThan(0);
  });

  it('attack speed throws more shards in the same time', () => {
    const count = (attackSpeed: number) => {
      const { world, p } = arena();
      wear(world, p, { attackSpeed });
      let casts = 0;
      for (let i = 0; i < 600; i++) {
        world.enqueue({ type: 'cast', actorId: p.id, skill: 'iceShard', x: 20, y: 10 });
        world.step();
        casts += world.drainEvents().filter((e) => e.type === 'castStart').length;
      }
      return casts;
    };
    expect(count(50) / count(0)).toBeGreaterThan(1.4);
  });

  it('legendary effects: extra shards, piercing, healing on kill, shorter nova cooldown', () => {
    const extra = arena();
    wear(extra.world, extra.p, { extraShards: 2 });
    extra.world.enqueue({ type: 'cast', actorId: extra.p.id, skill: 'iceShard', x: 20, y: 10 });
    run(extra.world, 0.2);
    expect(extra.world.projectiles.size).toBe(3);

    const pierce = arena();
    wear(pierce.world, pierce.p, { pierce: 1, lifeOnKill: 10 });
    const line = [13, 15, 17].map((x) => {
      const e = pierce.world.addEnemy('wolf', x, 10);
      e.frozen = 999;
      e.hp = 1;
      return e;
    });
    pierce.p.hp = 50;
    pierce.p.sinceHurt = 0;
    pierce.world.enqueue({ type: 'cast', actorId: pierce.p.id, skill: 'iceShard', x: 20, y: 10 });
    run(pierce.world, 1);
    expect(line.map((e) => e.dead)).toEqual([true, true, false]);
    expect(pierce.p.hp).toBeGreaterThan(69);
    expect(pierce.p.hp).toBeLessThan(72);

    const nova = arena();
    wear(nova.world, nova.p, { novaCooldown: 35 });
    nova.world.enqueue({ type: 'cast', actorId: nova.p.id, skill: 'frostNova', x: 0, y: 0 });
    nova.world.step();
    expect(nova.p.cooldowns.frostNova).toBeCloseTo(COMBAT_DEFS.skills.frostNova.cooldown * 0.65, 1);
  });

  it('adds up everything worn', () => {
    const a = { ...make('woolCap'), armor: 5, mods: [{ stat: 'maxHp' as const, value: 10 }] };
    const b = { ...make('candyCaneStaff'), mods: [{ stat: 'maxHp' as const, value: 4 }] };
    const s = sumStats([a, undefined, b]);
    expect([s.armor, s.maxHp, s.weaponMin, s.weaponMax]).toEqual([5, 14, 2, 4]);
  });
});
