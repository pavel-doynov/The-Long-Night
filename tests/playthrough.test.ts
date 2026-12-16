import { describe, expect, it } from 'vitest';
import { COMBAT_DEFS, CRYPT, TILE_DEFS, VILLAGE_MAP } from '../src/data';
import type { Actor } from '../src/sim/actor';
import { defaultSlot } from '../src/sim/inventory';
import type { Item } from '../src/sim/items';
import { Session } from '../src/sim/session';
import { armorFactor } from '../src/sim/stats';
import { SIM_DT, type LevelTarget } from '../src/sim/world';
import { hasLineOfSight } from '../src/systems/pathfinding';

const data = { defs: COMBAT_DEFS, village: VILLAGE_MAP, tiles: TILE_DEFS, crypt: CRYPT };

/**
 * Plays a whole game: clears the village and every floor, wears the best of what it finds and
 * uses every spell it has learned. It dodges shots and backs off from crowds, but no better
 * than a person would.
 */
class Player {
  readonly s: Session;
  readonly report: string[] = [];
  deaths = 0;
  seconds = 0;
  won = false;
  private going: LevelTarget | null = null;
  private lowest = 1;
  private taken = 0;
  private hits = 0;
  private dealt = 0;

  constructor(seed: number) {
    this.s = new Session(seed, data);
  }

  get p(): Actor {
    return this.s.player;
  }

  play(): void {
    this.clear('village');
    for (const floor of ['crypt1', 'crypt2', 'crypt3']) {
      this.enter(floor);
      this.clear(floor);
      if (this.deaths > 12) return;
    }
  }

  /** Take the stairs down to a level, from wherever she is. */
  private enter(key: string): void {
    const way = ['village', 'crypt1', 'crypt2', 'crypt3'];
    for (let i = way.indexOf(this.s.current.key) + 1; i <= way.indexOf(key); i++) this.s.go({ level: way[i], at: 'stairs' });
  }

