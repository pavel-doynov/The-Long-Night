import Phaser from 'phaser';
import { fillPoly, hexToNum, numToHex, shade, type Ctx, type Pt } from '../render/canvas';
import type { Actor } from '../sim/actor';
import type { Level } from '../sim/session';
import { TILE_DEFS } from '../data';

/** Half the width and height of a tile on the map picture, px. Same angle as the game itself. */
const HX = 6;
const HY = 3;
const PAD = 8;
/** Size of the corner map, px. */
export const MINIMAP_W = 190;
export const MINIMAP_H = 128;
/** The big map is the same picture, this much larger. */
const BIG = 2.1;
/** Enemies closer than this (tiles) are shown. */
const ENEMY_RANGE = 10;

const GHOST = 0.82;

/**
 * A map of the level that fills in as you explore. A small one sits in the corner; the big
 * one lies over the middle of the screen, and you can keep playing with it open.
 */
export class Minimap {
  big = false;
  private readonly frame: Phaser.GameObjects.Container;
  private readonly small: Phaser.GameObjects.Image;
  private readonly large: Phaser.GameObjects.Image;
  private readonly smallMarks: Phaser.GameObjects.Graphics;
  private readonly largeMarks: Phaser.GameObjects.Graphics;
  private readonly texture: Phaser.Textures.CanvasTexture;
  private readonly originX: number;
  private drawn = 0;
  private readonly known: Uint8Array;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly level: Level,
    private readonly player: Actor,
    depth: number,
  ) {
    const { width, height } = level.map;
    this.originX = height * HX + PAD;
    if (scene.textures.exists('minimap')) scene.textures.remove('minimap');
    const tex = scene.textures.createCanvas('minimap', (width + height) * HX + PAD * 2, (width + height) * HY + PAD * 2);
    if (!tex) throw new Error('Could not create the minimap texture');
    this.texture = tex;
    this.known = new Uint8Array(width * height);

    this.large = scene.add.image(0, 0, 'minimap').setOrigin(0).setScale(BIG).setAlpha(GHOST).setDepth(depth - 2).setVisible(false);
    this.largeMarks = scene.add.graphics().setDepth(depth - 1).setVisible(false);
    const back = scene.add.rectangle(0, 0, MINIMAP_W, MINIMAP_H, 0x070a14, 0.78).setOrigin(0).setStrokeStyle(2, 0xb8924e);
    this.small = scene.add.image(0, 0, 'minimap').setOrigin(0);
    this.smallMarks = scene.add.graphics();
    const hint = scene.add
      .text(MINIMAP_W - 6, MINIMAP_H - 4, 'M', { fontFamily: 'Georgia, serif', fontSize: '12px', color: '#c9a45c', stroke: '#070a14', strokeThickness: 3 })
      .setOrigin(1, 1);
    this.frame = scene.add.container(0, 0, [back, this.small, this.smallMarks, hint]).setDepth(depth);
  }

  toggle(on = !this.big): void {
    this.big = on;
    this.large.setVisible(on);
    this.largeMarks.setVisible(on);
  }

  /** Top right corner. Returns the y below it. */
  layout(screenWidth: number, scale: number): number {
    this.frame.setScale(scale).setPosition(Math.round(screenWidth - (MINIMAP_W + 10) * scale), Math.round(10 * scale));
    return this.frame.y + MINIMAP_H * scale;
  }

  setVisible(on: boolean): void {
    this.frame.setVisible(on);
  }

  contains(x: number, y: number): boolean {
    const { x: fx, y: fy, scale, visible } = this.frame;
    return visible && x >= fx && y >= fy && x <= fx + MINIMAP_W * scale && y <= fy + MINIMAP_H * scale;
  }

  update(): void {
    this.drawNews();
    const p = this.at(this.player.x, this.player.y);

    // Slide a window the size of the frame over the picture, keeping her in the middle.
    const left = p.x - MINIMAP_W / 2;
    const top = p.y - MINIMAP_H / 2;
    this.small.setPosition(-left, -top).setCrop(Math.max(0, left), Math.max(0, top), MINIMAP_W + Math.min(0, left), MINIMAP_H + Math.min(0, top));
    this.mark(this.smallMarks.clear(), (x, y) => ({ x: x - left, y: y - top }), 1, true);

    if (!this.big) return;
    const { width, height } = this.scene.scale;
    const ox = width / 2 - p.x * BIG;
    const oy = height * 0.45 - p.y * BIG;
    this.large.setPosition(ox, oy);
    this.mark(this.largeMarks.clear(), (x, y) => ({ x: ox + x * BIG, y: oy + y * BIG }), 1.5, false);
  }

  /** Where a point in the world is on the map picture. */
  private at(x: number, y: number): { x: number; y: number } {
    return { x: this.originX + (x - y) * HX, y: PAD + (x + y) * HY };
  }

  // -- The picture ------------------------------------------------------------------------------

  /** Add tiles explored since last time. */
  private drawNews(): void {
    if (this.level.exploredCount === this.drawn) return;
    this.drawn = this.level.exploredCount;
    const { width, height } = this.level.map;
    const ctx = this.texture.getContext();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (this.known[i] || !this.level.explored[i]) continue;
        this.known[i] = 1;
        this.drawTile(ctx, x, y);
      }
    }
    this.texture.refresh();
  }

  private drawTile(ctx: Ctx, x: number, y: number): void {
    const color = this.colorOf(x, y);
    if (!color) return;
    const c = this.at(x + 0.5, y + 0.5);
    const [l, t, r, b] = [c.x - HX, c.y - HY, c.x + HX, c.y + HY];
    const d: Pt[] = [[c.x, t - 0.4], [r + 0.6, c.y], [c.x, b + 0.4], [l - 0.6, c.y]];
    fillPoly(ctx, d, color);
  }

  private colorOf(x: number, y: number): string | null {
    const { level } = this;
    if (level.kind === 'crypt') {
      const open = level.map.floor[y * level.map.width + x] === 1;
      if (!open) return '#9c8a66';
      return level.map.sight.isWalkable(x, y) ? '#38425e' : '#6d6550';
    }
    const id = level.map.tiles[y * level.map.width + x];
    if (id === 'structure') return '#a98a5c';
    if (id === 'tree') return '#1f3a35';
    if (id === 'ice') return '#3f6fae';
    if (id === 'bridge') return '#7a5a3c';
    // Ground, dimmed to night
    return shade(numToHex(hexToNum(TILE_DEFS[id].color)), id === 'snow' || id === 'field' ? 0.34 : 0.52);
  }

  // -- Markers ----------------------------------------------------------------------------------

  private mark(g: Phaser.GameObjects.Graphics, place: (x: number, y: number) => { x: number; y: number }, size: number, clip: boolean): void {
    const { world, explored, map } = this.level;
    const spot = (x: number, y: number, edge = 4) => {
      const a = this.at(x, y);
      const p = place(a.x, a.y);
      if (clip && (p.x < edge || p.y < edge || p.x > MINIMAP_W - edge || p.y > MINIMAP_H - edge)) return null;
      return p;
    };
    const seen = (x: number, y: number) => explored[Math.floor(y) * map.width + Math.floor(x)] === 1;
    const dot = (p: { x: number; y: number } | null, r: number, color: number) => {
      if (!p) return;
      g.fillStyle(0x05070f, 0.9).fillCircle(p.x, p.y, (r + 1.3) * size);
      g.fillStyle(color, 1).fillCircle(p.x, p.y, r * size);
    };

    for (const e of world.exits.values()) {
      if (!seen(e.x, e.y)) continue;
      const p = spot(e.x, e.y, 7);
      if (!p) continue;
      // An arrow the way the stairs go
      const s = 5.5 * size * (e.down ? 1 : -1);
      g.fillStyle(0x05070f, 0.9).fillCircle(p.x, p.y, 7 * size);
      g.fillStyle(e.down ? 0xff7a45 : 0xbfdcff, 1).fillTriangle(p.x - 4.4 * size, p.y - s * 0.45, p.x + 4.4 * size, p.y - s * 0.45, p.x, p.y + s * 0.8);
    }
    for (const l of world.lanterns.values()) {
      if (!seen(l.x, l.y)) continue;
      const p = spot(l.x, l.y, 6);
      if (!p) continue;
      const r = 4.6 * size;
      g.fillStyle(0x05070f, 0.9).fillPoints(diamond(p.x, p.y, r + 1.6), true);
      g.fillStyle(l.lit ? 0xffd25e : 0x7485b0, 1).fillPoints(diamond(p.x, p.y, r), true);
    }
    for (const d of world.drops.values()) {
      if (d.kind === 'coins' || !d.item || !seen(d.x, d.y)) continue;
      const best = d.item.rarity === 'legendary' ? 0xff9b3d : d.item.rarity === 'rare' ? 0xffe16b : 0xe8ecf8;
      dot(spot(d.x, d.y), 1.7, best);
    }
    for (const a of world.actors.values()) {
      if (a.kind !== 'enemy' || !seen(a.x, a.y) || Math.hypot(a.x - this.player.x, a.y - this.player.y) > ENEMY_RANGE) continue;
      dot(spot(a.x, a.y), a.boss ? 5 : a.elite.length > 0 ? 3.4 : 2.1, a.boss ? 0xff5a20 : a.elite.length > 0 ? 0xffa03c : 0xf0434a);
    }
    // Her: an arrow pointing where she's facing
    const me = spot(this.player.x, this.player.y, 0);
    if (!me) return;
    const angle = Math.atan2((this.player.dirX + this.player.dirY) * 0.5, this.player.dirX - this.player.dirY);
    const tip = (a: number, r: number) => new Phaser.Math.Vector2(me.x + Math.cos(angle + a) * r * size, me.y + Math.sin(angle + a) * r * size);
    g.fillStyle(0x05070f, 1).fillPoints([tip(0, 8.6), tip(2.4, 7), tip(Math.PI, 2.4), tip(-2.4, 7)], true);
    g.fillStyle(0x8fe0ff, 1).fillPoints([tip(0, 6.6), tip(2.4, 5), tip(Math.PI, 1.6), tip(-2.4, 5)], true);
  }
}

function diamond(x: number, y: number, r: number): Phaser.Math.Vector2[] {
  return [new Phaser.Math.Vector2(x, y - r), new Phaser.Math.Vector2(x + r, y), new Phaser.Math.Vector2(x, y + r), new Phaser.Math.Vector2(x - r, y)];
}
