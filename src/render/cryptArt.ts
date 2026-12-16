import Phaser from 'phaser';
import { hash2, Rng } from '../sim/rng';
import type { CryptFloor } from '../world/cryptGen';
import { canvasTexture, ellipse, fillPoly, linear, radial, shade, strokePoly, tracePath, type Ctx, type Pt } from './canvas';
import { ChunkPainter } from './ChunkPainter';
import { worldToScreen } from './iso';
import { propStamp } from './spriteArt';

/** Wall heights in px. Walls behind the action stand tall; those in front are cut low so they hide nothing. */
export const WALL_TALL = 66;
export const WALL_LOW = 14;
const WALL_VARIANTS = 4;
const FLOOR_VARIANTS = 6;

/** Stone colours for each floor: cold grey, then dark and damp, then scorched. */
const STONE = [
  { wall: '#6a7286', floor: '#6f7688', top: '#3a4154' },
  { wall: '#565f70', floor: '#5f6877', top: '#2e3546' },
  { wall: '#665654', floor: '#6a5c5a', top: '#362b2d' },
];

export function wallKey(depth: number, tall: boolean, v: number): string {
  return `crypt_wall_${depth}_${tall ? 't' : 'l'}_${v % WALL_VARIANTS}`;
}

export const CRYPT_ORIGIN: Record<string, readonly [number, number]> = {
  crypt_pillar: [32, 122],
  crypt_coffin: [38, 44],
  crypt_brazier: [22, 50],
  crypt_altar: [56, 92],
  crypt_bones: [18, 14],
  crypt_candles: [14, 22],
  crypt_rubble: [18, 14],
  stairs_up: [44, 92],
  stairs_down: [48, 28],
};

/** Textures for one floor of the crypt. */
export function generateCryptTextures(scene: Phaser.Scene, depth: number): void {
  // Nothing to draw when there's rendered art for it.
  if (propStamp(wallKey(depth, true, 0))) return;
  const stone = STONE[depth - 1];
  const rng = new Rng(500 + depth);
  for (let v = 0; v < WALL_VARIANTS; v++) {
    for (const tall of [true, false]) {
      const h = tall ? WALL_TALL : WALL_LOW;
      canvasTexture(scene, wallKey(depth, tall, v), 66, 34 + h, (ctx) => drawWall(ctx, rng, stone, h, v, depth));
    }
  }
  for (let v = 0; v < FLOOR_VARIANTS; v++) canvasTexture(scene, `crypt_floor_${v}`, 66, 34, (ctx) => drawFlag(ctx, rng, stone.floor, v));
  if (!scene.textures.exists('crypt_pillar')) drawProps(scene);
}

