import { generateCrypt, type CryptDef, type CryptFloor } from '../world/cryptGen';
import { loadMap, type LevelMap, type MapData, type TileDef } from '../world/mapLoader';
import type { Actor } from './actor';
import type { CombatDefs } from './defs';
import { reveal } from './explore';
import { World, type Lantern, type LevelTarget, type SimEvent } from './world';

/** A place you can be: its world keeps going from where you left it. */
export type Level = {
  key: string;
  title: string;
  subtitle: string;
  world: World;
  /** When the player last left, by the session's clock. */
  left: number;
  /** 1 for every tile that's been seen, for the map. */
  explored: Uint8Array;
  exploredCount: number;
} & (
  | { kind: 'village'; map: LevelMap }
  | { kind: 'crypt'; map: CryptFloor; depth: number }
);

export interface SessionData {
  defs: CombatDefs;
  village: MapData;
  tiles: Record<string, TileDef>;
  crypt: CryptDef;
}

/** Each level hands out ids from its own range, so items carried between them never clash. */
const ID_RANGE = 1_000_000;

const cryptKey = (depth: number) => `crypt${depth}`;

/**
 * One playthrough: the player, every level visited so far, and which one they're in.
 * Levels are made the first time they're entered. The seed decides all of them.
 */
export class Session {
  readonly levels = new Map<string, Level>();
  readonly player: Actor;
  current: Level;
  /** Seconds played. */
  clock = 0;
  /** Where she rises after dying. */
  /** Tile she was on when the map was last filled in. */
  private lookedFrom = -1;
  private respawn: { level: string; x: number; y: number };

  constructor(
    readonly seed: number,
    private readonly data: SessionData,
  ) {
    this.current = this.level('village');
    const [x, y] = (this.current.map as LevelMap).markers.spawn;
    this.player = this.current.world.addPlayer(x, y);
    this.respawn = { level: 'village', x, y };
  }

  get world(): World {
    return this.current.world;
  }

  /** Every lantern in the levels visited so far. */
  lanterns(): { level: Level; lantern: Lantern }[] {
    return [...this.levels.values()].flatMap((level) => [...level.world.lanterns.values()].map((lantern) => ({ level, lantern })));
  }

  /** Advance the current level one step. */
  step(dt: number): void {
    this.world.step();
    this.clock += dt;
    this.lookAround();
  }

  /** Fill in the map around her whenever she reaches a new tile. */
  private lookAround(): void {
    const { current: level, player } = this;
    const tile = Math.floor(player.y) * level.map.width + Math.floor(player.x);
    if (tile === this.lookedFrom) return;
    this.lookedFrom = tile;
    const isFloor = (x: number, y: number) => level.kind === 'village' || level.map.floor[y * level.map.width + x] === 1;
    level.exploredCount += reveal(level.explored, level.map.sight, isFloor, player.x, player.y).length;
  }

  /** React to what happened in the world. Returns where to go, if it means leaving this level. */
  handle(e: SimEvent): LevelTarget | null {
    switch (e.type) {
      case 'lanternLit':
      case 'lanternUse':
      case 'travel': {
        const l = this.world.lanterns.get(e.lanternId)!;
        this.respawn = { level: this.current.key, x: l.standX, y: l.standY };
        return null;
      }
      case 'leave':
        return e.to;
      case 'rise':
        return { level: this.respawn.level, at: 'respawn' };
      default:
        return null;
    }
  }

  /** Move the player to another level (or elsewhere in this one). */
  go(to: LevelTarget): void {
    const { player } = this;
    const from = this.current;
    from.world.release(player);
    from.left = this.clock;
    const level = this.level(to.level);
    const { world } = level;
    this.current = level;
    this.lookedFrom = -1;
    if (level !== from) world.catchUp(this.clock - level.left);

    let x: number;
    let y: number;
    if (to.at === 'respawn') ({ x, y } = this.respawn);
    else if (to.at === 'lantern') {
      const l = [...world.lanterns.values()].find((o) => o.key === to.lantern)!;
      [x, y] = [l.standX, l.standY];
      this.respawn = { level: level.key, x, y };
    } else {
      // Arrive at the stairs that lead back the way we came.
      const stairs = [...world.exits.values()].find((o) => o.to.level === from.key)!;
      [x, y] = [stairs.standX, stairs.standY];
    }
    world.receive(player, x, y);
  }

  /** Get a level, making it on the first visit. */
  level(key: string): Level {
    const known = this.levels.get(key);
    if (known) return known;
    const level = key === 'village' ? this.makeVillage() : this.makeCrypt(Number(key.slice('crypt'.length)));
    this.levels.set(key, level);
    return level;
  }

  private makeVillage(): Level {
    const { defs, village, tiles } = this.data;
    const map = loadMap(village, tiles);
    const [cx, cy] = map.markers.crypt;
    const world = new World(map.grid, this.seed, {
      defs,
      idBase: 0,
      sight: map.sight,
      lanterns: map.markers.lanterns,
      outdoors: { campfires: map.markers.campfires, houses: map.structures.filter((s) => s.kind === 'house') },
      exits: [{ at: [cx, cy], stand: [cx, cy + 1], down: true, label: 'Into the crypt', to: { level: cryptKey(1), at: 'stairs' } }],
      eliteChance: 0.06,
    });
    world.addPacks(map.spawns);
    // She knows the village.
    const mapped = { explored: new Uint8Array(map.width * map.height).fill(1), exploredCount: map.width * map.height };
    return { kind: 'village', key: 'village', title: map.name, subtitle: '', world, map, left: this.clock, ...mapped };
  }

  private makeCrypt(depth: number): Level {
    const { defs, crypt } = this.data;
    const floor = crypt.floors[depth - 1];
    if (!floor) throw new Error(`The crypt has no floor ${depth}`);
    const seed = (this.seed ^ Math.imul(depth, 0x9e3779b1)) >>> 0;
    const map = generateCrypt(floor, seed);
    const up = depth === 1 ? { level: 'village', label: 'Up to the village' } : { level: cryptKey(depth - 1), label: 'Up' };
    const exits = [{ ...map.stairsUp, down: false, label: up.label, to: { level: up.level, at: 'stairs' } as LevelTarget }];
    if (map.stairsDown) exits.push({ ...map.stairsDown, down: true, label: 'Deeper into the crypt', to: { level: cryptKey(depth + 1), at: 'stairs' } });
    const world = new World(map.grid, seed, {
      defs,
      idBase: depth * ID_RANGE,
      sight: map.sight,
      depth,
      lanterns: map.lantern ? [{ key: cryptKey(depth), name: floor.lantern!, at: map.lantern }] : [],
      exits,
      eliteChance: floor.eliteChance,
      packsReturn: false,
    });
    world.addPacks(map.spawns);
    for (const [x, y] of map.gifts) world.dropPresent(x + 0.5, y + 0.5, depth + 2, 'magic');
    return { kind: 'crypt', key: cryptKey(depth), title: crypt.name, subtitle: floor.title, world, map, depth, left: this.clock, explored: new Uint8Array(map.width * map.height), exploredCount: 0 };
  }
}
