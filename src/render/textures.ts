import Phaser from 'phaser';
import { Rng } from '../sim/rng';
import { canvasTexture, ellipse, fillPoly, linear, radial, strokePoly, tracePath, type Ctx, type Pt } from './canvas';

/*
 * Placeholder art, drawn with canvas gradients at boot. Every texture key the game uses is
 * defined here, so swapping in real sprites later means loading files under the same keys
 * (and updating PROP_ORIGIN to match).
 */

export const TREE_VARIANTS = 5;
export const GRAIN_VARIANTS = 4;

/** Ground anchor of each texture in pixels: where it touches the floor. */
export const PROP_ORIGIN: Record<string, readonly [number, number]> = {
  tree: [48, 142],
  rock: [24, 28],
  tomb: [14, 38],
  shrub: [20, 26],
  grass: [12, 16],
  crate: [20, 38],
  barrel: [16, 37],
  lamp: [16, 116],
  shrine_unlit: [22, 98],
  shrine_lit: [22, 98],
  campfire: [32, 22],
  flame: [16, 46],
  well: [40, 66],
  stall: [42, 74],
  bridge: [33, 17],
  crypt: [40, 24],
};

/** Height above the ground (px) of light-emitting parts, for placing lights. */
export const LIGHT_HEIGHT = { lamp: 88, shrine: 72, campfire: 14 } as const;

export function setAnchor(img: Phaser.GameObjects.Image, originKey: string): Phaser.GameObjects.Image {
  const [ox, oy] = PROP_ORIGIN[originKey];
  return img.setOrigin(ox / img.width, oy / img.height);
}

export function generateTextures(scene: Phaser.Scene): void {
  const rng = new Rng(777);
  drawEffects(scene, rng);
  drawTrees(scene, rng);
  drawNature(scene, rng);
  drawVillageProps(scene);
  drawCombat(scene, rng);
}

// ---------------------------------------------------------------------------------------------
// Small helpers

/** A small isometric box standing on (cx, cy). hw = half width of its diamond in px. */
function isoBox(ctx: Ctx, cx: number, cy: number, hw: number, h: number, top: string, left: string, right: string): void {
  const hh = hw / 2;
  fillPoly(ctx, [[cx - hw, cy - h], [cx, cy + hh - h], [cx, cy + hh], [cx - hw, cy]], left);
  fillPoly(ctx, [[cx + hw, cy - h], [cx, cy + hh - h], [cx, cy + hh], [cx + hw, cy]], right);
  fillPoly(ctx, [[cx, cy - hh - h], [cx + hw, cy - h], [cx, cy + hh - h], [cx - hw, cy - h]], top);
}

function groundShadow(ctx: Ctx, x: number, y: number, rx: number, ry: number, a = 0.35): void {
  ellipse(ctx, x, y, rx, ry, radial(ctx, x, y, rx, [[0, `rgba(8,10,20,${a})`], [1, 'rgba(8,10,20,0)']]));
}

