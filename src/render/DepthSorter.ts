import Phaser from 'phaser';
import { depthAt } from './iso';

interface Footprint {
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
}

/** How far from a building (tiles) things are checked against it. Tall sprites need some slack. */
const REACH = 3;

/**
 * Draw order for an isometric world with multi-tile buildings.
 * Single-tile things sort by (x + y). A building sorts by its front corner, and anything
 * standing in front of one of its walls is lifted above it, which a single number per
 * building can't get right on its own.
 */
export class DepthSorter {
  private readonly structures: Footprint[] = [];

  addStructure(s: { x: number; y: number; w: number; h: number }): number {
    const depth = depthAt(s.x + s.w, s.y + s.h);
    this.structures.push({ x: s.x, y: s.y, w: s.w, h: s.h, depth });
    return depth;
  }

  depthFor(x: number, y: number): number {
    const base = depthAt(x, y);
    let d = base;
    for (const s of this.structures) {
      if (x < s.x - REACH || x > s.x + s.w + REACH || y < s.y - REACH || y > s.y + s.h + REACH) continue;
      const inFront = x >= s.x + s.w || y >= s.y + s.h;
      if (inFront && d <= s.depth) d = s.depth + 0.01 + base * 1e-4;
    }
    return d;
  }
}

interface Occluder {
  obj: Phaser.GameObjects.Image;
  bounds: Phaser.Geom.Rectangle;
  depth: number;
  alpha: number;
  base: number;
}

/** Fades objects that stand in front of the player so she's never hidden. */
export class Occluders {
  private readonly list: Occluder[] = [];

  add(obj: Phaser.GameObjects.Image, shrink = 0.15): void {
    const b = obj.getBounds();
    b.x += b.width * shrink;
    b.width *= 1 - shrink * 2;
    b.height *= 0.92;
    this.list.push({ obj, bounds: b, depth: obj.depth, alpha: obj.alpha, base: obj.alpha });
  }

  update(target: Phaser.Geom.Rectangle, targetDepth: number, dt: number): void {
    const k = 1 - Math.exp(-dt * 10);
    for (const o of this.list) {
      const hide = o.depth > targetDepth && Phaser.Geom.Rectangle.Overlaps(o.bounds, target);
      const want = hide ? o.base * 0.32 : o.base;
      if (Math.abs(o.alpha - want) < 0.005) continue;
      o.alpha += (want - o.alpha) * k;
      o.obj.setAlpha(o.alpha);
    }
  }
}
