import Phaser from 'phaser';
import type { Item, Rarity } from '../sim/items';
import { propStamp } from './spriteArt';
import { canvasTexture, ellipse, fillPoly, linear, radial, shade, strokePoly, tracePath, type Ctx, type Pt } from './canvas';

/** Icons are designed on a grid of 40 px per bag cell, and drawn larger so they stay sharp. */
const UNIT = 40;
const RES = 1.75;

// ---------------------------------------------------------------------------------------------
// Item icons

const line = (ctx: Ctx, pts: Pt[], color: string, width: number) => {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  strokePoly(ctx, pts, color, width, false);
};
/** Two strokes: a dark edge with the colour on top. */
const inked = (ctx: Ctx, pts: Pt[], color: string, width: number) => {
  line(ctx, pts, '#10131f', width + 2.5);
  line(ctx, pts, color, width);
};
const inkedPoly = (ctx: Ctx, pts: Pt[], fill: string | CanvasGradient) => {
  fillPoly(ctx, pts, fill);
  ctx.lineJoin = 'round';
  strokePoly(ctx, pts, '#10131f', 1.8);
};
/** Draw something, then its mirror image about x = 40 (for pairs). */
const pair = (ctx: Ctx, draw: () => void) => {
  ctx.save();
  draw();
  ctx.translate(80, 0);
  ctx.scale(-1, 1);
  draw();
  ctx.restore();
};