function snowflakeGlyph(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------------------------
// Effects and brushes

function drawEffects(scene: Phaser.Scene, rng: Rng): void {
  canvasTexture(scene, 'light', 256, 256, (ctx) => {
    ctx.fillStyle = radial(ctx, 128, 128, 128, [
      [0, 'rgba(255,255,255,1)'],
      [0.22, 'rgba(255,255,255,0.7)'],
      [0.55, 'rgba(255,255,255,0.24)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    ctx.fillRect(0, 0, 256, 256);
  });

  // Soft-edged tile diamond used to paint the ground, so neighbouring tiles blend.
  canvasTexture(scene, 'brush_diamond', 112, 56, (ctx) => {
    ctx.filter = 'blur(5px)';
    fillPoly(ctx, [[56, 9], [93, 28], [56, 47], [19, 28]], '#fff');
  });

  canvasTexture(scene, 'brush_blob', 64, 64, (ctx) => {
    ctx.fillStyle = radial(ctx, 32, 32, 32, [[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]);
    ctx.fillRect(0, 0, 64, 64);
  });

  canvasTexture(scene, 'dot', 4, 4, (ctx) => ellipse(ctx, 2, 2, 1.6, 1.6, '#fff'));

  canvasTexture(scene, 'shadow', 48, 20, (ctx) => {
    ctx.save();
    ctx.scale(1, 20 / 48);
    ctx.fillStyle = radial(ctx, 24, 24, 24, [[0, 'rgba(6,8,18,0.55)'], [0.6, 'rgba(6,8,18,0.3)'], [1, 'rgba(6,8,18,0)']]);
    ctx.fillRect(0, 0, 48, 48);
    ctx.restore();
  });

  canvasTexture(scene, 'puff', 32, 32, (ctx) => {
    ctx.fillStyle = radial(ctx, 16, 16, 16, [[0, 'rgba(255,255,255,0.95)'], [1, 'rgba(255,255,255,0)']]);
    ctx.fillRect(0, 0, 32, 32);
  });

  canvasTexture(scene, 'snowflake', 16, 16, (ctx) => {
    ctx.fillStyle = radial(ctx, 8, 8, 8, [[0, 'rgba(255,255,255,1)'], [0.45, 'rgba(255,255,255,0.75)'], [1, 'rgba(255,255,255,0)']]);
    ctx.fillRect(0, 0, 16, 16);
  });

  // Fine speckle that makes painted snow read as powder instead of a smooth surface.
  for (let v = 0; v < GRAIN_VARIANTS; v++) {
    canvasTexture(scene, `grain_${v}`, 96, 48, (ctx) => {
      for (let i = 0; i < 620; i++) {
        const light = rng.chance(0.5);
        ctx.fillStyle = light ? `rgba(255,255,255,${rng.range(0.15, 0.6).toFixed(2)})` : `rgba(104,122,160,${rng.range(0.08, 0.3).toFixed(2)})`;
        ctx.fillRect(rng.int(0, 95), rng.int(0, 47), 1, 1);
      }
    });
  }

  canvasTexture(scene, 'footprint', 14, 8, (ctx) => {
    ctx.filter = 'blur(0.8px)';
    ellipse(ctx, 7, 4, 5, 2.4, '#fff');
  });

  canvasTexture(scene, 'ring', 84, 46, (ctx) => {
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 6;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(42, 23, 36, 18, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  canvasTexture(scene, 'furrows', 66, 34, (ctx) => {
    tracePath(ctx, [[33, 1], [65, 17], [33, 33], [1, 17]]);
    ctx.clip();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    for (let k = -4; k <= 4; k++) {
      const ox = 33 + k * 7;
      const oy = 17 - k * 3.5;
      ctx.beginPath();
      ctx.moveTo(ox - 30, oy - 15);
      ctx.lineTo(ox + 30, oy + 15);
      ctx.stroke();
    }
  });

  canvasTexture(scene, 'ice_sheen', 48, 12, (ctx) => {
    ctx.save();
    ctx.scale(1, 0.25);
    ctx.fillStyle = radial(ctx, 24, 24, 24, [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]);
    ctx.fillRect(0, 0, 48, 48);
    ctx.restore();
  });

  canvasTexture(scene, 'fog', 512, 256, (ctx) => {
    for (let i = 0; i < 46; i++) {
      const x = rng.range(110, 402);
      const y = rng.range(80, 176);
      const r = rng.range(40, 100);
      ctx.fillStyle = radial(ctx, x, y, r, [[0, `rgba(255,255,255,${rng.range(0.1, 0.2).toFixed(3)})`], [1, 'rgba(255,255,255,0)']]);
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Fade everything toward an elliptical edge.
    ctx.globalCompositeOperation = 'destination-in';
    ctx.save();
    ctx.scale(1, 0.5);
    ctx.fillStyle = radial(ctx, 256, 256, 256, [[0, 'rgba(0,0,0,1)'], [0.55, 'rgba(0,0,0,0.8)'], [1, 'rgba(0,0,0,0)']]);
    ctx.fillRect(0, 0, 512, 512);
    ctx.restore();
  });

  canvasTexture(scene, 'vignette', 512, 512, (ctx) => {
    ctx.fillStyle = radial(ctx, 256, 256, 362, [
      [0, 'rgba(2,4,12,0)'],
      [0.5, 'rgba(2,4,12,0)'],
      [0.8, 'rgba(2,4,12,0.45)'],
      [1, 'rgba(2,4,12,0.85)'],
    ]);
    ctx.fillRect(0, 0, 512, 512);
  });
}

// ---------------------------------------------------------------------------------------------
// Trees

interface PineStyle {
  h: number;
  w: number;
  tiers: number;
  dark: string;
  light: string;
}

const PINES: PineStyle[] = [
  { h: 122, w: 72, tiers: 4, dark: '#0f2219', light: '#2f5643' },
  { h: 136, w: 58, tiers: 5, dark: '#0e1f18', light: '#2a4d3c' },
  { h: 100, w: 66, tiers: 3, dark: '#11251c', light: '#335b47' },
  { h: 128, w: 78, tiers: 4, dark: '#12212a', light: '#355563' },
];

function drawTrees(scene: Phaser.Scene, rng: Rng): void {
  PINES.forEach((style, i) => canvasTexture(scene, `tree_${i}`, 96, 150, (ctx) => drawPine(ctx, rng, style)));
  canvasTexture(scene, `tree_${PINES.length}`, 96, 150, (ctx) => drawDeadTree(ctx, rng));
}

function drawPine(ctx: Ctx, rng: Rng, s: PineStyle): void {
  const cx = 48;
  const base = 142;
  groundShadow(ctx, cx, base, s.w * 0.42, 8, 0.4);
  ctx.fillStyle = linear(ctx, cx - 5, 0, cx + 5, 0, [[0, '#23170f'], [1, '#5a4030']]);
  ctx.fillRect(cx - 4, base - 22, 8, 22);

  const usable = s.h - 14;
  const tierH = usable * 0.48;
  const spacing = (usable - tierH) / (s.tiers - 1);
  for (let i = 0; i < s.tiers; i++) {
    const bottom = base - 12 - i * spacing;
    const apex = bottom - tierH * (1 - i * 0.05);
    const half = (s.w / 2) * (1 - i / (s.tiers + 0.7));
    const y = (t: number) => apex + (bottom - apex) * t;
    const n = 3;
    const right: Pt[] = [];
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      right.push([cx + half * t, y(t)]);
      if (k < n) right.push([cx + half * t * 0.74, y(t) + 2.5]);
    }
    const bottomEdge: Pt[] = [];
    const tips = 6;
    for (let k = 1; k < tips; k++) {
      const x = cx + half - (2 * half * k) / tips;
      bottomEdge.push([x, bottom + (k % 2 ? -3 - rng.range(0, 2) : 2 + rng.range(0, 2))]);
    }
    const left: Pt[] = [];
    for (let k = n; k >= 1; k--) {
      const t = k / n;
      if (k < n) left.push([cx - half * t * 0.74, y(t) + 2.5]);
      left.push([cx - half * t, y(t)]);
    }
    const tier: Pt[] = [[cx, apex], ...right, ...bottomEdge, ...left];

    fillPoly(ctx, tier, linear(ctx, cx - half, 0, cx + half, 0, [[0, s.dark], [0.6, s.light], [1, s.dark]]));
    // Needle texture: short dark strokes.
    ctx.save();
    tracePath(ctx, tier);
    ctx.clip();
    ctx.strokeStyle = 'rgba(5,12,10,0.35)';
    ctx.lineWidth = 1;
    for (let k = 0; k < 18; k++) {
      const px = cx + rng.range(-half, half);
      const py = rng.range(apex + 6, bottom);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (px < cx ? -4 : 4), py + 3);
      ctx.stroke();
    }
    // Snow on the upper part of the tier, with a wavy lower edge.
    const t0 = 0.5;
    const snow: Pt[] = [[cx, apex - 1], [cx + half * t0 + 2, y(t0)]];
    const waves = 5;
    for (let k = 1; k < waves; k++) {
      const x = cx + half * t0 - (2 * half * t0 * k) / waves;
      snow.push([x, y(t0) + (k % 2 ? 4 : -1) + rng.range(-1, 1)]);
    }
    snow.push([cx - half * t0 - 2, y(t0)]);
    fillPoly(ctx, snow, linear(ctx, cx - half * t0, 0, cx + half * t0, 0, [[0, '#9fb0c9'], [0.55, '#eef4fb'], [1, '#c9d6e8']]));
    ctx.restore();
    // Snow clumps resting on the branch tips.
    for (const [px, py] of [...right, ...left]) {
      if (Math.abs(px - cx) < half * 0.3) continue;
      ellipse(ctx, px - Math.sign(px - cx) * 2, py - 1.5, 3.5, 1.8, px > cx ? '#e8eff8' : '#b5c3d8');
    }
    strokePoly(ctx, tier, 'rgba(4,10,8,0.35)', 1);
  }
}

function drawDeadTree(ctx: Ctx, rng: Rng): void {
  const cx = 48;
  const base = 142;
  groundShadow(ctx, cx, base, 18, 6, 0.4);
  const branch = (x: number, y: number, angle: number, len: number, width: number, depth: number) => {
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;
    ctx.strokeStyle = '#2b2420';
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    // Snow along the top of near-horizontal branches.
    if (Math.abs(Math.sin(angle)) < 0.8 && depth < 4) {
      ctx.strokeStyle = 'rgba(232,240,250,0.85)';
      ctx.lineWidth = Math.max(1, width * 0.45);
      ctx.beginPath();
      ctx.moveTo(x, y - width * 0.45);
      ctx.lineTo(x2, y2 - width * 0.45);
      ctx.stroke();
    }
    if (depth <= 0) return;
    const spread = rng.range(0.35, 0.6);
    branch(x2, y2, angle - spread, len * rng.range(0.62, 0.78), width * 0.66, depth - 1);
    branch(x2, y2, angle + spread, len * rng.range(0.62, 0.78), width * 0.66, depth - 1);
  };
  branch(cx, base, -Math.PI / 2 + rng.range(-0.08, 0.08), 46, 7, 5);
}

// ---------------------------------------------------------------------------------------------
// Rocks, graves, shrubs

function drawNature(scene: Phaser.Scene, rng: Rng): void {
  canvasTexture(scene, 'rock', 48, 36, (ctx) => {
    groundShadow(ctx, 24, 29, 20, 5);
    const body: Pt[] = [[6, 28], [8, 18], [16, 10], [28, 8], [38, 13], [42, 22], [40, 29]];
    fillPoly(ctx, body, linear(ctx, 6, 0, 42, 0, [[0, '#3f4552'], [0.6, '#7a8292'], [1, '#5a6170']]));
    fillPoly(ctx, [[9, 18], [16, 10], [28, 8], [38, 13], [36, 16], [27, 14], [18, 18]], linear(ctx, 9, 0, 38, 0, [[0, '#b8c5d8'], [1, '#f0f5fb']]));
    strokePoly(ctx, [[22, 20], [26, 25], [24, 28]], 'rgba(20,24,32,0.5)', 1, false);
  });

  canvasTexture(scene, 'tomb', 28, 42, (ctx) => {
    groundShadow(ctx, 14, 38, 12, 4);
    ctx.beginPath();
    ctx.moveTo(5, 38);
    ctx.lineTo(5, 15);
    ctx.arc(14, 15, 9, Math.PI, 0);
    ctx.lineTo(23, 38);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, 5, 0, 23, 0, [[0, '#3b404c'], [0.7, '#727a89'], [1, '#575e6c']]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,18,26,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(14, 14);
    ctx.lineTo(14, 28);
    ctx.moveTo(10, 18);
    ctx.lineTo(18, 18);
    ctx.stroke();
    ellipse(ctx, 14, 7, 7.5, 2.8, '#e8eff8');
    ellipse(ctx, 14, 37, 10, 2.5, '#dfe7f3');
    // Frost creeping up the stone.
    ctx.fillStyle = 'rgba(200,220,240,0.25)';
    ctx.fillRect(5, 32, 18, 5);
    void rng;
  });

  canvasTexture(scene, 'shrub', 40, 30, (ctx) => {
    groundShadow(ctx, 20, 26, 15, 4);
    const blobs: [number, number, number][] = [[12, 20, 7], [20, 16, 8], [28, 20, 7], [20, 22, 7]];
    for (const [x, y, r] of blobs) ellipse(ctx, x, y, r, r * 0.85, radial(ctx, x - 2, y - 2, r, [[0, '#3c4f40'], [1, '#1b2820']]));
    for (const [x, y, r] of blobs) ellipse(ctx, x + 1, y - r * 0.55, r * 0.7, r * 0.32, '#e6edf6');
  });

  canvasTexture(scene, 'grass', 24, 18, (ctx) => {
    ctx.lineCap = 'round';
    const blades = [[-7, -9], [-4, -13], [-1, -10], [2, -14], [5, -11], [8, -8], [0, -7]];
    blades.forEach(([dx, dy], i) => {
      ctx.strokeStyle = i % 2 ? '#7d6e55' : '#5e523f';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(12 + dx * 0.3, 16);
      ctx.quadraticCurveTo(12 + dx * 0.6, 16 + dy * 0.6, 12 + dx, 16 + dy);
      ctx.stroke();
    });
    ellipse(ctx, 12, 16, 7, 2, 'rgba(230,237,246,0.9)');
  });
}

// ---------------------------------------------------------------------------------------------
// Village props

function drawVillageProps(scene: Phaser.Scene): void {
  canvasTexture(scene, 'crate', 40, 44, (ctx) => {
    groundShadow(ctx, 20, 38, 18, 6);
    isoBox(ctx, 20, 36, 15, 20, '#8a6a4a', '#5a4230', '#7a5a3c');
    ctx.strokeStyle = 'rgba(30,18,10,0.6)';
    ctx.lineWidth = 1;
    for (const t of [0.33, 0.66]) {
      ctx.beginPath();
      ctx.moveTo(5, 36 - 20 * t);
      ctx.lineTo(20, 43.5 - 20 * t);
      ctx.lineTo(35, 36 - 20 * t);
      ctx.stroke();
    }
    fillPoly(ctx, [[20, 9], [33, 15.5], [20, 21], [7, 15.5]], '#e8eff8');
  });

  canvasTexture(scene, 'barrel', 32, 40, (ctx) => {
    groundShadow(ctx, 16, 37, 13, 4);
    ctx.beginPath();
    ctx.moveTo(6, 14);
    ctx.quadraticCurveTo(2.5, 25, 6, 36);
    ctx.lineTo(26, 36);
    ctx.quadraticCurveTo(29.5, 25, 26, 14);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, 4, 0, 28, 0, [[0, '#3a281b'], [0.6, '#7d5a3a'], [1, '#4a3222']]);
    ctx.fill();
    ctx.strokeStyle = '#25272d';
    ctx.lineWidth = 1.6;
    for (const y of [18, 32]) {
      ctx.beginPath();
      ctx.ellipse(16, y, 11.5, 3, 0, 0, Math.PI);
      ctx.stroke();
    }
    ellipse(ctx, 16, 14, 10, 3.6, '#2a1c14');
    ellipse(ctx, 16, 13.3, 9, 3.1, '#e8eff8');
  });

  canvasTexture(scene, 'lamp', 32, 120, (ctx) => {
    groundShadow(ctx, 16, 116, 10, 3.5);
    ctx.fillStyle = linear(ctx, 13, 0, 19, 0, [[0, '#101217'], [1, '#3a3f4a']]);
    ctx.fillRect(14, 38, 4, 78);
    ctx.fillRect(11, 110, 10, 6);
    ctx.fillRect(12, 60, 8, 3);
    // Lantern
    fillPoly(ctx, [[9, 20], [23, 20], [21, 38], [11, 38]], '#15171d');
    fillPoly(ctx, [[11, 22], [21, 22], [19.5, 36], [12.5, 36]], linear(ctx, 0, 22, 0, 36, [[0, '#fff4cc'], [1, '#ffab45']]));
    ctx.fillStyle = '#15171d';
    ctx.fillRect(15.3, 22, 1.4, 14);
    fillPoly(ctx, [[6, 21], [26, 21], [16, 11]], '#15171d');
    fillPoly(ctx, [[9, 19], [23, 19], [16, 12.5]], '#e6edf6');
    ctx.fillStyle = '#15171d';
    ctx.fillRect(15, 6, 2, 6);
  });

  for (const lit of [false, true]) {
    canvasTexture(scene, lit ? 'shrine_lit' : 'shrine_unlit', 44, 104, (ctx) => {
      groundShadow(ctx, 22, 98, 18, 5);
      isoBox(ctx, 22, 96, 15, 14, '#dfe7f2', '#4a4f5c', '#6d7484');
      ctx.fillStyle = linear(ctx, 19, 0, 25, 0, [[0, '#2c2018'], [1, '#5a4030']]);
      ctx.fillRect(20, 34, 4, 52);
      // Lantern housing
      fillPoly(ctx, [[11, 16], [33, 16], [31, 40], [13, 40]], '#191b21');
      const glass = lit
        ? radial(ctx, 22, 28, 12, [[0, '#fffbe6'], [0.5, '#ffd27a'], [1, '#e8902e']])
        : linear(ctx, 0, 18, 0, 38, [[0, '#1d2433'], [1, '#0b0e15']]);
      fillPoly(ctx, [[14, 19], [30, 19], [28.5, 37], [15.5, 37]], glass);
      if (!lit) strokePoly(ctx, [[17, 22], [20, 33]], 'rgba(160,190,230,0.35)', 1, false);
      ctx.fillStyle = '#191b21';
      ctx.fillRect(21.3, 19, 1.4, 18);
      fillPoly(ctx, [[7, 17], [37, 17], [22, 3]], '#191b21');
      fillPoly(ctx, [[10, 15], [34, 15], [22, 4.5]], '#e8eff8');
      // Carved star on the pedestal
      snowflakeGlyph(ctx, 17, 92, 3, lit ? '#ffe2a0' : 'rgba(150,190,230,0.6)');
    });
  }

  canvasTexture(scene, 'campfire', 64, 40, (ctx) => {
    ellipse(ctx, 32, 22, 22, 10, radial(ctx, 32, 22, 22, [[0, '#2a160c'], [0.6, '#17110e'], [1, 'rgba(20,16,14,0.6)']]));
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2;
      const x = 32 + Math.cos(a) * 21;
      const y = 22 + Math.sin(a) * 9;
      ellipse(ctx, x, y, 4.2, 3.2, linear(ctx, x - 4, 0, x + 4, 0, [[0, '#454a56'], [1, '#7d8494']]));
      ellipse(ctx, x, y - 2, 3, 1.3, '#e6edf6');
    }
    ctx.lineCap = 'round';
    for (const [x1, y1, x2, y2] of [[20, 25, 42, 16], [20, 16, 44, 25], [32, 28, 32, 13]]) {
      ctx.strokeStyle = '#3b2518';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,120,40,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo((x1 + x2) / 2 - 3, (y1 + y2) / 2);
      ctx.lineTo((x1 + x2) / 2 + 3, (y1 + y2) / 2);
      ctx.stroke();
    }
    ellipse(ctx, 32, 21, 9, 4, radial(ctx, 32, 21, 9, [[0, 'rgba(255,200,90,0.9)'], [1, 'rgba(255,90,20,0)']]));
  });

  canvasTexture(scene, 'flame', 32, 48, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(16, 2);
    ctx.bezierCurveTo(27, 18, 28, 33, 16, 46);
    ctx.bezierCurveTo(4, 33, 5, 18, 16, 2);
    ctx.fillStyle = radial(ctx, 16, 34, 22, [
      [0, '#fff8d6'],
      [0.28, '#ffd65e'],
      [0.62, '#ff8a1e'],
      [1, 'rgba(210,50,10,0)'],
    ]);
    ctx.fill();
  });

  canvasTexture(scene, 'well', 80, 84, (ctx) => {
    groundShadow(ctx, 40, 66, 32, 10);
    // Stone cylinder
    ctx.fillStyle = linear(ctx, 14, 0, 66, 0, [[0, '#3d424e'], [0.65, '#7a8292'], [1, '#555c6b']]);
    ctx.beginPath();
    ctx.ellipse(40, 64, 26, 12, 0, 0, Math.PI);
    ctx.lineTo(14, 48);
    ctx.ellipse(40, 48, 26, 12, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,22,30,0.5)';
    ctx.lineWidth = 1;
    for (const y of [54, 60]) {
      ctx.beginPath();
      ctx.ellipse(40, y, 26, 12, 0, 0.15, Math.PI - 0.15);
      ctx.stroke();
    }
    ellipse(ctx, 40, 48, 26, 12, '#8890a0');
    ellipse(ctx, 40, 48, 19, 8.5, radial(ctx, 40, 50, 19, [[0, '#000'], [1, '#161a22']]));
    ctx.strokeStyle = '#eef3fa';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(40, 47, 24, 11, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    // Posts, beam, roof
    ctx.fillStyle = '#3e2b1e';
    ctx.fillRect(14, 16, 4, 36);
    ctx.fillRect(62, 16, 4, 36);
    ctx.fillRect(16, 28, 48, 3);
    strokePoly(ctx, [[40, 31], [40, 40]], '#8d7a60', 1, false);
    fillPoly(ctx, [[36, 40], [44, 40], [43, 46], [37, 46]], '#5a4030');
    fillPoly(ctx, [[6, 22], [40, 6], [74, 22], [68, 25], [40, 12], [12, 25]], '#3a281c');
    fillPoly(ctx, [[8, 20], [40, 4], [72, 20], [40, 9]], '#eaf0f8');
  });

  canvasTexture(scene, 'stall', 84, 92, (ctx) => {
    groundShadow(ctx, 42, 76, 34, 11);
    // Posts
    ctx.fillStyle = '#3a281c';
    for (const [x, y] of [[13, 74], [71, 74], [42, 88]]) ctx.fillRect(x - 1.5, 30, 3, y - 30);
    isoBox(ctx, 42, 78, 28, 18, '#7a5a3c', '#4a3424', '#654a32');
    // Wrapped presents for sale
    const presents: [number, number, string, string][] = [[30, 58, '#9b2230', '#e8c35a'], [44, 54, '#2b6a3a', '#e8e0d0'], [54, 60, '#c9a13a', '#9b2230'], [40, 63, '#3a4f9b', '#e8c35a']];
    for (const [x, y, c, ribbon] of presents) {
      isoBox(ctx, x, y, 6, 7, c, '#1a1a22', c);
      strokePoly(ctx, [[x, y - 10], [x, y - 1]], ribbon, 1.2, false);
    }
    // Striped awning
    const aw: Pt[] = [[42, 8], [80, 27], [42, 46], [4, 27]];
    ctx.save();
    tracePath(ctx, aw);
    ctx.clip();
    ctx.fillStyle = '#efe6dc';
    ctx.fillRect(0, 0, 84, 50);
    ctx.fillStyle = '#a3222e';
    for (let k = -6; k <= 6; k += 2) {
      const ox = 42 + k * 6;
      const oy = 27 - k * 3;
      fillPoly(ctx, [[ox - 40, oy - 20], [ox + 40, oy + 20], [ox + 46, oy + 17], [ox - 34, oy - 23]], '#a3222e');
    }
    ctx.fillStyle = 'rgba(240,246,255,0.55)';
    ctx.fillRect(0, 0, 84, 26);
    ctx.restore();
    // Scalloped fringe on the front edges
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      ellipse(ctx, 4 + 38 * t, 27 + 19 * t + 1.5, 3.2, 2.2, '#a3222e');
      ellipse(ctx, 42 + 38 * t, 46 - 19 * t + 1.5, 3.2, 2.2, '#a3222e');
    }
  });

  canvasTexture(scene, 'bridge', 66, 34, (ctx) => {
    tracePath(ctx, [[33, 0], [66, 17], [33, 34], [0, 17]]);
    ctx.clip();
    ctx.fillStyle = '#4e3a2b';
    ctx.fillRect(0, 0, 66, 34);
    // Planks run across the river (along world y), so lines go in screen direction (-2, 1).
    for (let k = -7; k <= 7; k++) {
      const ox = 33 + k * 5;
      const oy = 17 + k * 2.5;
      ctx.strokeStyle = k % 2 ? 'rgba(120,90,62,0.9)' : 'rgba(95,70,50,0.9)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(ox + 30, oy - 15);
      ctx.lineTo(ox - 30, oy + 15);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(20,12,8,0.8)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(ox + 32.5, oy - 13.75);
      ctx.lineTo(ox - 27.5, oy + 16.25);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(235,242,250,0.35)';
    for (let i = 0; i < 26; i++) ctx.fillRect((i * 37) % 66, (i * 23) % 34, 3, 1.5);
  });

  canvasTexture(scene, 'crypt', 80, 48, (ctx) => {
    const rim: Pt[] = [[40, 2], [78, 22], [40, 42], [2, 22]];
    fillPoly(ctx, rim, linear(ctx, 0, 0, 80, 0, [[0, '#3c404b'], [1, '#6c7383']]));
    // Steps going down into the dark, each one lower and darker.
    for (let i = 0; i < 5; i++) {
      const s = 0.78 - i * 0.12;
      const dy = 2 + i * 2.2;
      const shadeV = Math.round(70 - i * 14);
      fillPoly(ctx, [[40, 22 - 20 * s + dy], [40 + 38 * s, 22 + dy], [40, 22 + 20 * s + dy], [40 - 38 * s, 22 + dy]], `rgb(${shadeV},${shadeV - 4},${shadeV + 4})`);
    }
    ellipse(ctx, 40, 30, 16, 6, radial(ctx, 40, 30, 16, [[0, 'rgba(255,80,30,0.75)'], [1, 'rgba(120,20,10,0)']]));
    strokePoly(ctx, [[2, 22], [40, 2], [78, 22]], '#e6edf6', 2.5, false);
  });
}

// ---------------------------------------------------------------------------------------------
// Spells and combat

function drawCombat(scene: Phaser.Scene, rng: Rng): void {
  // Ice Shard, pointing right
  canvasTexture(scene, 'shard', 44, 16, (ctx) => {
    fillPoly(ctx, [[43, 8], [28, 2.5], [8, 5], [0, 8], [8, 11], [28, 13.5]], '#1767c0');
    fillPoly(ctx, [[42, 8], [28, 3.5], [9, 6], [3, 8], [9, 10], [28, 12.5]], linear(ctx, 0, 3, 0, 13, [[0, '#e9fcff'], [0.5, '#7fd6ff'], [1, '#2c8fe6']]));
    fillPoly(ctx, [[40, 8], [28, 5], [10, 7.4], [28, 8.4]], '#ffffff');
  });

  // A caroler's note: arcs of sound, travelling right
  canvasTexture(scene, 'note', 48, 48, (ctx) => {
    ctx.lineCap = 'round';
    for (const [r, w, a] of [[9, 4.5, 1], [15, 3.5, 0.75], [21, 2.5, 0.45]]) {
      ctx.strokeStyle = `rgba(170,245,255,${a})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.arc(16, 24, r, -0.95, 0.95);
      ctx.stroke();
    }
    ellipse(ctx, 15, 24, 4, 4, '#f2feff');
  });

  canvasTexture(scene, 'coal_shot', 32, 32, (ctx) => {
    ellipse(ctx, 16, 16, 15, 15, radial(ctx, 16, 16, 15, [[0, 'rgba(255,190,80,0.95)'], [0.6, 'rgba(255,100,25,0.6)'], [1, 'rgba(255,70,10,0)']]));
    fillPoly(ctx, [[8, 13], [13, 7], [21, 8], [25, 15], [22, 23], [13, 25], [7, 19]], '#2b2024');
    for (const l of [[[11, 11], [16, 16], [13, 22]], [[16, 16], [22, 14]]] as Pt[][]) strokePoly(ctx, l, '#ffd27a', 1.8, false);
  });

  canvasTexture(scene, 'chip', 10, 10, (ctx) => {
    fillPoly(ctx, [[5, 0], [9, 5], [5, 10], [1.5, 4.5]], '#8fdcff');
    fillPoly(ctx, [[5, 1], [7, 5], [5, 8], [3.5, 4.5]], '#f2fdff');
  });

  canvasTexture(scene, 'snow_chunk', 12, 12, (ctx) => ellipse(ctx, 6, 6, 5, 4.4, radial(ctx, 7.5, 4, 7, [[0, '#ffffff'], [1, '#9fb2cf']])));

  // Frost Nova: a wavefront, and the frost it leaves on the ground
  canvasTexture(scene, 'nova_wave', 320, 160, (ctx) => {
    ctx.scale(1, 0.5);
    ctx.fillStyle = radial(ctx, 160, 160, 158, [
      [0, 'rgba(120,205,255,0)'],
      [0.6, 'rgba(120,205,255,0.1)'],
      [0.86, 'rgba(150,222,255,0.55)'],
      [0.95, 'rgba(240,252,255,1)'],
      [1, 'rgba(160,225,255,0)'],
    ]);
    ctx.fillRect(0, 0, 320, 320);
  });

  canvasTexture(scene, 'frost_decal', 320, 160, (ctx) => {
    ctx.scale(1, 0.5);
    ctx.fillStyle = radial(ctx, 160, 160, 156, [[0, 'rgba(190,232,255,0.5)'], [0.75, 'rgba(150,212,255,0.4)'], [1, 'rgba(150,212,255,0)']]);
    ctx.fillRect(0, 0, 320, 320);
    ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rng.range(-0.08, 0.08);
      const len = rng.range(80, 146);
      const at = (d: number, off = 0): Pt => [160 + Math.cos(a) * d - Math.sin(a) * off, 160 + Math.sin(a) * d + Math.cos(a) * off];
      ctx.strokeStyle = `rgba(240,251,255,${rng.range(0.35, 0.75).toFixed(2)})`;
      ctx.lineWidth = rng.range(1, 2.4);
      strokeLine(ctx, at(rng.range(12, 40)), at(len));
      ctx.lineWidth = 1;
      for (let d = 46; d < len - 6; d += rng.range(13, 22)) {
        strokeLine(ctx, at(d), at(d + 10, 8));
        strokeLine(ctx, at(d), at(d + 10, -8));
      }
    }
  });

  canvasTexture(scene, 'ice_spike', 22, 44, (ctx) => {
    fillPoly(ctx, [[11, 1], [18, 30], [15, 42], [6, 42], [3, 31]], '#2f86d6');
    fillPoly(ctx, [[11, 1], [18, 30], [15, 42], [11, 42]], linear(ctx, 0, 0, 0, 42, [[0, '#ffffff'], [1, '#8bd2fb']]));
    fillPoly(ctx, [[11, 1], [11, 42], [6, 42], [3, 31]], linear(ctx, 0, 0, 0, 42, [[0, '#d8f5ff'], [1, '#4aa3e6']]));
  });

  // The block of ice around a frozen enemy
  canvasTexture(scene, 'ice_block', 80, 76, (ctx) => {
    const outer: Pt[] = [[12, 66], [6, 40], [16, 16], [34, 4], [52, 8], [68, 24], [74, 46], [66, 66], [40, 74]];
    fillPoly(ctx, outer, linear(ctx, 0, 0, 80, 76, [[0, 'rgba(225,248,255,0.62)'], [0.5, 'rgba(130,205,250,0.4)'], [1, 'rgba(60,140,220,0.6)']]));
    strokePoly(ctx, outer, 'rgba(235,251,255,0.9)', 1.6);
    for (const l of [[[34, 4], [30, 34], [40, 74]], [[30, 34], [6, 40]], [[30, 34], [56, 38], [74, 46]], [[56, 38], [52, 8]]] as Pt[][]) {
      strokePoly(ctx, l, 'rgba(240,252,255,0.6)', 1, false);
    }
    fillPoly(ctx, [[18, 20], [32, 8], [28, 30], [14, 36]], 'rgba(255,255,255,0.4)');
  });

  // What's left of a snowman
  canvasTexture(scene, 'snow_pile', 76, 36, (ctx) => {
    groundShadow(ctx, 38, 28, 36, 7, 0.4);
    for (const [x, y, r] of [[18, 24, 11], [56, 25, 12], [38, 20, 16], [29, 26, 9], [47, 27, 9]] as const) {
      ellipse(ctx, x, y, r, r * 0.62, radial(ctx, x + r * 0.3, y - r * 0.4, r * 1.2, [[0, '#ffffff'], [0.6, '#cfdced'], [1, '#8fa3c4']]));
    }
    strokePoly(ctx, [[24, 12], [31, 22], [28, 26]], '#4a3323', 2, false);
    strokePoly(ctx, [[58, 13], [51, 23]], '#4a3323', 2, false);
    for (const [x, y] of [[36, 20], [42, 25], [49, 19]]) ellipse(ctx, x, y, 1.8, 1.5, '#17171e');
    strokePoly(ctx, [[37, 30], [45, 32]], '#c8662a', 3, false);
    strokePoly(ctx, [[14, 23], [22, 28], [31, 29]], '#9b2230', 3.4, false);
  });
}

function strokeLine(ctx: Ctx, a: Pt, b: Pt): void {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}