function drawWall(ctx: Ctx, rng: Rng, stone: (typeof STONE)[number], h: number, v: number, depth: number): void {
  // A block one tile wide, a px of overlap all round so no gaps show.
  const faces: [Pt, Pt, number][] = [
    [[0, 17], [33, 34], 0.62],
    [[33, 34], [66, 17], 1],
  ];
  for (const [a, b, light] of faces) {
    const quad: Pt[] = [a, b, [b[0], b[1] + h], [a[0], a[1] + h]];
    fillPoly(ctx, quad, linear(ctx, 0, 17, 0, 34 + h, [[0, shade(stone.wall, light * 1.12)], [1, shade(stone.wall, light * 0.62)]]));
    ctx.save();
    tracePath(ctx, quad);
    ctx.clip();
    // Courses of stone, each block its own shade
    const rows = Math.max(1, Math.round(h / 13));
    for (let r = 0; r < rows; r++) {
      const y0 = (r / rows) * h;
      const y1 = ((r + 1) / rows) * h;
      const cuts = r % 2 ? [0, 0.5, 1] : [0, 0.26, 0.76, 1];
      for (let c = 0; c + 1 < cuts.length; c++) {
        const at = (t: number, y: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + y];
        const block: Pt[] = [at(cuts[c], y0), at(cuts[c + 1], y0), at(cuts[c + 1], y1), at(cuts[c], y1)];
        fillPoly(ctx, block, rng.chance(0.5) ? `rgba(255,255,255,${rng.range(0, 0.07).toFixed(3)})` : `rgba(0,0,0,${rng.range(0, 0.16).toFixed(3)})`);
        strokePoly(ctx, block, 'rgba(8,10,18,0.55)', 1.1);
        strokePoly(ctx, [at(cuts[c] + 0.02, y0 + 1.2), at(cuts[c + 1] - 0.02, y0 + 1.2)], 'rgba(255,255,255,0.09)', 1, false);
      }
    }
    ctx.restore();
  }
  fillPoly(ctx, [[33, 0], [66, 17], [33, 34], [0, 17]], stone.top);
  strokePoly(ctx, [[0, 17], [33, 34], [66, 17]], shade(stone.wall, 1.35), 1.4, false);
  if (h === WALL_TALL) {
    if (depth < 3) {
      // Frost and icicles along the top
      for (let i = 0; i < 5; i++) {
        const t = rng.next();
        const right = rng.chance(0.5);
        const x = right ? 33 + t * 33 : t * 33;
        const y = right ? 34 - t * 17 : 17 + t * 17;
        fillPoly(ctx, [[x - 1.3, y], [x + 1.3, y], [x, y + rng.range(4, 13)]], 'rgba(205,232,248,0.7)');
      }
    } else if (v % 2 === 0) {
      // Veins of fire in the scorched stone
      for (const [w, c] of [[3.4, 'rgba(255,90,25,0.35)'], [1.3, '#ff9a3c']] as const) {
        strokePoly(ctx, [[46, 40], [50, 52], [45, 62], [51, 74], [48, 88]], c, w, false);
      }
    }
    if (v === 1) {
      // A niche with a skull
      const n: Pt[] = [[43, 52], [55, 46], [55, 63], [43, 69]];
      fillPoly(ctx, n, '#0a0c14');
      ellipse(ctx, 49, 60, 4, 4.2, '#c9c6b4');
      ellipse(ctx, 47.4, 60, 1, 1.3, '#14141c');
      ellipse(ctx, 50.6, 59.2, 1, 1.3, '#14141c');
    }
  }
}

function drawFlag(ctx: Ctx, rng: Rng, color: string, v: number): void {
  const d: Pt[] = [[33, 0], [66, 17], [33, 34], [0, 17]];
  fillPoly(ctx, d, shade(color, rng.range(0.86, 1.02)));
  ctx.save();
  tracePath(ctx, d);
  ctx.clip();
  const at = (x: number, y: number): Pt => [33 + (x - y) * 33, (x + y) * 17];
  // One slab, or two or four smaller ones
  const cuts: [number, number, number, number][] = v % 3 === 0 ? [[0, 0, 1, 1]] : v % 3 === 1 ? [[0, 0, 0.5, 1], [0.5, 0, 1, 1]] : [[0, 0, 0.55, 0.5], [0.55, 0, 1, 0.5], [0, 0.5, 0.42, 1], [0.42, 0.5, 1, 1]];
  for (const [x0, y0, x1, y1] of cuts) {
    const q: Pt[] = [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
    fillPoly(ctx, q, rng.chance(0.5) ? `rgba(255,255,255,${rng.range(0, 0.08).toFixed(3)})` : `rgba(0,0,0,${rng.range(0, 0.14).toFixed(3)})`);
    strokePoly(ctx, q, 'rgba(8,10,18,0.5)', 1.3);
    strokePoly(ctx, [at(x0 + 0.03, y1 - 0.03), at(x0 + 0.03, y0 + 0.03), at(x1 - 0.03, y0 + 0.03)], 'rgba(255,255,255,0.1)', 1, false);
  }
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.14)';
    ctx.fillRect(rng.int(0, 65), rng.int(0, 33), 1, 1);
  }
  if (v === 4) strokePoly(ctx, [at(0.1, 0.4), at(0.35, 0.5), at(0.5, 0.35), at(0.85, 0.6)], 'rgba(6,8,14,0.7)', 1.2, false);
  ctx.restore();
}

