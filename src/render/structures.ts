import Phaser from 'phaser';
import { Rng } from '../sim/rng';
import type { Structure } from '../world/mapLoader';
import { canvasTexture, ellipse, fillPoly, linear, radial, shade, strokePoly, tracePath, type Ctx, type Pt } from './canvas';

/** A light emitted by part of a building, in world tiles (x, y) and pixels above ground (z). */
export interface WorldLight {
  x: number;
  y: number;
  z: number;
  color: number;
  /** Radius in px. */
  radius: number;
  intensity: number;
  flicker?: boolean;
}

export interface StructureArt {
  key: string;
  /** Origin, normalised, that puts the footprint's north corner (x, y) at the image position. */
  originX: number;
  originY: number;
  lights: WorldLight[];
  chimney?: { x: number; y: number; z: number };
}

const PAD = 14;

/** Projects structure-local coordinates (tiles, tiles, px up) into texture pixels. */
type Project = (x: number, y: number, z: number) => Pt;

interface Style {
  wallHeight: number;
  /** Roof rise per tile of half-span, px. */
  pitch: number;
  wall: string;
  trim: string;
  roofLight: string;
  roofDark: string;
  arched: boolean;
  glass: [string, string];
  lightColor: number;
  litChance: number;
  door: boolean;
  chimney: boolean;
  tower: boolean;
}

const HOUSE_WALLS = [
  { wall: '#5b3c29', trim: '#24160e' },
  { wall: '#6b2f2a', trim: '#241210' },
  { wall: '#585c68', trim: '#202228' },
  { wall: '#6a5136', trim: '#2b1d12' },
];

export function buildStructureArt(scene: Phaser.Scene, s: Structure, index: number): StructureArt {
  const rng = new Rng(s.seed);
  let style: Style;
  if (s.kind === 'church') {
    style = {
      wallHeight: 64,
      pitch: 36,
      wall: '#5d6474',
      trim: '#1d2028',
      roofLight: '#c3cede',
      roofDark: '#8996ac',
      arched: true,
      glass: ['#ffb070', '#9a1e3c'],
      lightColor: 0xff6a3a,
      litChance: 0.95,
      door: false,
      chimney: false,
      tower: true,
    };
  } else {
    const walls = rng.pick(HOUSE_WALLS);
    style = {
      wallHeight: 36 + rng.int(0, 6),
      pitch: 25 + rng.int(0, 5),
      wall: walls.wall,
      trim: walls.trim,
      roofLight: '#eef3fa',
      roofDark: '#b4c1d5',
      arched: false,
      glass: ['#ffe6a6', '#ff9a3a'],
      lightColor: 0xffb057,
      litChance: 0.72,
      door: true,
      chimney: true,
      tower: false,
    };
  }

  const ridgeX = s.w >= s.h;
  const rise = (ridgeX ? s.h : s.w) * 0.5 * style.pitch;
  const towerTop = style.tower ? 150 : 0;
  const top = Math.max(style.wallHeight + rise + 30, towerTop + 112);
  const texW = (s.w + s.h) * 32 + PAD * 2;
  const texH = (s.w + s.h) * 16 + top + PAD * 2;
  const ox = s.h * 32 + PAD;
  const oy = top + PAD;
  const P: Project = (x, y, z) => [(x - y) * 32 + ox, (x + y) * 16 - z + oy];

  const key = `structure_${index}`;
  const lights: WorldLight[] = [];
  let chimney: StructureArt['chimney'];
  canvasTexture(scene, key, texW, texH, (ctx) => {
    const local = drawBuilding(ctx, P, s.w, s.h, ridgeX, rise, style, rng);
    for (const l of local.lights) lights.push({ ...l, x: l.x + s.x, y: l.y + s.y });
    if (local.chimney) chimney = { x: local.chimney.x + s.x, y: local.chimney.y + s.y, z: local.chimney.z };
  });
  return { key, originX: ox / texW, originY: oy / texH, lights, chimney };
}

function line(ctx: Ctx, a: Pt, b: Pt): void {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}

