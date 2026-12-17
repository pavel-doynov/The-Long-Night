import Phaser from 'phaser';
import { TILE_DEFS } from '../data';
import { Atmosphere } from '../render/Atmosphere';
import { lerpColor } from '../render/canvas';
import { DEPTH } from '../render/depths';
import { marginTreeAt, paintGround, VOID_COLOR } from '../render/GroundPainter';
import { depthAt, worldToScreen } from '../render/iso';
import { addProp, buildingArt } from '../render/spriteArt';
import { buildStructureArt, type StructureArt } from '../render/structures';
import { LIGHT_HEIGHT, TREE_VARIANTS } from '../render/textures';
import type { Level } from '../sim/session';
import type { Structure } from '../world/mapLoader';
import { PlayScene, type Look } from './PlayScene';

/** Tiles of decorative forest drawn outside the playable map. */
const FOREST_MARGIN = 8;

/** The village: moonlight, snow, houses and forest. */
export class OverworldScene extends PlayScene<Extract<Level, { kind: 'village' }>> {
  protected readonly ambience = 'wind' as const;
  protected readonly space = 'outdoors' as const;
  protected readonly steps = ['stepSnow1', 'stepSnow2', 'stepSnow3'] as const;
  protected readonly look: Look = {
    ambient: 0x6573a0,
    background: VOID_COLOR,
    light: { radius: 130, color: 0xb4d2ff, intensity: 0.6 },
  };
  private atmosphere!: Atmosphere;

  constructor() {
    super('Overworld');
  }

  protected enemyTypes(): string[] {
    return [...new Set(this.level.map.spawns.flatMap((s) => s.enemies.map(([type]) => type)))];
  }

  protected footprintAlpha(x: number, y: number): number {
    const tile = this.level.map.tiles[Math.floor(y) * this.level.map.width + Math.floor(x)];
    if (tile === 'bridge' || tile === 'ice') return 0;
    return tile === 'snow' || tile === 'field' ? 0.55 : 0.3;
  }

  protected buildScenery(): void {
    paintGround(this, this.level.map, TILE_DEFS, FOREST_MARGIN);
    this.buildStructures();
    this.buildTileProps();
    this.buildForestMargin();
    this.buildDecor();
  }

  protected buildAir(): void {
    this.atmosphere = new Atmosphere(this, this.level.map.width, this.level.map.height, DEPTH);
  }

  protected updateAir(dt: number, x: number, y: number): void {
    this.atmosphere.update(dt, x, y);
  }

  /** A rendered building where there is one for this footprint, or else one drawn in code. */
  private structureArt(s: Structure, index: number): StructureArt {
    const ready = buildingArt(s.kind, s.w, s.h);
    if (!ready) return buildStructureArt(this, s, index);
    const { x, y } = s;
    return {
      ...ready,
      lights: ready.lights.map((l) => ({ ...l, x: l.x + x, y: l.y + y })),
      chimney: ready.chimney && { ...ready.chimney, x: ready.chimney.x + x, y: ready.chimney.y + y },
    };
  }

  private buildStructures(): void {
    this.level.map.structures.forEach((s, i) => {
      const art = this.structureArt(s, i);
      const p = worldToScreen(s.x, s.y);
      const depth = this.sorter.addStructure(s);
      const img = this.add.image(p.x, p.y, art.key).setOrigin(art.originX, art.originY).setDepth(depth);
      this.occluders.add(img, 0.05);
      for (const l of art.lights) {
        this.lighting.add({ ...l });
        if (l.z > 0) {
          // A little bloom on each lit window.
          const g = worldToScreen(l.x, l.y);
          this.add
            .image(g.x, g.y - l.z, 'light')
            .setTint(l.color)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setScale(0.14, 0.18)
            .setAlpha(0.55)
            .setDepth(depth + 0.02);
        }
      }
      if (art.chimney) {
        const c = worldToScreen(art.chimney.x, art.chimney.y);
        this.add
          .particles(c.x, c.y - art.chimney.z, 'puff', {
            lifespan: { min: 4000, max: 6500 },
            frequency: 260,
            speedY: { min: -26, max: -14 },
            speedX: { min: 2, max: 12 },
            scale: { start: 0.35, end: 1.8 },
            alpha: { start: 0.28, end: 0 },
            tint: 0x8790a6,
          })
          .setDepth(DEPTH.fog - 1);
      }
    });
  }

