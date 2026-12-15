import Phaser from 'phaser';

export type Ctx = CanvasRenderingContext2D;
export type Pt = readonly [number, number];

/** Create (or replace) a texture by drawing on a 2D canvas. */
export function canvasTexture(scene: Phaser.Scene, key: string, w: number, h: number, draw: (ctx: Ctx) => void): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const tex = scene.textures.createCanvas(key, Math.ceil(w), Math.ceil(h));
  if (!tex) throw new Error(`Could not create canvas texture "${key}"`);
  const ctx = tex.getContext();
  draw(ctx);
  tex.refresh();
}

export function tracePath(ctx: Ctx, pts: readonly Pt[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

export function fillPoly(ctx: Ctx, pts: readonly Pt[], style: string | CanvasGradient): void {
  tracePath(ctx, pts);
  ctx.fillStyle = style;
  ctx.fill();
}

export function strokePoly(ctx: Ctx, pts: readonly Pt[], style: string, width = 1, close = true): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.stroke();
}

export function hexToNum(hex: string): number {
  return parseInt(hex.replace('#', ''), 16);
}

export function numToHex(n: number): string {
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** Multiply a colour's brightness. */
export function shade(color: string, f: number): string {
  return numToHex(shadeNum(hexToNum(color), f));
}

export function shadeNum(c: number, f: number): number {
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return (ch((c >> 16) & 255) << 16) | (ch((c >> 8) & 255) << 8) | ch(c & 255);
}

export function lerpColor(a: number, b: number, t: number): number {
  const l = (x: number, y: number) => Math.round(x + (y - x) * t);
  return (
    (l((a >> 16) & 255, (b >> 16) & 255) << 16) | (l((a >> 8) & 255, (b >> 8) & 255) << 8) | l(a & 255, b & 255)
  );
}

export function radial(ctx: Ctx, x: number, y: number, r: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

export function linear(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, style: string | CanvasGradient): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = style;
  ctx.fill();
}