const ICONS: Record<string, (ctx: Ctx) => void> = {
  // Weapons, 40 x 120
  gnarledBranch(ctx) {
    const pts: Pt[] = [[17, 114], [20, 90], [16, 66], [22, 44], [19, 24], [24, 10]];
    inked(ctx, pts, '#6d4a30', 6);
    line(ctx, pts.map(([x, y]) => [x - 1.3, y] as Pt), '#9a7350', 1.6);
    inked(ctx, [[19, 50], [30, 38], [31, 28]], '#6d4a30', 3);
    inked(ctx, [[18, 74], [9, 64]], '#6d4a30', 2.6);
    inked(ctx, [[20, 26], [11, 14]], '#6d4a30', 2.6);
  },
  candyCaneStaff(ctx) {
    const cane = () => {
      ctx.beginPath();
      ctx.moveTo(14, 112);
      ctx.lineTo(14, 26);
      ctx.bezierCurveTo(14, 4, 34, 4, 34, 24);
      ctx.lineTo(34, 30);
    };
    ctx.lineCap = 'round';
    for (const [w, c, dash] of [[12, '#10131f', []], [9, '#f6efe6', []], [9, '#c32536', [7, 9]]] as const) {
      cane();
      ctx.lineCap = dash.length ? 'butt' : 'round';
      ctx.setLineDash([...dash]);
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    inkedPoly(ctx, [[14, 44], [3, 36], [3, 52]], '#2f7a45');
    inkedPoly(ctx, [[14, 44], [25, 36], [25, 52]], '#2f7a45');
    ellipse(ctx, 14, 44, 3.6, 3.6, '#e0b34c');
  },
  icicleRod(ctx) {
    const ice = linear(ctx, 8, 0, 32, 0, [[0, '#2f86d6'], [0.5, '#c9f2ff'], [1, '#4aa3e6']]);
    inkedPoly(ctx, [[16, 40], [24, 40], [22, 116], [20, 118]], ice);
    inkedPoly(ctx, [[12, 46], [4, 28], [16, 36]], ice);
    inkedPoly(ctx, [[28, 46], [36, 28], [24, 36]], ice);
    inkedPoly(ctx, [[20, 3], [30, 30], [20, 50], [10, 30]], ice);
    line(ctx, [[20, 8], [17, 30], [20, 46]], 'rgba(255,255,255,0.9)', 1.4);
    line(ctx, [[13, 62], [27, 62]], '#1c5fae', 3);
  },
  yuleScepter(ctx) {
    inked(ctx, [[20, 114], [20, 36]], '#c99a3c', 5);
    line(ctx, [[18.8, 112], [18.8, 38]], '#f6dd92', 1.4);
    for (const y of [52, 74, 100]) line(ctx, [[16, y], [24, y]], '#8a6220', 2.4);
    inkedPoly(ctx, [[20, 44], [6, 36], [10, 50]], '#2f7a45');
    inkedPoly(ctx, [[20, 44], [34, 36], [30, 50]], '#2f7a45');
    for (const x of [16, 20, 24]) ellipse(ctx, x, 46, 2.6, 2.6, '#c32536');
    const star: Pt[] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? 7 : 17;
      star.push([20 + Math.cos(a) * r, 20 + Math.sin(a) * r]);
    }
    inkedPoly(ctx, star, radial(ctx, 20, 18, 18, [[0, '#fffbe0'], [1, '#e8a92c']]));
  },

  // Helms, 80 x 80
  woolCap(ctx) {
    ellipse(ctx, 40, 12, 10, 9.5, '#10131f');
    ellipse(ctx, 40, 12, 8.6, 8, radial(ctx, 42, 9, 11, [[0, '#ffffff'], [1, '#b9c6da']]));
    inkedPoly(ctx, dome(40, 58, 28, 40), linear(ctx, 10, 0, 70, 0, [[0, '#7c1b2a'], [0.6, '#c43a48'], [1, '#8a2231']]));
    for (const x of [24, 34, 46, 56]) line(ctx, [[40 + (x - 40) * 0.4, 24], [x, 54]], 'rgba(60,8,18,0.5)', 1.6);
    line(ctx, [[20, 42], [30, 36], [40, 42], [50, 36], [60, 42]], '#f3ece2', 2.4);
    band(ctx, 8, 54, 64, 16, '#f0eae0', '#b9b1a4');
  },
  pointedHat(ctx) {
    inkedPoly(ctx, [[18, 60], [30, 28], [52, 6], [47, 26], [61, 60]], linear(ctx, 16, 0, 62, 0, [[0, '#131a40'], [0.6, '#3b4d9c'], [1, '#1f2a5e']]));
    ctx.beginPath();
    ctx.ellipse(40, 61, 34, 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = linear(ctx, 6, 0, 74, 0, [[0, '#111840'], [0.6, '#33448e'], [1, '#1a2454']]);
    ctx.fill();
    ctx.strokeStyle = '#10131f';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    line(ctx, [[21, 54], [40, 59], [59, 54]], '#8fd0ff', 6);
    ellipse(ctx, 40, 58, 4, 4, '#ffffff');
  },
  antleredHood(ctx) {
    pair(ctx, () => {
      inked(ctx, [[30, 30], [20, 18], [17, 4]], '#a98a62', 3.6);
      inked(ctx, [[21, 20], [10, 16], [6, 8]], '#a98a62', 3);
    });
    inkedPoly(ctx, [[40, 20], [62, 34], [67, 72], [54, 76], [40, 66], [26, 76], [13, 72], [18, 34]], linear(ctx, 12, 0, 68, 0, [[0, '#3a281c'], [0.6, '#7d5a3e'], [1, '#4b3324']]));
    fillPoly(ctx, [[40, 34], [53, 44], [54, 66], [40, 62], [26, 66], [27, 44]], '#120d0c');
    line(ctx, [[27, 46], [40, 34], [53, 46], [54, 64]], '#e8dfd0', 3);
    line(ctx, [[27, 46], [26, 64]], '#e8dfd0', 3);
  },

  // Chest, 80 x 120
  patchedRobe(ctx) {
    coat(ctx, '#3a4a86', '#8fa7dc');
    for (const [x, y, c] of [[26, 64, '#7a3d46'], [50, 84, '#5d7a52'], [44, 48, '#8a7444']] as const) {
      fillPoly(ctx, [[x, y], [x + 13, y + 1], [x + 12, y + 13], [x - 1, y + 12]], c);
      ctx.setLineDash([2.5, 2.5]);
      strokePoly(ctx, [[x, y], [x + 13, y + 1], [x + 12, y + 13], [x - 1, y + 12]], '#efe6d2', 1.2);
      ctx.setLineDash([]);
    }
  },
  quiltedCoat(ctx) {
    coat(ctx, '#7b2f3a', '#f0e6d8', () => {
      for (let i = -8; i < 16; i++) {
        line(ctx, [[i * 12, 0], [i * 12 + 120, 120]], 'rgba(40,8,14,0.45)', 1.3);
        line(ctx, [[i * 12, 120], [i * 12 + 120, 0]], 'rgba(40,8,14,0.45)', 1.3);
      }
    });
    for (const y of [46, 64, 82, 100]) ellipse(ctx, 40, y, 3, 3, '#e6bf62');
  },
  sleighCoat(ctx) {
    coat(ctx, '#5e4029', '#d8c6a4');
    line(ctx, [[22, 74], [58, 74]], '#1e150f', 7);
    line(ctx, [[22, 30], [57, 72]], '#2c1e14', 5);
    for (const [x, y] of [[29, 38], [38, 49], [48, 61]]) {
      ellipse(ctx, x, y, 4.4, 4.4, '#10131f');
      ellipse(ctx, x, y, 3.4, 3.4, radial(ctx, x + 1, y - 1, 4, [[0, '#fff0b4'], [1, '#c48a28']]));
    }
    strokePoly(ctx, [[36, 70], [45, 70], [45, 78], [36, 78]], '#e0b34c', 2);
  },

  // Gloves, 80 x 80
  knittedMittens(ctx) {
    pair(ctx, () => {
      inkedPoly(ctx, [[10, 56], [8, 30], [14, 14], [24, 11], [32, 18], [33, 34], [32, 56]], linear(ctx, 6, 0, 34, 0, [[0, '#2c5c46'], [0.6, '#4f9272'], [1, '#356b52']]));
      inkedPoly(ctx, [[32, 44], [38, 32], [37, 26], [32, 28], [29, 36]], '#427c61');
      for (const y of [24, 34, 44]) line(ctx, [[12, y], [17, y + 4], [22, y], [27, y + 4], [30, y]], '#f2ece0', 1.8);
      band(ctx, 7, 54, 28, 14, '#f0eae0', '#b9b1a4');
    });
  },
  leatherGloves(ctx) {
    pair(ctx, () => {
      const brown = linear(ctx, 6, 0, 34, 0, [[0, '#452d1e'], [0.6, '#8a6040'], [1, '#573a27']]);
      for (const [x, top] of [[11, 18], [17, 11], [23, 10], [29, 15]]) inked(ctx, [[x, 38], [x, top]], '#7b5538', 5);
      inked(ctx, [[30, 46], [37, 34]], '#7b5538', 5);
      inkedPoly(ctx, [[8, 34], [32, 34], [33, 56], [8, 56]], brown);
      line(ctx, [[14, 40], [14, 50]], '#2c1c12', 1.4);
      line(ctx, [[20, 39], [20, 50]], '#2c1c12', 1.4);
      line(ctx, [[26, 40], [26, 50]], '#2c1c12', 1.4);
      inkedPoly(ctx, [[6, 56], [34, 56], [37, 72], [3, 72]], brown);
      line(ctx, [[6, 62], [35, 62]], '#d8b25c', 2);
    });
  },

  // Boots, 80 x 80
  feltBoots(ctx) {
    boots(ctx, '#7a6a5c', '#a8323e', false);
  },
  furBoots(ctx) {
    boots(ctx, '#5b3d29', '#efe7da', true);
  },

  // Amulets, 40 x 40
  tinBell(ctx) {
    chain(ctx);
    inkedPoly(ctx, [[20, 14], [25, 17], [27, 27], [31, 32], [9, 32], [13, 27], [15, 17]], linear(ctx, 9, 0, 31, 0, [[0, '#69707f'], [0.55, '#e2e8f0'], [1, '#868e9e']]));
    ellipse(ctx, 20, 34, 3, 2.6, '#3a3f4c');
  },
  glassPendant(ctx) {
    chain(ctx);
    ellipse(ctx, 20, 25, 10.5, 10.5, '#10131f');
    ellipse(ctx, 20, 25, 9.2, 9.2, radial(ctx, 23, 21, 13, [[0, '#fff6cf'], [0.45, '#ffc25a'], [1, '#a8481e']]));
    ellipse(ctx, 23.5, 21, 2.8, 2, 'rgba(255,255,255,0.85)');
    line(ctx, [[16, 14], [24, 14]], '#d8b25c', 3);
  },

  // Rings, 40 x 40
  copperBand(ctx) {
    ringShape(ctx, '#e59a5e', '#8a4a22');
  },
  silverBand(ctx) {
    ringShape(ctx, '#eef3fa', '#7d8798');
    inkedPoly(ctx, [[20, 3], [27, 9], [20, 17], [13, 9]], linear(ctx, 13, 0, 27, 0, [[0, '#2f86d6'], [0.5, '#d8f6ff'], [1, '#4aa3e6']]));
  },
};

function dome(cx: number, base: number, r: number, h: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI - (i / 16) * Math.PI;
    pts.push([cx + Math.cos(a) * r, base - Math.sin(a) * h]);
  }
  return pts;
}

