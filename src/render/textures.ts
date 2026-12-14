import Phaser from 'phaser';
import { Rng } from '../sim/rng';
import type { BlockDef, TileDef } from '../world/mapLoader';

/*
 * Placeholder art, drawn in code at boot. Every texture key used by the game is defined here,
 * so swapping in real sprites later means loading files under the same keys.
 */

export const GROUND_VARIANTS = 3;
export const groundKey = (tile: string, v: number) => `ground_${tile}_${v % GROUND_VARIANTS}`;
export const blockKey = (tile: string, v: number) => `block_${tile}_${v}`;
/** Ground texture size: the 64x32 diamond plus 1px overlap on every side so tiles don't show seams. */
const GW = 66;
const GH = 34;

type Pt = { x: number; y: number };
const P = (x: number, y: number): Pt => ({ x, y });

const hex = (s: string) => parseInt(s.replace('#', ''), 16);

export function shade(color: number, f: number): number {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return (c((color >> 16) & 255) << 16) | (c((color >> 8) & 255) << 8) | c(color & 255);
}

function insideDiamond(x: number, y: number): boolean {
  return Math.abs(x - GW / 2) / (GW / 2) + Math.abs(y - GH / 2) / (GH / 2) <= 0.92;
}

export function generateTextures(scene: Phaser.Scene, defs: Record<string, TileDef>): void {
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const rng = new Rng(777);

  for (const [id, def] of Object.entries(defs)) {
    for (let v = 0; v < GROUND_VARIANTS; v++) {
      g.clear();
      drawGround(g, rng, hex(def.color), def.pattern);
      g.generateTexture(groundKey(id, v), GW, GH);
    }
    if (def.block) {
      const variants = def.block.windows ? 3 : 1;
      for (let v = 0; v < variants; v++) {
        g.clear();
        drawBlock(g, def.block, v);
        g.generateTexture(blockKey(id, v), 64, 32 + def.block.height);
      }
    }
  }

  drawTrees(g);
  drawSmallProps(g);
  drawWitch(g);
  drawEffects(g);
  g.destroy();
}

function drawGround(g: Phaser.GameObjects.Graphics, rng: Rng, base: number, pattern?: TileDef['pattern']): void {
  const cx = GW / 2;
  const cy = GH / 2;
  g.fillStyle(base, 1);
  g.fillPoints([P(cx, 0), P(GW, cy), P(cx, GH), P(0, cy)], true);

  for (let k = 0; k < 46; k++) {
    const x = rng.range(0, GW);
    const y = rng.range(0, GH);
    if (!insideDiamond(x, y)) continue;
    g.fillStyle(shade(base, rng.range(0.86, 1.14)), 1);
    g.fillRect(Math.floor(x), Math.floor(y), 2, 1);
  }

  switch (pattern) {
    case 'furrows':
      g.lineStyle(1, shade(base, 0.78), 0.8);
      parallelLines(g, cx, cy, 1, 5, 2, 12);
      break;
    case 'ice':
      g.lineStyle(1, shade(base, 1.45), 0.7);
      g.lineBetween(cx - 14, cy - 2, cx - 2, cy + 3);
      g.lineBetween(cx - 2, cy + 3, cx + 12, cy - 4);
      g.lineBetween(cx + 4, cy, cx + 9, cy + 6);
      break;
    case 'planks':
      g.lineStyle(1, shade(base, 0.6), 0.9);
      parallelLines(g, cx, cy, -1, 4, 3, 13);
      break;
    case 'stairs':
      for (let i = 0; i < 4; i++) {
        const s = 1 - i * 0.22;
        g.lineStyle(2, shade(0x55525f, 1 - i * 0.2), 1);
        g.strokePoints([P(cx, cy - 15 * s), P(cx + 30 * s, cy), P(cx, cy + 15 * s), P(cx - 30 * s, cy)], true);
      }
      break;
  }
}

/**
 * Lines parallel to one of the diamond's edges. dir = 1 runs along the (2, 1) edge, -1 along (2, -1).
 * Lines are spaced `spacing` px apart (measured along the other edge), `count` on each side of centre.
 */
function parallelLines(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  dir: 1 | -1,
  spacing: number,
  count: number,
  halfLen: number,
): void {
  for (let k = -count; k <= count; k++) {
    const ox = cx + k * spacing;
    const oy = cy - dir * k * spacing * 0.5;
    g.lineBetween(ox - halfLen, oy - dir * halfLen * 0.5, ox + halfLen, oy + dir * halfLen * 0.5);
  }
}

