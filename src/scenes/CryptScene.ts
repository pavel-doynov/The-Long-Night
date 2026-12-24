import Phaser from 'phaser';
import { COMBAT_DEFS } from '../data';
import { CRYPT_ORIGIN, generateCryptTextures, paintCryptFloor, WALL_LOW, WALL_TALL, wallKey } from '../render/cryptArt';
import { wallHeight } from '../world/cryptGen';
import { DEPTH } from '../render/depths';
import { worldToScreen } from '../render/iso';
import { addProp, propStamp } from '../render/spriteArt';
import { hash2 } from '../sim/rng';
import type { Level } from '../sim/session';
import { PlayScene, type Look } from './PlayScene';

const BACKGROUND = 0x05060c;

/** The catacombs under the church. Almost no light but your own. */
export class CryptScene extends PlayScene<Extract<Level, { kind: 'crypt' }>> {
  protected readonly ambience = 'drone' as const;
  protected readonly space = 'crypt' as const;
  protected readonly steps = ['stepStone1', 'stepStone2', 'stepStone3'] as const;
  protected readonly look: Look = {
    ambient: 0x10131f,
    background: BACKGROUND,
    light: { radius: 300, color: 0xd9e4ff, intensity: 0.92 },
  };
  private vignette!: Phaser.GameObjects.Image;

  constructor() {
    super('Crypt');
  }

  protected enemyTypes(): string[] {
    const types = new Set(this.level.map.spawns.flatMap((s) => s.enemies.map(([type]) => type)));
    if (types.has('bishop')) types.add(COMBAT_DEFS.bishop.minion);
    return [...types];
  }

  protected footprintAlpha(): number {
    return 0;
  }

  protected buildScenery(): void {
    const { map, depth } = this.level;
    generateCryptTextures(this, depth);
    paintCryptFloor(this, map, depth, BACKGROUND);
    this.buildWalls();

    const place = (key: string, x: number, y: number) => {
      const p = worldToScreen(x, y);
      const depth = this.sorter.depthFor(x, y);
      if (propStamp(key)) return addProp(this, p.x, p.y, key).setDepth(depth);
      const [ox, oy] = CRYPT_ORIGIN[key];
      const img = this.add.image(p.x, p.y, key);
      return img.setOrigin(ox / img.width, oy / img.height).setDepth(depth);
    };
    for (const [x, y] of map.pillars) this.occluders.add(place('crypt_pillar', x + 0.5, y + 0.5), 0.1);
    for (const [x, y] of map.coffins) place('crypt_coffin', x + 0.5, y + 0.5).setFlipX(hash2(x, y, 3) < 0.5);
    for (const [x, y] of map.braziers) {
      const img = place('crypt_brazier', x + 0.5, y + 0.5);
      this.buildFire(img.x, img.y - 24, img.depth, 0.85);
      this.lighting.add({ x: x + 0.5, y: y + 0.5, z: 34, color: 0xffb06a, radius: 235, intensity: 0.9, flicker: true });
    }
    if (map.altar) {
      const [x, y] = map.altar;
      const img = place('crypt_altar', x + 0.5, y + 0.5);
      for (const [dx, s] of [[-13, 0.9], [0, 1.35], [13, 0.95]]) this.buildFire(img.x + dx, img.y - 38, img.depth, s);
      this.lighting.add({ x: x + 0.5, y: y + 0.5, z: 50, color: 0xff8a4a, radius: 420, intensity: 1, flicker: true });
    }
    for (const d of map.decor) {
      const img = place(`crypt_${d.kind}`, d.x, d.y).setFlipX((d.variant & 1) !== 0);
      if (d.kind !== 'candles') continue;
      this.lighting.add({ x: d.x, y: d.y, z: 12, color: 0xffd9a0, radius: 105, intensity: 0.75, flicker: true });
      this.add.image(img.x, img.y - 14, 'light').setTint(0xffc060).setBlendMode(Phaser.BlendModes.ADD).setScale(0.2).setAlpha(0.5).setDepth(img.depth + 0.01);
    }
    // The steps face into the room, whichever wall they're against.
    const { at: up, stand } = map.stairsUp;
    place('stairs_up', up[0] + 0.5, up[1] + 0.5).setFlipX(stand[0] !== up[0]);
    if (map.stairsDown) place('stairs_down', map.stairsDown.at[0] + 0.5, map.stairsDown.at[1] + 0.5).setDepth(DEPTH.footprint);
    if (map.lantern) {
      const [x, y] = map.lantern;
      const p = worldToScreen(x + 0.5, y + 0.5);
      const img = addProp(this, p.x, p.y, 'shrine_unlit').setDepth(this.sorter.depthFor(x + 0.5, y + 0.5));
      this.shrineSprites.set(`${x},${y}`, img);
      this.occluders.add(img, 0.3);
    }
  }

  private buildWalls(): void {
    const { map, depth } = this.level;
    const { width: W, height: H } = map;
    const isFloor = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && map.floor[y * W + x] === 1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (isFloor(x, y)) continue;
        const height = wallHeight(isFloor, x, y);
        if (!height) continue;
        const h = height === 'low' ? WALL_LOW : WALL_TALL;
        const p = worldToScreen(x + 0.5, y + 0.5);
        const key = wallKey(depth, height === 'tall', Math.floor(hash2(x, y, 9) * 4));
        const img = propStamp(key) ? addProp(this, p.x, p.y, key) : this.add.image(p.x, p.y, key).setOrigin(0.5, (17 + h) / (34 + h));
        img.setDepth(this.sorter.depthFor(x + 0.5, y + 0.5));
      }
    }
  }

  protected buildAir(): void {
    const deep = this.level.depth === 3;
    // Dust in the first floors, drifting sparks where the Bishop burns.
    this.add
      .particles(0, 0, 'dot', {
        x: { min: 0, max: 2600 },
        y: { min: 0, max: 1600 },
        lifespan: 7000,
        speedX: { min: -8, max: 8 },
        speedY: deep ? { min: -26, max: -8 } : { min: -5, max: 6 },
        scale: { min: 0.3, max: 0.8 },
        alpha: { start: 0, end: 0.5, ease: (t: number) => Math.sin(t * Math.PI) },
        tint: deep ? [0xff9a4a, 0xff6a2a] : 0xa9b6d0,
        frequency: 70,
      })
      .setScrollFactor(0)
      .setDepth(DEPTH.snow);
    this.vignette = this.add.image(-2, -2, 'vignette').setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.vignette);
    // A little past every edge, so a scaled display can't leave a bright line along one.
    const fit = () => this.vignette.setDisplaySize(this.scale.width + 4, this.scale.height + 4);
    fit();
    this.scale.on('resize', fit);
    this.events.once('shutdown', () => this.scale.off('resize', fit));
  }

  protected updateAir(): void {}
}