/** A ribbed cuff. */
function band(ctx: Ctx, x: number, y: number, w: number, h: number, light: string, dark: string): void {
  inkedPoly(ctx, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], light);
  for (let i = x + 4; i < x + w - 1; i += 5) line(ctx, [[i, y + 3], [i, y + h - 3]], dark, 1.5);
}

function coat(ctx: Ctx, color: string, trim: string, pattern?: () => void): void {
  const body: Pt[] = [[28, 14], [52, 14], [58, 24], [58, 60], [66, 112], [14, 112], [22, 60], [22, 24]];
  pair(ctx, () => {
    inkedPoly(ctx, [[28, 14], [14, 22], [5, 70], [16, 74], [25, 40]], linear(ctx, 4, 0, 28, 0, [[0, shade(color, 0.65)], [1, color]]));
    line(ctx, [[6, 68], [16, 72]], trim, 4);
  });
  inkedPoly(ctx, body, linear(ctx, 14, 0, 66, 0, [[0, shade(color, 0.7)], [0.62, shade(color, 1.3)], [1, shade(color, 0.8)]]));
  if (pattern) {
    ctx.save();
    tracePath(ctx, body);
    ctx.clip();
    pattern();
    ctx.restore();
  }
  line(ctx, [[40, 22], [40, 110]], shade(color, 0.45), 2);
  line(ctx, [[17, 109], [63, 109]], trim, 5);
  line(ctx, [[27, 15], [40, 25], [53, 15]], trim, 6);
}