/** An isometric box one tile wide. Texture is 64 x (32 + height); the base diamond's centre is at (32, 16 + height). */
function drawBlock(g: Phaser.GameObjects.Graphics, b: BlockDef, windowVariant: number): void {
  const h = b.height;
  const wall = hex(b.wall);
  const top = hex(b.top);

  g.fillStyle(shade(wall, 0.72), 1);
  g.fillPoints([P(0, 16), P(32, 32), P(32, 32 + h), P(0, 16 + h)], true);
  g.fillStyle(wall, 1);
  g.fillPoints([P(64, 16), P(32, 32), P(32, 32 + h), P(64, 16 + h)], true);
  g.fillStyle(top, 1);
  g.fillPoints([P(32, 0), P(64, 16), P(32, 32), P(0, 16)], true);

  // Snow lip along the top edges of the walls.
  g.lineStyle(2, shade(top, 1.05), 0.9);
  g.lineBetween(0, 17, 32, 33);
  g.lineBetween(32, 33, 64, 17);

  if (windowVariant > 0 && h >= 30) {
    const y0 = 0.32 * h;
    const y1 = 0.68 * h;
    const quad =
      windowVariant === 1
        ? [P(11, 21.5 + y0), P(21, 26.5 + y0), P(21, 26.5 + y1), P(11, 21.5 + y1)]
        : [P(53, 21.5 + y0), P(43, 26.5 + y0), P(43, 26.5 + y1), P(53, 21.5 + y1)];
    g.fillStyle(0xffbe5c, 1);
    g.fillPoints(quad, true);
    g.lineStyle(1, 0x2a1a10, 1);
    g.strokePoints(quad, true);
  }
}

function drawTrees(g: Phaser.GameObjects.Graphics): void {
  // tree_0: broad pine, tree_1: narrow pine. 64 x 110, trunk base at y = 104.
  const shapes = [
    { w: 1, dark: 0x1a3029, mid: 0x203a31 },
    { w: 0.78, dark: 0x172a26, mid: 0x1d342d },
  ];
  shapes.forEach((s, i) => {
    g.clear();
    g.fillStyle(0x000000, 0.25);
    g.fillEllipse(32, 104, 40 * s.w, 12);
    g.fillStyle(0x3b2a1f, 1);
    g.fillRect(29, 88, 6, 16);
    const layers = [
      { base: 94, tip: 50, half: 26 },
      { base: 70, tip: 28, half: 20 },
      { base: 46, tip: 4, half: 14 },
    ];
    layers.forEach((l, k) => {
      const hw = l.half * s.w;
      g.fillStyle(k % 2 ? s.mid : s.dark, 1);
      g.fillTriangle(32 - hw, l.base, 32 + hw, l.base, 32, l.tip);
      // Snow cap on the upper part of each layer.
      const t = 0.45;
      const sy = l.tip + (l.base - l.tip) * t;
      g.fillStyle(0xcfd9e8, 1);
      g.fillTriangle(32 - hw * t, sy, 32 + hw * t, sy, 32, l.tip);
      g.fillStyle(0xcfd9e8, 0.7);
      g.fillTriangle(32 - hw, l.base, 32 - hw * 0.55, l.base - 3, 32 - hw * 0.2, l.base);
    });
    g.generateTexture(`tree_${i}`, 64, 110);
  });
}