/** Paint a floor's flagstones, shadows and stains once into large textures. */
export function paintCryptFloor(scene: Phaser.Scene, map: CryptFloor, depth: number, voidColor: number): void {
  const { width: W, height: H } = map;
  const painter = new ChunkPainter(
    scene,
    { left: worldToScreen(0, H).x, right: worldToScreen(W, 0).x, top: 0, bottom: worldToScreen(W, H).y },
    voidColor,
  );
  const rng = new Rng(depth * 31 + W);
  const isFloor = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && map.floor[y * W + x] === 1;
  const each = (fn: (x: number, y: number, c: { x: number; y: number }) => void) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isFloor(x, y)) fn(x, y, worldToScreen(x + 0.5, y + 0.5));
  };
  each((x, y, c) => {
    const v = Math.floor(hash2(x, y, depth) * FLOOR_VARIANTS);
    const slab = propStamp(`crypt_floor_${depth}_${v}`);
    if (slab) painter.stamp(slab.texture, c.x, c.y, 40, { originX: slab.originX, originY: slab.originY }, slab.frame);
    else painter.stamp(`crypt_floor_${v}`, c.x, c.y, 40, {});
  });
  // Old stains, frost, and on the last floor, soot
  each((x, y, c) => {
    const roll = hash2(x, y, 77 + depth);
    if (roll > 0.2) return;
    const frost = depth < 3 && roll < 0.1;
    painter.stamp('brush_blob', c.x + rng.range(-14, 14), c.y + rng.range(-7, 7), 70, {
      tint: frost ? 0xb9dcf2 : 0x0a0b12,
      alpha: frost ? 0.28 : 0.34,
      scaleX: rng.range(0.8, 1.8),
      scaleY: rng.range(0.4, 0.8),
    });
  });
  // Shade gathers at the foot of the walls
  each((x, y) => {
    for (const [dx, dy] of [[-1, 0], [0, -1], [1, 0], [0, 1]]) {
      if (isFloor(x + dx, y + dy)) continue;
      const p = worldToScreen(x + 0.5 + dx * 0.45, y + 0.5 + dy * 0.45);
      painter.stamp('brush_blob', p.x, p.y, 60, { tint: 0x05060c, alpha: dx + dy < 0 ? 0.6 : 0.4, scaleX: 1.15, scaleY: 0.6 });
    }
  });
  painter.paint();
}

// ---------------------------------------------------------------------------------------------
// Furnishings

function box(ctx: Ctx, cx: number, cy: number, hw: number, hh: number, h: number, top: string, left: string, right: string): void {
  fillPoly(ctx, [[cx - hw, cy - h], [cx, cy + hh - h], [cx, cy + hh], [cx - hw, cy]], left);
  fillPoly(ctx, [[cx + hw, cy - h], [cx, cy + hh - h], [cx, cy + hh], [cx + hw, cy]], right);
  fillPoly(ctx, [[cx, cy - hh - h], [cx + hw, cy - h], [cx, cy + hh - h], [cx - hw, cy - h]], top);
  strokePoly(ctx, [[cx - hw, cy - h], [cx, cy + hh - h], [cx + hw, cy - h]], 'rgba(255,255,255,0.2)', 1, false);
}

function shadow(ctx: Ctx, x: number, y: number, rx: number, ry: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  ellipse(ctx, 0, 0, rx, rx, radial(ctx, 0, 0, rx, [[0, 'rgba(4,5,10,0.6)'], [1, 'rgba(4,5,10,0)']]));
  ctx.restore();
}