function boots(ctx: Ctx, color: string, trim: string, fur: boolean): void {
  // Both point the same way, one a little behind the other.
  for (const [dx, dy] of [[0, -5], [30, 3]]) {
    ctx.save();
    ctx.translate(dx, dy);
    inkedPoly(ctx, [[8, 18], [26, 18], [27, 48], [42, 56], [45, 66], [43, 70], [8, 70]], linear(ctx, 8, 0, 44, 0, [[0, shade(color, 0.7)], [0.5, shade(color, 1.3)], [1, shade(color, 0.8)]]));
    line(ctx, [[9, 70], [43, 70]], '#1d1612', 4);
    if (fur) for (let i = 0; i < 6; i++) ellipse(ctx, 8 + i * 3.7, 18 + (i % 2) * 1.5, 4, 4.6, i % 2 ? trim : shade(trim, 0.86));
    else line(ctx, [[8, 22], [26, 22]], trim, 5);
    if (fur) for (const y of [34, 42, 50]) line(ctx, [[13, y], [22, y + 3]], '#d8c6a4', 1.6);
    ctx.restore();
  }
}

function chain(ctx: Ctx): void {
  ctx.strokeStyle = '#c9a452';
  ctx.lineWidth = 2;
  ctx.setLineDash([2.6, 2]);
  ctx.beginPath();
  ctx.moveTo(5, 2);
  ctx.quadraticCurveTo(9, 13, 20, 14);
  ctx.quadraticCurveTo(31, 13, 35, 2);
  ctx.stroke();
  ctx.setLineDash([]);
}