  private buildTileProps(): void {
    const { width: w, height: h, tiles, variant } = this.level.map;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const def = TILE_DEFS[tiles[i]];
        if (!def.prop) continue;
        const v = variant[i];
        const c = worldToScreen(x + 0.5, y + 0.5);
        const depth = this.sorter.depthFor(x + 0.5, y + 0.5);
        const add = (key: string, anchor = key) => addProp(this, c.x, c.y, key, anchor).setDepth(depth);

        switch (def.prop) {
          case 'tree': {
            const k = v % 10 === 0 ? TREE_VARIANTS - 1 : v % (TREE_VARIANTS - 1);
            const img = add(`tree_${k}`, 'tree')
              .setScale(0.85 + (v % 7) * 0.04)
              .setFlipX((v & 32) !== 0);
            this.occluders.add(img);
            break;
          }
          case 'rock':
          case 'tomb':
          case 'crate':
          case 'barrel':
            add(def.prop).setFlipX((v & 1) !== 0);
            break;
          case 'well':
          case 'stall':
            this.occluders.add(add(def.prop), 0.1);
            break;
          case 'lamp': {
            this.occluders.add(add('lamp'), 0.3);
            const l = { x: x + 0.5, y: y + 0.5, z: LIGHT_HEIGHT.lamp };
            this.lighting.add({ ...l, color: 0xffdca6, radius: 180, intensity: 0.95, flicker: true });
            this.add
              .image(c.x, c.y - l.z, 'light')
              .setTint(0xffd590)
              .setBlendMode(Phaser.BlendModes.ADD)
              .setScale(0.22)
              .setAlpha(0.6)
              .setDepth(depth + 0.01);
            break;
          }
          case 'shrine': {
            const img = add('shrine_unlit');
            this.shrineSprites.set(`${x},${y}`, img);
            this.occluders.add(img, 0.3);
            break;
          }
          case 'campfire':
            this.buildCampfire(c.x, c.y, x + 0.5, y + 0.5, depth);
            break;
          case 'bridge':
            add('bridge').setDepth(DEPTH.footprint);
            break;
          case 'crypt':
            add('crypt').setDepth(DEPTH.footprint);
            this.lighting.add({ x: x + 0.5, y: y + 0.5, z: 0, color: 0xff4a20, radius: 80, intensity: 0.75, flicker: true });
            break;
        }
      }
    }
  }

  private buildCampfire(sx: number, sy: number, wx: number, wy: number, depth: number): void {
    this.add
      .image(sx, sy - 4, 'light')
      .setTint(0xff7a2a)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(1.5, 0.95)
      .setAlpha(0.3)
      .setDepth(DEPTH.groundFx);
    addProp(this, sx, sy, 'campfire').setDepth(depth);
    this.buildFire(sx, sy - 1, depth);
    this.lighting.add({ x: wx, y: wy, z: LIGHT_HEIGHT.campfire, color: 0xffb878, radius: 320, intensity: 1, flicker: true });
  }

  /** Dense dark forest beyond the playable edge, fading into the night. */
  private buildForestMargin(): void {
    const { width: w, height: h } = this.level.map;
    for (let y = -FOREST_MARGIN; y < h + FOREST_MARGIN; y++) {
      for (let x = -FOREST_MARGIN; x < w + FOREST_MARGIN; x++) {
        if (x >= 0 && y >= 0 && x < w && y < h) continue;
        if (!marginTreeAt(this.level.map, x, y)) continue;
        const out = Math.max(-x, -y, x - (w - 1), y - (h - 1));
        const f = Math.min(1, out / FOREST_MARGIN);
        const v = Math.floor((((x * 73856093) ^ (y * 19349663)) >>> 0) % 997);
        const c = worldToScreen(x + 0.5, y + 0.5);
        const img = addProp(this, c.x, c.y, `tree_${v % (TREE_VARIANTS - 1)}`, 'tree')
          .setScale(0.9 + (v % 6) * 0.05)
          .setFlipX((v & 1) !== 0)
          .setTint(lerpColor(0xffffff, VOID_COLOR, Math.pow(f, 0.7) * 0.9))
          .setDepth(depthAt(x + 0.5, y + 0.5));
        if (out <= 3) this.occluders.add(img);
      }
    }
  }

  private buildDecor(): void {
    for (const d of this.level.map.decor) {
      const c = worldToScreen(d.x, d.y);
      addProp(this, c.x, c.y, d.kind)
        .setFlipX((d.variant & 1) !== 0)
        .setScale(0.8 + (d.variant % 5) * 0.08)
        .setDepth(this.sorter.depthFor(d.x, d.y));
    }
  }
}