  private step(seconds: number, act: () => void = () => {}): void {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
      act();
      this.s.step(SIM_DT);
      this.seconds += SIM_DT;
      for (const e of this.s.world.drainEvents()) {
        if (e.type === 'hit') {
          if (e.actorId === this.p.id) this.taken += e.amount;
          else {
            this.dealt += e.amount;
            this.hits++;
          }
        }
        if (e.type === 'bossDead') this.won = true;
        if (e.type === 'death' && e.kind === 'player') this.deaths++;
        this.going = this.s.handle(e) ?? this.going;
      }
      this.lowest = Math.min(this.lowest, this.p.hp / this.p.maxHp);
      if (this.going) {
        this.s.go(this.going);
        this.going = null;
      }
      if (this.p.dead && this.p.deadTime > 2) this.s.world.enqueue({ type: 'respawn', actorId: this.p.id });
    }
  }

  private foes(): Actor[] {
    return [...this.s.world.actors.values()].filter((a) => a.kind === 'enemy');
  }

  private clear(key: string): void {
    const t0 = this.seconds;
    const left0 = this.foes().length;
    const d0 = this.deaths;
    this.lowest = 1;
    this.taken = this.hits = this.dealt = 0;
    const { x, y } = this.p;
    const lows: number[] = [];
    let boss = '';
    for (let guard = 0; guard < 60; guard++) {
      const left = this.foes().filter((a) => !a.summoned);
      if (left.length === 0) break;
      const next = left.sort((a, b) => +a.boss - +b.boss || Math.hypot(a.x - this.p.x, a.y - this.p.y) - Math.hypot(b.x - this.p.x, b.y - this.p.y))[0];
      this.lowest = 1;
      const started = this.seconds;
      const health = next.hp;
      this.hunt(next);
      if (next.boss) boss += ` | Bishop: ${Math.round(this.seconds - started)}s, ${next.dead ? 'beaten' : `${Math.round((next.hp / health) * 100)}% left`}, her lowest ${Math.round(this.lowest * 100)}%`;
      if (!this.p.dead && this.s.current.key === key) {
        this.loot();
        // Catch her breath.
        for (let i = 0; i < 25 && !this.hunted() && this.p.hp < this.p.maxHp * 0.9; i++) this.step(1);
      }
      lows.push(this.lowest);
      if (this.p.dead || this.s.current.key !== key) {
        if (this.deaths > 12) return;
        this.step(3);
        if (this.s.current.key !== key) this.enter(key);
        // Walk back in from the door.
        else this.s.world.place(this.p, x, y);
        this.p.warmth = 100;
        continue;
      }
      this.p.warmth = 100;
    }
    const g = this.p.stats;
    const average = lows.reduce((a, b) => a + b, 0) / Math.max(1, lows.length);
    this.report.push(
      `${key}: ${Math.round(this.seconds - t0)}s, level ${this.p.level}, died ${this.deaths - d0}x, lowest health per fight ${Math.round(average * 100)}% (worst ${Math.round(Math.min(1, ...lows) * 100)}%), lost ${Math.round(this.taken)} health, ` +
        `${(this.dealt / Math.max(1, this.hits)).toFixed(0)} per hit, health ${Math.round(this.p.maxHp)}, armor ${g.armor} (${Math.round(armorFactor(g.armor) * 100)}% gets through), ${left0} foes, ${this.foes().length} left${boss}`,
    );
  }

  /** Whether something is after her. */
  private hunted(): boolean {
    return this.foes().some((a) => a.ai!.mode !== 'idle' && a.ai!.mode !== 'return' && Math.hypot(a.x - this.p.x, a.y - this.p.y) < 12);
  }

  private hunt(target: Actor): void {
    const { world } = this.s;
    for (let t = 0; t < 120 && !this.p.dead; t += 1) {
      if (!world.actors.has(target.id) && !this.hunted()) return;
      if (this.s.world !== world) return;
      this.step(1, () => this.fight(target));
    }
  }

  private fight(target: Actor): void {
    const { world } = this.s;
    const { p } = this;
    // About as quick as a person: four decisions a second.
    if (p.dead || world.tick % 15 !== 0) return;
    const cast = (skill: 'frostNova' | 'blizzard' | 'shatter', x = p.x, y = p.y) => world.enqueue({ type: 'cast', actorId: p.id, skill, x, y });
    const ready = (skill: 'frostNova' | 'blizzard' | 'shatter') => p.level >= COMBAT_DEFS.skills[skill].level && !p.cooldowns[skill] && p.mana >= COMBAT_DEFS.skills[skill].mana && !p.cast;
    const near = this.foes()
      .map((a) => ({ a, d: Math.hypot(a.x - p.x, a.y - p.y) }))
      .filter(({ a, d }) => d < 9.5 && hasLineOfSight(world.sight, p, a, 0.16))
      .sort((a, b) => a.d - b.d);
    if (near.length === 0) {
      if (world.actors.has(target.id)) world.enqueue({ type: 'attack', actorId: p.id, targetId: target.id });
      return;
    }
    if (ready('shatter') && near.filter((n) => n.a.frozen > 0).length >= 2) return cast('shatter');
    if (ready('frostNova') && near.filter((n) => n.d < 2.8).length >= 2) return cast('frostNova');
    const crowd = near.find((n) => near.filter((o) => Math.hypot(o.a.x - n.a.x, o.a.y - n.a.y) < 2.2).length >= 3) ?? near.find((n) => n.a.boss || n.a.elite.length > 0);
    if (crowd && crowd.d < 8 && ready('blizzard')) return cast('blizzard', crowd.a.x, crowd.a.y);
    const { a, d } = near[0];
    const danger = [...world.projectiles.values()].find((s) => s.damage && Math.hypot(s.x - p.x, s.y - p.y) < 2.6 && (p.x - s.x) * s.dirX + (p.y - s.y) * s.dirY > 0);
    if (danger || (d < 2 && world.tick % 60 < 30)) {
      const [ux, uy] = danger ? [-danger.dirY, danger.dirX] : [(p.x - a.x) / (d || 1), (p.y - a.y) / (d || 1)];
      for (const k of [1, -1]) {
        const to = { x: p.x + ux * 2.2 * k, y: p.y + uy * 2.2 * k };
        if (!hasLineOfSight(world.grid, p, to, 0.3)) continue;
        world.enqueue({ type: 'moveTo', actorId: p.id, ...to });
        return;
      }
    }
    world.enqueue({ type: 'attack', actorId: p.id, targetId: a.id });
  }

  /** Open and gather everything lying about, and wear whatever is better. */
  private loot(): void {
    const { world } = this.s;
    for (let i = 0; i < 40 && !this.hunted() && !this.p.dead; i++) {
      const d = [...world.drops.values()].filter((o) => o.kind !== 'coins').sort((a, b) => Math.hypot(a.x - this.p.x, a.y - this.p.y) - Math.hypot(b.x - this.p.x, b.y - this.p.y))[0];
      if (!d || Math.hypot(d.x - this.p.x, d.y - this.p.y) > 14) break;
      if (d.kind === 'item') {
        // Don't bother picking up what won't be worn.
        if (!this.better(d.item!)) {
          world.drops.delete(d.id);
          continue;
        }
      }
      world.enqueue({ type: 'interact', actorId: this.p.id, targetId: d.id });
      this.step(1.2);
      const bag = this.p.inventory!.bag;
      for (const e of [...bag]) if (this.better(e.item)) world.enqueue({ type: 'equip', actorId: this.p.id, itemId: e.item.id });
      this.step(0.05);
      bag.length = 0;
    }
  }

  private better(item: Item): boolean {
    const rank = { common: 0, magic: 1, rare: 2, legendary: 3 };
    const worth = (i?: Item) => (i ? rank[i.rarity] * 10 + (i.damage?.[1] ?? 0) * 3 + (i.armor ?? 0) + i.level : -1);
    const inv = this.p.inventory!;
    return worth(item) > worth(inv.equipment[defaultSlot(inv, item.type)]);
  }
}

describe('a whole game', () => {
  it('can be played from the village to the end of the Bishop', () => {
    const games = Array.from({ length: 6 }, (_, seed) => {
      const g = new Player(seed + 1);
      g.play();
      return g;
    });
    for (const [i, g] of games.entries()) console.log(`GAME ${i + 1}: ${g.won ? 'won' : 'LOST'}, ${Math.round(g.seconds / 60)} min, died ${g.deaths}x\n  ${g.report.join('\n  ')}`);
    const won = games.filter((g) => g.won);
    expect(won.length).toBeGreaterThanOrEqual(5);
    for (const g of won) expect(g.p.level).toBeGreaterThanOrEqual(COMBAT_DEFS.skills.shatter.level);
  }, 120_000);
});