function ringShape(ctx: Ctx, light: string, dark: string): void {
  for (const [w, c] of [[8, '#10131f'], [5.4, dark], [3, light]] as const) {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.ellipse(20, 23, 11.5, 11, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  line(ctx, [[27, 16], [30, 20]], '#ffffff', 1.8);
}

/** Texture key for an item's icon in the bag, making it the first time. */
export function itemIcon(scene: Phaser.Scene, item: Pick<Item, 'base' | 'rarity' | 'w' | 'h'>): string {
  const special = item.rarity === 'legendary';
  const photo = propStamp(`item_${item.base}`);
  const key = `${photo ? 'photo' : 'item'}_${item.base}${special ? '_legendary' : ''}`;
  if (!scene.textures.exists(key)) {
    const draw = ICONS[item.base];
    if (!draw && !photo) throw new Error(`No icon for item base "${item.base}"`);
    canvasTexture(scene, key, item.w * UNIT * RES, item.h * UNIT * RES, (ctx) => {
      if (special) {
        const [w, h] = [item.w * UNIT * RES, item.h * UNIT * RES];
        ctx.fillStyle = radial(ctx, w / 2, h / 2, Math.max(w, h) * 0.55, [[0, 'rgba(255,170,70,0.65)'], [1, 'rgba(255,130,30,0)']]);
        ctx.fillRect(0, 0, w, h);
      }
      if (photo) {
        const f = scene.textures.getFrame(photo.texture, photo.frame);
        if (f) ctx.drawImage(f.source.image as HTMLImageElement, f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, item.w * UNIT * RES, item.h * UNIT * RES);
        return;
      }
      ctx.scale(RES, RES);
      draw(ctx);
    });
  }
  return key;
}

// ---------------------------------------------------------------------------------------------
// Presents and chocolate coins

interface Wrapping {
  paper: string;
  ribbon: string;
  extra?: (ctx: Ctx, face: 'left' | 'right' | 'top', pts: Pt[]) => void;
}

const WRAPPINGS: Record<Rarity, Wrapping> = {
  // Brown paper and string
  common: { paper: '#a07a50', ribbon: '#e0d3b4' },
  // White paper, red ribbon
  magic: { paper: '#dfe6f0', ribbon: '#cf2438' },
  // Gold foil
  rare: {
    paper: '#e6b136',
    ribbon: '#fff6d8',
    extra: (ctx, _face, pts) => {
      const [a, b, c, d] = pts;
      line(ctx, [mix(a, b, 0.2), mix(d, c, 0.45)], 'rgba(255,252,225,0.75)', 2);
      line(ctx, [mix(a, b, 0.7), mix(d, c, 0.95)], 'rgba(255,252,225,0.4)', 1.4);
    },
  },
  // Star paper that glows
  legendary: {
    paper: '#2c2a78',
    ribbon: '#ff9b3d',
    extra: (ctx, _face, pts) => {
      for (const [u, v] of [[0.2, 0.3], [0.78, 0.2], [0.3, 0.75], [0.75, 0.72]]) {
        const [x, y] = mix(mix(pts[0], pts[1], u), mix(pts[3], pts[2], u), v);
        ellipse(ctx, x, y, 3.6, 3.6, 'rgba(255,200,90,0.35)');
        line(ctx, [[x - 2.2, y], [x + 2.2, y]], '#ffe9a6', 1.1);
        line(ctx, [[x, y - 2.2], [x, y + 2.2]], '#ffe9a6', 1.1);
      }
    },
  },
};

const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Colours of torn paper for each rarity. */
export const SCRAP_TINTS: Record<Rarity, number[]> = {
  common: [0xa07a50, 0xc09a6c, 0xe0d3b4],
  magic: [0xdfe6f0, 0xcf2438, 0xffffff],
  rare: [0xe6b136, 0xffe9a0, 0xfff6d8],
  legendary: [0x4a46b4, 0xff9b3d, 0xffe9a6],
};

export function generateLootTextures(scene: Phaser.Scene): void {
  for (const rarity of Object.keys(WRAPPINGS) as Rarity[]) {
    canvasTexture(scene, `present_${rarity}`, 96, 104, (ctx) => {
      ctx.scale(2, 2);
      drawPresent(ctx, WRAPPINGS[rarity]);
    });
  }

  canvasTexture(scene, 'coins', 80, 64, (ctx) => {
    ctx.scale(2, 2);
    ellipse(ctx, 20, 23, 17, 6, radial(ctx, 20, 23, 17, [[0, 'rgba(8,10,20,0.45)'], [1, 'rgba(8,10,20,0)']]));
    for (const [x, y] of [[12, 22], [28, 22], [20, 25], [19, 19], [25, 16], [14, 15]]) {
      ellipse(ctx, x, y + 1.8, 7.2, 4.2, '#5f3a10');
      ellipse(ctx, x, y, 7.2, 4.2, linear(ctx, x - 7, 0, x + 7, 0, [[0, '#b97a1c'], [0.6, '#ffe28a'], [1, '#cf9428']]));
      ctx.strokeStyle = 'rgba(120,74,14,0.8)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(x, y, 4.6, 2.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  canvasTexture(scene, 'coin', 40, 40, (ctx) => {
    ellipse(ctx, 20, 20, 18, 18, '#5f3a10');
    ellipse(ctx, 20, 20, 16.4, 16.4, radial(ctx, 25, 14, 26, [[0, '#fff0b0'], [0.5, '#eab848'], [1, '#a86c18']]));
    ctx.strokeStyle = '#9a6418';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(20, 20, 11.5, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      line(ctx, [[20 - Math.cos(a) * 7, 20 - Math.sin(a) * 7], [20 + Math.cos(a) * 7, 20 + Math.sin(a) * 7]], '#8a5612', 2);
    }
  });

  canvasTexture(scene, 'scrap', 10, 8, (ctx) => fillPoly(ctx, [[1, 2], [8, 0], [10, 5], [3, 8]], '#ffffff'));

  // A column of light over the best finds
  canvasTexture(scene, 'beam', 48, 200, (ctx) => {
    ctx.fillStyle = linear(ctx, 0, 0, 0, 200, [[0, 'rgba(255,255,255,0)'], [0.6, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0.85)']]);
    ctx.fillRect(0, 0, 48, 200);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = linear(ctx, 0, 0, 48, 0, [[0, 'rgba(0,0,0,0)'], [0.5, 'rgba(0,0,0,1)'], [1, 'rgba(0,0,0,0)']]);
    ctx.fillRect(0, 0, 48, 200);
    // Fades out where it meets the ground, instead of stopping at a line
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = linear(ctx, 0, 176, 0, 200, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,1)']]);
    ctx.fillRect(0, 176, 48, 24);
    ctx.restore();
  });
}

/** 48 x 52, standing on (24, 42). */
function drawPresent(ctx: Ctx, w: Wrapping): void {
  const cx = 24;
  const cy = 36;
  const hw = 17;
  const hh = 8.5;
  const h = 18;
  ellipse(ctx, cx, cy + 5, 21, 7.5, radial(ctx, cx, cy + 5, 21, [[0, 'rgba(8,10,20,0.5)'], [1, 'rgba(8,10,20,0)']]));
  const faces: ['left' | 'right' | 'top', Pt[], number][] = [
    ['left', [[cx - hw, cy - h], [cx, cy + hh - h], [cx, cy + hh], [cx - hw, cy]], 0.62],
    ['right', [[cx, cy + hh - h], [cx + hw, cy - h], [cx + hw, cy], [cx, cy + hh]], 0.95],
    ['top', [[cx - hw, cy - h], [cx, cy - hh - h], [cx + hw, cy - h], [cx, cy + hh - h]], 1.18],
  ];
  for (const [face, pts, light] of faces) {
    fillPoly(ctx, pts, shade(w.paper, light));
    w.extra?.(ctx, face, pts);
  }
  // Ribbon round the middle of each face
  for (const [face, [a, b, c, d], light] of faces) {
    const color = shade(w.ribbon, Math.min(1.1, light + 0.1));
    fillPoly(ctx, [mix(a, b, 0.39), mix(a, b, 0.61), mix(d, c, 0.61), mix(d, c, 0.39)], color);
    if (face === 'top') fillPoly(ctx, [mix(a, d, 0.39), mix(a, d, 0.61), mix(b, c, 0.61), mix(b, c, 0.39)], color);
  }
  strokePoly(ctx, [[cx - hw, cy - h], [cx, cy - hh - h], [cx + hw, cy - h], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy]], '#10131f', 1.4);
  // Bow
  const by = cy - h - 1;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx, by);
    ctx.bezierCurveTo(cx + s * 4, by - 13, cx + s * 16, by - 12, cx + s * 11, by - 3);
    ctx.bezierCurveTo(cx + s * 8, by + 1, cx + s * 3, by + 1, cx, by);
    ctx.fillStyle = shade(w.ribbon, s > 0 ? 1.05 : 0.8);
    ctx.fill();
    ctx.strokeStyle = '#10131f';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ellipse(ctx, cx, by - 1, 3, 2.6, shade(w.ribbon, 0.9));
}
