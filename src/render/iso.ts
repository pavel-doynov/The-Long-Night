/** 2:1 isometric projection. World units are tiles; screen units are pixels. */
export const TILE_W = 64;
export const TILE_H = 32;
const HW = TILE_W / 2;
const HH = TILE_H / 2;

export function worldToScreen(x: number, y: number): { x: number; y: number } {
  return { x: (x - y) * HW, y: (x + y) * HH };
}

export function screenToWorld(sx: number, sy: number): { x: number; y: number } {
  return { x: (sx / HW + sy / HH) / 2, y: (sy / HH - sx / HW) / 2 };
}

/** Depth for objects standing on the ground: further down the screen draws in front. */
export function depthAt(x: number, y: number): number {
  return 10 + (x + y) * HH;
}
