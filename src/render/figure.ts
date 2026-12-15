import type { Ctx, Pt } from './canvas';

/*
 * A tiny toolkit for drawing creatures that can face any direction. A creature is a list of
 * parts placed in its own space (side, forward, height, in px). They're projected for a yaw
 * angle, sorted back to front, outlined together and then filled, so overlapping balls read as
 * one body.
 *
 * Yaw is the direction it faces on the ground as seen on screen: 0 = right, PI/2 = toward the
 * viewer, PI = left, -PI/2 = away.
 */

export type P3 = readonly [side: number, forward: number, height: number];

export interface Part {
  z: number;
  outline?: (ctx: Ctx) => void;
  fill: (ctx: Ctx) => void;
}

export class Figure {
  private readonly parts: Part[] = [];
  private readonly cos: number;
  private readonly sin: number;

  constructor(
    readonly yaw: number,
    /** How much ground depth is flattened by the camera angle. */
    private readonly squash: number,
    private readonly ink: string,
  ) {
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
  }

  /** Screen position, and depth (positive = nearer the viewer). */
  at([side, forward, height]: P3): [x: number, y: number, z: number] {
    const z = forward * this.sin + side * this.cos;
    return [forward * this.cos - side * this.sin, z * this.squash - height, z];
  }

  add(part: Part): void {
    this.parts.push(part);
  }

  /** A shaded ball, lit by the moon from the upper right. */
  ball(p: P3, r: number, light: string, base: string, dark: string, zBias = 0): void {
    const [x, y, z] = this.at(p);
    this.add({
      z: z + zBias,
      outline: (ctx) => disc(ctx, x, y, r + 1, this.ink),
      fill: (ctx) => {
        const g = ctx.createRadialGradient(x + r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 1.1);
        g.addColorStop(0, light);
        g.addColorStop(0.5, base);
        g.addColorStop(1, dark);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  }

  /**
   * Like a ball, but shaded only from top to bottom, so a row of them blends into one smooth
   * body instead of showing every ball's rim.
   */
  flesh(p: P3, r: number, light: string, base: string, dark: string, zBias = 0): void {
    const [x, y, z] = this.at(p);
    this.add({
      z: z + zBias,
      outline: (ctx) => disc(ctx, x, y, r + 1, this.ink),
      fill: (ctx) => {
        const g = ctx.createLinearGradient(0, y - r, 0, y + r);
        g.addColorStop(0, light);
        g.addColorStop(0.5, base);
        g.addColorStop(1, dark);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  }

  /** A limb through several points. */
  limb(points: readonly P3[], width: number, color: string, opts: { zBias?: number; outline?: boolean } = {}): void {
    const pts = points.map((p) => this.at(p));
    const z = pts.reduce((s, p) => s + p[2], 0) / pts.length + (opts.zBias ?? 0);
    const trace = (ctx: Ctx, w: number, c: string) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.stroke();
    };
    this.add({
      z,
      outline: opts.outline === false ? undefined : (ctx) => trace(ctx, width + 2, this.ink),
      fill: (ctx) => trace(ctx, width, color),
    });
  }

  /** A flat polygon between points. */
  shape(points: readonly P3[], color: string, opts: { zBias?: number; outline?: boolean } = {}): void {
    const pts = points.map((p) => this.at(p));
    const z = pts.reduce((s, p) => s + p[2], 0) / pts.length + (opts.zBias ?? 0);
    const trace = (ctx: Ctx) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
    };
    this.add({
      z,
      outline:
        opts.outline === false
          ? undefined
          : (ctx) => {
              trace(ctx);
              ctx.strokeStyle = this.ink;
              ctx.lineWidth = 2;
              ctx.lineJoin = 'round';
              ctx.stroke();
            },
      fill: (ctx) => {
        trace(ctx);
        ctx.fillStyle = color;
        ctx.fill();
      },
    });
  }

  /**
   * A mark on the surface of a ball (an eye, a coal button), only drawn while it's on the
   * visible side. `azimuth` is measured from straight ahead.
   */
  mark(center: P3, r: number, azimuth: number, dy: number, draw: (ctx: Ctx, x: number, y: number, facing: number) => void): void {
    const a = this.yaw + azimuth;
    const facing = Math.sin(a);
    if (facing < 0.02) return;
    const [x, y, z] = this.at(center);
    this.add({ z: z + r + 1, fill: (ctx) => draw(ctx, x + Math.cos(a) * r, y + dy + facing * r * this.squash * 0.5, facing) });
  }

  draw(ctx: Ctx): void {
    this.parts.sort((a, b) => a.z - b.z);
    for (const p of this.parts) p.outline?.(ctx);
    for (const p of this.parts) p.fill(ctx);
  }
}

export function disc(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function spike(ctx: Ctx, a: Pt, b: Pt, tip: Pt, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(tip[0], tip[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.closePath();
  ctx.fill();
}