function drawSmallProps(g: Phaser.GameObjects.Graphics): void {
  // Rock 40 x 28, base at y ~ 22.
  g.clear();
  g.fillStyle(0x000000, 0.25);
  g.fillEllipse(20, 23, 34, 9);
  g.fillStyle(0x5c616e, 1);
  g.fillEllipse(20, 17, 30, 16);
  g.fillStyle(0xcdd6e4, 1);
  g.fillEllipse(19, 12, 20, 7);
  g.generateTexture('rock', 40, 28);

  // Tombstone 24 x 34, base at y ~ 31.
  g.clear();
  g.fillStyle(0x000000, 0.25);
  g.fillEllipse(12, 31, 20, 6);
  g.fillStyle(0x50545f, 1);
  g.fillRoundedRect(5, 6, 14, 25, { tl: 7, tr: 7, bl: 0, br: 0 });
  g.fillStyle(0x3b3e47, 1);
  g.fillRect(11, 12, 2, 9);
  g.fillRect(8, 15, 8, 2);
  g.fillStyle(0xcdd6e4, 1);
  g.fillEllipse(12, 8, 12, 4);
  g.generateTexture('tomb', 24, 34);

  // Lantern shrine 32 x 80, base at y = 78. Unlit and lit versions.
  for (const lit of [false, true]) {
    g.clear();
    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(16, 77, 22, 6);
    g.fillStyle(0x3a2d24, 1);
    g.fillRect(14, 24, 4, 54);
    g.fillStyle(0x4a4a52, 1);
    g.fillRect(9, 74, 14, 4);
    g.fillStyle(0x24242b, 1);
    g.fillRect(7, 8, 18, 18);
    g.fillStyle(lit ? 0xffd27a : 0x10131a, 1);
    g.fillRect(10, 11, 12, 12);
    if (lit) {
      g.fillStyle(0xfff3cf, 1);
      g.fillRect(14, 14, 4, 6);
    }
    g.fillStyle(0x24242b, 1);
    g.fillTriangle(4, 9, 28, 9, 16, 0);
    g.fillStyle(0xcdd6e4, 1);
    g.fillTriangle(9, 6, 23, 6, 16, 1);
    g.generateTexture(lit ? 'shrine_lit' : 'shrine_unlit', 32, 80);
  }

  // Campfire base 48 x 28 (stones and logs), base centre at y ~ 18.
  g.clear();
  g.fillStyle(0x15120f, 1);
  g.fillEllipse(24, 18, 34, 14);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    g.fillStyle(i % 2 ? 0x5a5d68 : 0x6a6e7a, 1);
    g.fillCircle(24 + Math.cos(a) * 17, 18 + Math.sin(a) * 7, 3.5);
  }
  g.lineStyle(4, 0x4a3022, 1);
  g.lineBetween(14, 21, 34, 14);
  g.lineBetween(14, 14, 34, 21);
  g.generateTexture('campfire', 48, 28);

  // Flame 24 x 34, base at bottom.
  g.clear();
  g.fillStyle(0xff7a1f, 1);
  g.fillTriangle(3, 24, 21, 24, 12, 0);
  g.fillCircle(12, 24, 9);
  g.fillStyle(0xffc94a, 1);
  g.fillTriangle(7, 25, 17, 25, 12, 9);
  g.fillCircle(12, 26, 5);
  g.generateTexture('flame', 24, 34);
}

function drawWitch(g: Phaser.GameObjects.Graphics): void {
  // Frost Witch, 48 x 72, feet at y = 67.
  g.clear();
  // Staff
  g.lineStyle(2, 0x5a3d2b, 1);
  g.lineBetween(38, 22, 36, 67);
  // Robe
  g.fillStyle(0x24305c, 1);
  g.fillPoints([P(24, 24), P(37, 67), P(11, 67)], true);
  g.fillStyle(0x1b2449, 1);
  g.fillPoints([P(24, 24), P(24, 67), P(11, 67)], true);
  g.lineStyle(2, 0x9fd4ff, 1);
  g.lineBetween(12, 66, 36, 66);
  // Arm holding staff
  g.lineStyle(3, 0x24305c, 1);
  g.lineBetween(26, 32, 37, 38);
  // Head
  g.fillStyle(0xe6d3c4, 1);
  g.fillCircle(24, 24, 5.5);
  // Hat
  g.fillStyle(0x141a33, 1);
  g.fillEllipse(24, 20, 24, 6);
  g.fillTriangle(17, 20, 31, 20, 31, 0);
  g.lineStyle(2, 0x7fc8ff, 1);
  g.lineBetween(18, 18, 30, 18);
  // Staff crystal
  g.fillStyle(0xaee8ff, 1);
  g.fillTriangle(35, 20, 41, 20, 38, 10);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(38, 18, 1.5);
  g.generateTexture('witch', 48, 72);

  // Soft shadow under characters.
  g.clear();
  g.fillStyle(0x000000, 0.35);
  g.fillEllipse(20, 8, 36, 14);
  g.generateTexture('shadow', 40, 16);
}

function drawEffects(g: Phaser.GameObjects.Graphics): void {
  // Radial glow (white, tint it when used). Stacked translucent circles.
  g.clear();
  for (let r = 64; r > 0; r -= 2) {
    g.fillStyle(0xffffff, 0.035);
    g.fillCircle(64, 64, r);
  }
  g.generateTexture('glow', 128, 128);

  g.clear();
  g.fillStyle(0xffffff, 1);
  g.fillCircle(3, 3, 3);
  g.generateTexture('snowflake', 6, 6);
}