function drawProps(scene: Phaser.Scene): void {
  canvasTexture(scene, 'crypt_pillar', 64, 140, (ctx) => {
    shadow(ctx, 32, 122, 31, 13);
    box(ctx, 32, 122, 24, 12, 8, '#5b6377', '#333a4b', '#4d5568');
    ctx.fillStyle = linear(ctx, 16, 0, 48, 0, [[0, '#2b3142'], [0.62, '#7b8499'], [1, '#454d60']]);
    ctx.fillRect(16, 26, 32, 88);
    ellipse(ctx, 32, 114, 16, 7, linear(ctx, 16, 0, 48, 0, [[0, '#2b3142'], [0.62, '#7b8499'], [1, '#454d60']]));
    for (const x of [21, 27, 34, 41]) strokePoly(ctx, [[x, 30], [x, 116]], 'rgba(10,12,20,0.35)', 1.4, false);
    box(ctx, 32, 28, 23, 11.5, 10, '#6d768b', '#3a4153', '#5a6377');
  });

  canvasTexture(scene, 'crypt_coffin', 76, 62, (ctx) => {
    shadow(ctx, 38, 46, 36, 14);
    box(ctx, 38, 44, 30, 14, 17, '#7a8296', '#3c4456', '#5c6478');
    // Lid with a carved cross, pushed slightly aside
    fillPoly(ctx, [[40, 9], [71, 24], [41, 39], [9, 24]], '#8e97ab');
    strokePoly(ctx, [[40, 9], [71, 24], [41, 39], [9, 24]], '#c3cbdb', 1, false);
    strokePoly(ctx, [[25, 17], [57, 32]], '#4d566a', 3, false);
    strokePoly(ctx, [[50, 18], [32, 27]], '#4d566a', 3, false);
    strokePoly(ctx, [[9, 25], [40, 40], [71, 25]], '#0c0f18', 2, false);
  });

  canvasTexture(scene, 'crypt_brazier', 44, 60, (ctx) => {
    shadow(ctx, 22, 50, 19, 8);
    for (const x of [10, 22, 34]) strokePoly(ctx, [[22, 32], [x, 50 + (x === 22 ? 3 : 0)]], '#1c1f29', 3.2, false);
    ctx.beginPath();
    ctx.ellipse(22, 25, 16, 13, 0, 0, Math.PI);
    ctx.fillStyle = linear(ctx, 6, 0, 38, 0, [[0, '#15171f'], [0.6, '#4a4f5e'], [1, '#242833']]);
    ctx.fill();
    ellipse(ctx, 22, 25, 16, 6, '#3a3f4d');
    ellipse(ctx, 22, 25, 13.5, 4.8, radial(ctx, 22, 25, 14, [[0, '#ffd070'], [0.5, '#e85a1c'], [1, '#4a1408']]));
    for (const [x, y] of [[15, 25], [22, 27], [29, 25], [20, 23], [26, 23]]) ellipse(ctx, x, y, 3, 2, '#2a1512');
  });

  canvasTexture(scene, 'crypt_altar', 112, 124, (ctx) => {
    shadow(ctx, 56, 94, 54, 22);
    box(ctx, 56, 92, 48, 22, 8, '#574a4c', '#2a2125', '#433639');
    box(ctx, 56, 84, 38, 17, 30, '#6e5d5e', '#33282b', '#54444a');
    // Red cloth over the front corner, and a heap of burning coal
    fillPoly(ctx, [[34, 62], [56, 71], [78, 62], [78, 78], [56, 90], [34, 78]], '#7a1c24');
    strokePoly(ctx, [[34, 78], [56, 90], [78, 78]], '#d8a93f', 2.4, false);
    strokePoly(ctx, [[56, 73], [56, 87]], '#d8a93f', 2.4, false);
    strokePoly(ctx, [[50, 76], [62, 78]], '#d8a93f', 2.4, false);
    ellipse(ctx, 56, 52, 26, 10, radial(ctx, 56, 50, 26, [[0, '#ffe08a'], [0.45, '#ff7a22'], [1, 'rgba(120,20,8,0)']]));
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const r = 3 + i * 1.15;
      ellipse(ctx, 56 + Math.cos(a) * r, 50 + Math.sin(a) * r * 0.42, 4.2, 3.2, i % 3 ? '#241a1d' : '#b8401a');
    }
  });

  canvasTexture(scene, 'crypt_bones', 36, 22, (ctx) => {
    shadow(ctx, 18, 15, 15, 5);
    for (const [x0, y0, x1, y1] of [[6, 12, 18, 16], [14, 18, 27, 12], [22, 17, 31, 16]]) {
      strokePoly(ctx, [[x0, y0], [x1, y1]], '#1a1c26', 4.4, false);
      strokePoly(ctx, [[x0, y0], [x1, y1]], '#cfcab6', 2.6, false);
      ellipse(ctx, x0, y0, 2, 1.8, '#cfcab6');
      ellipse(ctx, x1, y1, 2, 1.8, '#cfcab6');
    }
    ellipse(ctx, 13, 8, 5.4, 5, '#1a1c26');
    ellipse(ctx, 13, 8, 4.6, 4.3, '#dcd7c2');
    ellipse(ctx, 11.3, 8.4, 1.2, 1.4, '#15161f');
    ellipse(ctx, 14.8, 8.4, 1.2, 1.4, '#15161f');
  });

  canvasTexture(scene, 'crypt_candles', 28, 28, (ctx) => {
    ellipse(ctx, 14, 23, 11, 4, '#b8ad92');
    for (const [x, h] of [[8, 9], [14, 14], [20, 7]]) {
      ctx.fillStyle = linear(ctx, x - 3, 0, x + 3, 0, [[0, '#a89c80'], [0.6, '#f4ead0'], [1, '#c0b493']]);
      ctx.fillRect(x - 2.4, 22 - h, 4.8, h);
      ellipse(ctx, x, 19.5 - h, 1.6, 2.8, '#ffd76a');
      ellipse(ctx, x, 20 - h, 0.8, 1.5, '#fffbe0');
    }
  });

  canvasTexture(scene, 'crypt_rubble', 36, 22, (ctx) => {
    shadow(ctx, 18, 15, 16, 6);
    for (const [x, y, r] of [[10, 13, 5], [20, 15, 6], [28, 12, 4], [16, 9, 4], [24, 8, 2.6]]) {
      fillPoly(ctx, [[x - r, y + r * 0.4], [x - r * 0.4, y - r * 0.7], [x + r * 0.6, y - r * 0.6], [x + r, y + r * 0.3], [x, y + r * 0.8]], linear(ctx, x - r, 0, x + r, 0, [[0, '#3a4152'], [1, '#798196']]));
    }
  });

  // Steps climbing into pale light, built against the wall
  canvasTexture(scene, 'stairs_up', 88, 112, (ctx) => {
    shadow(ctx, 44, 94, 42, 17);
    // Climbing away from the viewer's left, toward a doorway of moonlight
    const N = 6;
    const at = (u: number, v: number, h: number): Pt => [44 + (u - v) * 40, 72 + (u + v) * 20 - h];
    ellipse(ctx, 63, 26, 23, 25, radial(ctx, 63, 26, 25, [[0, 'rgba(228,241,255,1)'], [0.5, 'rgba(200,224,255,0.75)'], [1, 'rgba(180,212,255,0)']]));
    for (let i = N - 1; i >= 0; i--) {
      const v0 = (N - 1 - i) / N;
      const v1 = v0 + 1 / N;
      const h = (i + 1) * 8.5;
      const c = 84 + i * 22;
      fillPoly(ctx, [at(0, v1, h), at(1, v1, h), at(1, v1, 0), at(0, v1, 0)], `rgb(${c * 0.5},${c * 0.54},${c * 0.66})`);
      fillPoly(ctx, [at(1, v0, h), at(1, v1, h), at(1, v1, 0), at(1, v0, 0)], `rgb(${c * 0.7},${c * 0.74},${c * 0.86})`);
      fillPoly(ctx, [at(0, v0, h), at(1, v0, h), at(1, v1, h), at(0, v1, h)], `rgb(${c},${c + 6},${Math.min(255, c + 22)})`);
      strokePoly(ctx, [at(0, v1, h), at(1, v1, h), at(1, v0, h)], 'rgba(255,255,255,0.35)', 1, false);
    }
  });

  canvasTexture(scene, 'stairs_down', 96, 58, (ctx) => {
    const rim: Pt[] = [[48, 2], [94, 27], [48, 52], [2, 27]];
    fillPoly(ctx, rim, linear(ctx, 0, 0, 96, 0, [[0, '#3c4354'], [1, '#79829a']]));
    strokePoly(ctx, rim, '#0c0f18', 1.6);
    for (let i = 0; i < 6; i++) {
      const s = 0.84 - i * 0.11;
      const dy = 1 + i * 2.6;
      const c = Math.round(82 - i * 13);
      const q: Pt[] = [[48, 27 - 25 * s + dy], [48 + 46 * s, 27 + dy], [48, 27 + 25 * s + dy], [48 - 46 * s, 27 + dy]];
      fillPoly(ctx, q, `rgb(${c},${c + 2},${c + 10})`);
      strokePoly(ctx, [q[3], q[0], q[1]], 'rgba(5,6,12,0.75)', 2, false);
    }
    ellipse(ctx, 48, 41, 17, 7, radial(ctx, 48, 41, 17, [[0, 'rgba(255,90,35,0.6)'], [1, 'rgba(120,20,8,0)']]));
  });
}