function drawBuilding(
  ctx: Ctx,
  P: Project,
  w: number,
  h: number,
  ridgeX: boolean,
  R: number,
  st: Style,
  rng: Rng,
): { lights: WorldLight[]; chimney?: { x: number; y: number; z: number } } {
  const H = st.wallHeight;
  const o = 0.2;
  const d = 3;
  const lights: WorldLight[] = [];
  const lit = st.wall;
  const dark = shade(st.wall, 0.6);
  const sw = (u: number, z: number) => P(u, h, z);
  const se = (u: number, z: number) => P(w, u, z);

  // Contact shadow so the building sits in the snow.
  ctx.save();
  ctx.filter = 'blur(6px)';
  fillPoly(ctx, [P(-0.1, -0.1, 0), P(w + 0.25, -0.1, 0), P(w + 0.25, h + 0.6, 0), P(-0.1, h + 0.6, 0)], 'rgba(6,8,18,0.45)');
  ctx.restore();

  // Walls
  fillPoly(ctx, [sw(0, 0), sw(w, 0), sw(w, H), sw(0, H)], linear(ctx, 0, sw(0, H)[1], 0, sw(0, 0)[1], [[0, shade(dark, 1.1)], [1, shade(dark, 0.8)]]));
  fillPoly(ctx, [se(0, 0), se(h, 0), se(h, H), se(0, H)], linear(ctx, 0, se(0, H)[1], 0, se(0, 0)[1], [[0, shade(lit, 1.1)], [1, shade(lit, 0.85)]]));
  if (ridgeX) fillPoly(ctx, [se(0, H), se(h, H), P(w, h / 2, H + R)], shade(lit, 1.08));
  else fillPoly(ctx, [sw(0, H), sw(w, H), P(w / 2, h, H + R)], shade(dark, 1.08));

  // Logs, planks or stone courses
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,0.24)';
  const course = st.tower ? 8 : 5;
  for (let z = course; z < H; z += course) {
    line(ctx, sw(0, z), sw(w, z));
    line(ctx, se(0, z), se(h, z));
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  for (let z = course + 1; z < H; z += course) {
    line(ctx, sw(0, z), sw(w, z));
    line(ctx, se(0, z), se(h, z));
  }
  fillPoly(ctx, [sw(0, 0), sw(w, 0), sw(w, 6), sw(0, 6)], '#353943');
  fillPoly(ctx, [se(0, 0), se(h, 0), se(h, 6), se(0, 6)], '#4d525e');
  strokePoly(ctx, [P(w, h, 0), P(w, h, H)], shade(lit, 1.3), 2, false);

  // Windows and the door
  const longFace = ridgeX ? 'sw' : 'se';
  const longLen = ridgeX ? w : h;
  const gableFace = ridgeX ? 'se' : 'sw';
  const gableLen = ridgeX ? h : w;
  const face = (f: string) => (f === 'sw' ? sw : se);
  const facePoint = (f: string, u: number, out: number): [number, number] => (f === 'sw' ? [u, h + out] : [w + out, u]);

  const addWindow = (f: string, u: number, z1: number, z2: number, half: number) => {
    const F = face(f);
    const isLit = rng.chance(st.litChance);
    let shape: Pt[];
    if (st.arched) {
      const arcR = half * 36;
      shape = [F(u - half, z1), F(u + half, z1), F(u + half, z2 - arcR)];
      for (let a = 0; a <= Math.PI; a += Math.PI / 8) shape.push(F(u + half * Math.cos(a), z2 - arcR + arcR * Math.sin(a)));
      shape.push(F(u - half, z2 - arcR));
    } else {
      shape = [F(u - half, z1), F(u + half, z1), F(u + half, z2), F(u - half, z2)];
    }
    const yTop = F(u, z2)[1];
    const yBot = F(u, z1)[1];
    fillPoly(ctx, shape, isLit ? linear(ctx, 0, yTop, 0, yBot, [[0, st.glass[0]], [1, st.glass[1]]]) : '#121722');
    if (!isLit) strokePoly(ctx, [F(u - half * 0.5, z2 - 3), F(u, z1 + 3)], 'rgba(140,170,210,0.25)', 1, false);
    strokePoly(ctx, shape, st.trim, 1.6);
    ctx.strokeStyle = st.trim;
    ctx.lineWidth = 1;
    line(ctx, F(u, z1), F(u, z2));
    line(ctx, F(u - half, (z1 + z2) / 2), F(u + half, (z1 + z2) / 2));
    strokePoly(ctx, [F(u - half - 0.05, z1 - 1), F(u + half + 0.05, z1 - 1)], '#e9f0f8', 2.2, false);
    if (isLit) {
      const [lx, ly] = facePoint(f, u, 0.06);
      lights.push({ x: lx, y: ly, z: (z1 + z2) / 2, color: st.lightColor, radius: 58, intensity: 0.85, flicker: st.arched });
      const [gx, gy] = facePoint(f, u, 0.7);
      lights.push({ x: gx, y: gy, z: 0, color: st.lightColor, radius: 74, intensity: 0.4 });
    }
  };

  const door = (f: string, u: number) => {
    const F = face(f);
    const half = 0.21;
    const zt = H * 0.66;
    const shape = [F(u - half, 0), F(u + half, 0), F(u + half, zt), F(u - half, zt)];
    fillPoly(ctx, shape, linear(ctx, 0, F(u, zt)[1], 0, F(u, 0)[1], [[0, '#4a2e1e'], [1, '#2a180f']]));
    strokePoly(ctx, shape, st.trim, 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    line(ctx, F(u, 2), F(u, zt - 2));
    // Wreath with a red bow
    const [wx, wy] = F(u, zt * 0.68);
    ctx.strokeStyle = '#2d5a36';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(wx, wy, 3.6, 3.6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ellipse(ctx, wx, wy + 3.2, 1.6, 1.2, '#c0283a');
    // Snow piled at the threshold
    ctx.save();
    ctx.filter = 'blur(1px)';
    fillPoly(ctx, [F(u - half - 0.1, 0), F(u + half + 0.1, 0), F(u + half, 3), F(u - half, 3)], '#e9f0f8');
    ctx.restore();
  };

  const z1 = H * 0.36;
  const z2 = st.arched ? H * 0.8 : H * 0.74;
  const halfW = st.arched ? 0.17 : 0.19;
  if (st.tower) {
    // Church: arched windows down the long side, and either side of the tower on the gable end.
    for (let u = 1; u < longLen - 0.6; u += 1.4) addWindow(longFace, u, z1, z2, halfW);
    addWindow(gableFace, 1, z1, z2, halfW);
    addWindow(gableFace, gableLen - 1, z1, z2, halfW);
  } else {
    const slots = longLen >= 4 ? [0.75, longLen - 0.75] : [0.6, longLen - 0.6];
    for (const u of slots) addWindow(longFace, u, z1, z2, halfW);
    if (st.door) door(longFace, longLen / 2);
    addWindow(gableFace, gableLen / 2, z1, z2, halfW);
  }

  // Snow drifted against the walls
  ctx.save();
  ctx.filter = 'blur(1.5px)';
  ctx.strokeStyle = 'rgba(235,242,250,0.85)';
  ctx.lineWidth = 3;
  line(ctx, sw(0, 1.5), sw(w, 1.5));
  ctx.strokeStyle = 'rgba(245,249,255,0.9)';
  line(ctx, se(0, 1.5), se(h, 1.5));
  ctx.restore();

  // Roof
  const eave = H - d;
  const ridge = H + R;
  let back: Pt[];
  let front: Pt[];
  let frontEave: [Pt, Pt];
  let gableEdge: [Pt, Pt];
  let ridgeLine: [Pt, Pt];
  if (ridgeX) {
    back = [P(-o, -o, eave), P(w + o, -o, eave), P(w + o, h / 2, ridge), P(-o, h / 2, ridge)];
    front = [P(-o, h + o, eave), P(w + o, h + o, eave), P(w + o, h / 2, ridge), P(-o, h / 2, ridge)];
    frontEave = [P(-o, h + o, eave), P(w + o, h + o, eave)];
    gableEdge = [P(w + o, h + o, eave), P(w + o, h / 2, ridge)];
    ridgeLine = [P(-o, h / 2, ridge), P(w + o, h / 2, ridge)];
  } else {
    back = [P(-o, -o, eave), P(-o, h + o, eave), P(w / 2, h + o, ridge), P(w / 2, -o, ridge)];
    front = [P(w + o, -o, eave), P(w + o, h + o, eave), P(w / 2, h + o, ridge), P(w / 2, -o, ridge)];
    frontEave = [P(w + o, -o, eave), P(w + o, h + o, eave)];
    gableEdge = [P(w + o, h + o, eave), P(w / 2, h + o, ridge)];
    ridgeLine = [P(w / 2, -o, ridge), P(w / 2, h + o, ridge)];
  }
  const roofFill = (pts: Pt[], light: string, darkC: string) => {
    const ys = pts.map((p) => p[1]);
    fillPoly(ctx, pts, linear(ctx, 0, Math.min(...ys), 0, Math.max(...ys), [[0, light], [1, darkC]]));
  };
  roofFill(back, shade(st.roofDark, 0.92), shade(st.roofDark, 0.8));
  // Fascia boards under the snow
  strokePoly(ctx, [frontEave[0], frontEave[1]].map(([x, y]) => [x, y + 2.5] as Pt), st.trim, 3.5, false);
  strokePoly(ctx, [gableEdge[0], gableEdge[1]].map(([x, y]) => [x, y + 2.5] as Pt), st.trim, 3.5, false);
  roofFill(front, ridgeX ? st.roofDark : st.roofLight, ridgeX ? shade(st.roofDark, 0.85) : shade(st.roofLight, 0.88));
  // Snow texture: soft lumps on the roof
  ctx.save();
  tracePath(ctx, front);
  ctx.clip();
  for (let i = 0; i < 40; i++) {
    const t = rng.next();
    const u = rng.next();
    const a = front[0];
    const b = front[1];
    const c = front[2];
    const px = a[0] + (b[0] - a[0]) * t + (c[0] - b[0]) * u;
    const py = a[1] + (b[1] - a[1]) * t + (c[1] - b[1]) * u;
    ellipse(ctx, px, py, rng.range(4, 10), rng.range(1.5, 3), rng.chance(0.5) ? 'rgba(255,255,255,0.18)' : 'rgba(90,110,140,0.12)');
  }
  ctx.restore();
  strokePoly(ctx, [ridgeLine[0], ridgeLine[1]], 'rgba(250,252,255,0.9)', 2, false);
  strokePoly(ctx, [frontEave[0], frontEave[1]], 'rgba(250,252,255,0.95)', 2.5, false);
  strokePoly(ctx, [gableEdge[0], gableEdge[1]], 'rgba(250,252,255,0.85)', 2, false);

  // Icicles
  const [e0, e1] = frontEave;
  for (let t = 0.04; t < 0.97; t += 0.035 + rng.range(0, 0.04)) {
    const x = e0[0] + (e1[0] - e0[0]) * t;
    const y = e0[1] + (e1[1] - e0[1]) * t + 3.5;
    const len = rng.range(2, 9);
    fillPoly(ctx, [[x - 1.1, y], [x + 1.1, y], [x, y + len]], 'rgba(225,244,255,0.85)');
  }

  let chimneyOut: { x: number; y: number; z: number } | undefined;
  if (st.chimney) chimneyOut = drawChimney(ctx, P, w, h, ridgeX, H, R, o, d);
  if (st.tower) drawTower(ctx, P, w, h, st, lights, rng);
  return { lights, chimney: chimneyOut };
}

function drawChimney(ctx: Ctx, P: Project, w: number, h: number, ridgeX: boolean, H: number, R: number, o: number, d: number) {
  const s = 0.32;
  // Height of the front roof plane at a point, along the axis across the ridge.
  const roofZ = (across: number, span: number) => H + R + ((across - span / 2) / (span / 2 + o)) * (H - d - (H + R));
  const zt = H + R + 16;
  let cx: number;
  let cy: number;
  if (ridgeX) {
    cx = w * 0.72;
    cy = h * 0.68;
    const zFront = roofZ(cy + s / 2, h);
    fillPoly(ctx, [P(cx - s / 2, cy + s / 2, zFront), P(cx + s / 2, cy + s / 2, zFront), P(cx + s / 2, cy + s / 2, zt), P(cx - s / 2, cy + s / 2, zt)], '#3e424c');
    fillPoly(ctx, [P(cx + s / 2, cy - s / 2, roofZ(cy - s / 2, h)), P(cx + s / 2, cy + s / 2, zFront), P(cx + s / 2, cy + s / 2, zt), P(cx + s / 2, cy - s / 2, zt)], '#646a78');
  } else {
    cx = w * 0.68;
    cy = h * 0.3;
    const zFront = roofZ(cx + s / 2, w);
    fillPoly(ctx, [P(cx - s / 2, cy + s / 2, roofZ(cx - s / 2, w)), P(cx + s / 2, cy + s / 2, zFront), P(cx + s / 2, cy + s / 2, zt), P(cx - s / 2, cy + s / 2, zt)], '#3e424c');
    fillPoly(ctx, [P(cx + s / 2, cy - s / 2, zFront), P(cx + s / 2, cy + s / 2, zFront), P(cx + s / 2, cy + s / 2, zt), P(cx + s / 2, cy - s / 2, zt)], '#646a78');
  }
  const c = s / 2 + 0.04;
  fillPoly(ctx, [P(cx - c, cy - c, zt), P(cx + c, cy - c, zt), P(cx + c, cy + c, zt), P(cx - c, cy + c, zt)], '#eef3fa');
  ellipse(ctx, ...P(cx, cy, zt + 1), 3, 1.4, '#20232a');
  return { x: cx, y: cy, z: zt + 2 };
}

function drawTower(ctx: Ctx, P: Project, w: number, h: number, st: Style, lights: WorldLight[], rng: Rng): void {
  const x0 = w / 2 - 1;
  const x1 = w / 2 + 1;
  const y0 = h - 2;
  const y1 = h;
  const TH = 150;
  const spire = TH + 92;
  const lit = st.wall;
  const dark = shade(st.wall, 0.6);
  const sw = (u: number, z: number) => P(u, y1, z);
  const se = (u: number, z: number) => P(x1, u, z);

  fillPoly(ctx, [sw(x0, 0), sw(x1, 0), sw(x1, TH), sw(x0, TH)], linear(ctx, 0, sw(x0, TH)[1], 0, sw(x0, 0)[1], [[0, shade(dark, 1.1)], [1, shade(dark, 0.8)]]));
  fillPoly(ctx, [se(y0, 0), se(y1, 0), se(y1, TH), se(y0, TH)], linear(ctx, 0, se(y0, TH)[1], 0, se(y0, 0)[1], [[0, shade(lit, 1.12)], [1, shade(lit, 0.85)]]));
  ctx.lineWidth = 1;
  for (let z = 9; z < TH; z += 9) {
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    line(ctx, sw(x0, z), sw(x1, z));
    line(ctx, se(y0, z), se(y1, z));
  }
  strokePoly(ctx, [P(x1, y1, 0), P(x1, y1, TH)], shade(lit, 1.3), 2, false);

  // Arched door, ajar, with a red glow from below
  const arch = (F: (u: number, z: number) => Pt, u: number, half: number, zb: number, zt: number, fill: string | CanvasGradient) => {
    const r = half * 36;
    const pts: Pt[] = [F(u - half, zb), F(u + half, zb), F(u + half, zt - r)];
    for (let a = 0; a <= Math.PI; a += Math.PI / 8) pts.push(F(u + half * Math.cos(a), zt - r + r * Math.sin(a)));
    pts.push(F(u - half, zt - r));
    fillPoly(ctx, pts, fill);
    strokePoly(ctx, pts, st.trim, 1.6);
    return pts;
  };
  const doorTop = sw(w / 2, 44)[1];
  const doorBot = sw(w / 2, 0)[1];
  arch(sw, w / 2, 0.32, 0, 44, linear(ctx, 0, doorTop, 0, doorBot, [[0, '#2a0d0a'], [1, '#c2361c']]));
  strokePoly(ctx, [sw(w / 2, 0), sw(w / 2, 32)], '#140806', 1.5, false);
  lights.push({ x: w / 2, y: h + 0.4, z: 12, color: 0xff3a1a, radius: 90, intensity: 0.9, flicker: true });

  // Belfry openings
  for (const [F, u] of [[sw, w / 2], [se, h - 1]] as const) {
    arch(F, u, 0.3, TH - 40, TH - 10, '#07080c');
  }
  // Cornice
  strokePoly(ctx, [sw(x0 - 0.06, TH), sw(x1 + 0.06, TH), se(y0 - 0.06, TH)], '#e9f0f8', 3, false);

  // Spire
  const apex = P(w / 2, h - 1, spire);
  fillPoly(ctx, [sw(x0, TH), sw(x1, TH), apex], linear(ctx, 0, apex[1], 0, sw(x0, TH)[1], [[0, '#2b3040'], [1, '#1c2029']]));
  fillPoly(ctx, [se(y0, TH), se(y1, TH), apex], linear(ctx, 0, apex[1], 0, se(y0, TH)[1], [[0, '#4a5266'], [1, '#353b4a']]));
  ctx.strokeStyle = 'rgba(235,242,250,0.8)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 7; i++) {
    const t = rng.range(0.1, 0.9);
    const a = se(y0 + (y1 - y0) * rng.next(), TH);
    const px = a[0] + (apex[0] - a[0]) * t;
    const py = a[1] + (apex[1] - a[1]) * t;
    line(ctx, [px, py], [px - 3, py + 6]);
  }
  strokePoly(ctx, [sw(x1, TH), apex], 'rgba(235,242,250,0.9)', 2, false);
  // Iron cross
  ctx.strokeStyle = '#15171c';
  ctx.lineWidth = 2;
  line(ctx, apex, [apex[0], apex[1] - 16]);
  line(ctx, [apex[0] - 5, apex[1] - 11], [apex[0] + 5, apex[1] - 11]);
  // A faint glow inside the belfry
  const b = se(h - 1, TH - 24);
  ellipse(ctx, b[0], b[1], 6, 9, radial(ctx, b[0], b[1], 9, [[0, 'rgba(255,90,40,0.35)'], [1, 'rgba(255,90,40,0)']]));
}
