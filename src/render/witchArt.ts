import { ellipse, linear, numToHex, lerpColor, radial, strokePoly, fillPoly, type Ctx, type Pt } from './canvas';

/*
 * The Frost Witch, drawn as a simple 3D figure that can face any angle.
 *
 * Body points are given as (side, forward, height) in px and projected for a yaw angle, so
 * turning moves the face, arms, staff and cape around her instead of flipping a flat sprite.
 * Yaw is the direction she faces on the ground as seen on screen: 0 = right, PI/2 = toward
 * the viewer, PI = left, -PI/2 = away.
 */

/** Logical canvas size and the position of her feet in it. */
export const WITCH_W = 112;
export const WITCH_H = 128;
export const WITCH_FOOT_X = 56;
export const WITCH_FOOT_Y = 112;

/** How flat circles around her look from the camera's height. */
const SQUASH = 0.36;
const TAU = Math.PI * 2;

export interface WitchPose {
  bodyYaw: number;
  headYaw: number;
  hatYaw: number;
  capeYaw: number;
  /** 0 idle .. 1 full walk. */
  walk: number;
  /** Walk cycle angle; feet pass under the body at multiples of PI. */
  phase: number;
  time: number;
  /** Whole-body lean, radians, positive to the right. */
  lean: number;
  hatTilt: number;
  /** Staff thrust toward the target, 0..1. */
  thrust: number;
  /** Staff lifted high, 0..1. */
  raise: number;
}

/** Project a body-relative point. Returns screen x, screen y and depth (positive = nearer the viewer). */
function project(yaw: number, side: number, forward: number, height: number): [number, number, number] {
  const x = forward * Math.cos(yaw) - side * Math.sin(yaw);
  const z = forward * Math.sin(yaw) + side * Math.cos(yaw);
  return [x, z * SQUASH - height, z];
}

/** Robe radius at a height. */
const PROFILE: readonly (readonly [number, number])[] = [
  [6, 15],
  [12, 13.4],
  [22, 10.4],
  [30, 7.8],
  [38, 8],
  [43, 7.2],
  [46, 4.4],
];

function robeRadius(h: number): number {
  for (let i = 1; i < PROFILE.length; i++) {
    const [h1, r1] = PROFILE[i];
    if (h <= h1) {
      const [h0, r0] = PROFILE[i - 1];
      return r0 + ((r1 - r0) * (h - h0)) / (h1 - h0);
    }
  }
  return PROFILE[PROFILE.length - 1][1];
}

/** Draws the witch with her feet at the origin. Returns where the staff crystal ended up. */
export function drawWitch(ctx: Ctx, p: WitchPose): { x: number; y: number } {
  drawBoots(ctx, p);

  const bob = Math.abs(Math.cos(p.phase)) * 2.2 * p.walk + Math.sin(p.time * 2.1) * 0.35 * (1 - p.walk);
  ctx.save();
  ctx.translate(0, -bob);
  ctx.rotate(p.lean);

  const handAt: P3 = [9.5 - p.thrust * 5, 7 + p.thrust * 6, 32 + p.thrust * 5 + p.raise * 13];
  const hand = project(p.bodyYaw, ...handAt);
  const staffTilt = Math.sin(p.phase) * 0.09 * p.walk + Math.sin(p.time * 1.1) * 0.015 + Math.cos(p.bodyYaw) * p.thrust * 0.6;
  const leftSwing = -Math.sin(p.phase) * 5.5 * p.walk;
  const rightArm = () => drawArm(ctx, p.bodyYaw, [7, 0, 42], [10.5, 2 + p.thrust * 3, 35 + p.raise * 8], handAt);
  const leftArm = () => drawArm(ctx, p.bodyYaw, [-7, 0, 42], [-10, leftSwing * 0.4, 34], [-9, 1.5 + leftSwing, 27]);
  const leftNear = project(p.bodyYaw, -9, leftSwing * 0.5, 34)[2] > 0;
  const rightNear = hand[2] > 0;

  // Far side first
  drawCape(ctx, p, false);
  if (!rightNear) {
    drawStaff(ctx, hand[0], hand[1], staffTilt);
    rightArm();
  }
  if (!leftNear) leftArm();
  drawRobe(ctx, p);
  drawCape(ctx, p, true);
  if (leftNear) leftArm();
  drawCollar(ctx, p.bodyYaw);
  drawHead(ctx, p.headYaw);
  drawHat(ctx, p);
  if (rightNear) {
    drawStaff(ctx, hand[0], hand[1], staffTilt);
    rightArm();
  }
  ctx.restore();

  // Follow the crystal through the same transforms.
  const cx = hand[0] + Math.sin(staffTilt) * 44;
  const cy = hand[1] - Math.cos(staffTilt) * 44;
  return {
    x: cx * Math.cos(p.lean) - cy * Math.sin(p.lean),
    y: cx * Math.sin(p.lean) + cy * Math.cos(p.lean) - bob,
  };
}

function drawBoots(ctx: Ctx, p: WitchPose): void {
  const feet = [0, 1].map((i) => {
    const ph = p.phase + i * Math.PI;
    const side = i === 0 ? 4 : -4;
    const forward = Math.sin(ph) * 8 * p.walk;
    const lift = Math.max(0, Math.cos(ph)) * 3.2 * p.walk;
    return { heel: project(p.bodyYaw, side, forward - 1, 2 + lift), toe: project(p.bodyYaw, side, forward + 3.5, 1.6 + lift) };
  });
  feet.sort((a, b) => a.toe[2] - b.toe[2]);
  for (const f of feet) {
    ellipse(ctx, f.heel[0], f.heel[1], 3, 2.8, '#17120f');
    ellipse(ctx, f.toe[0], f.toe[1], 3, 2.2, '#2c211b');
  }
}

/** Where the robe's surface is at a height and an angle around her. */
function robePoint(angle: number, h: number, grow = 0): Pt {
  const r = robeRadius(h) + grow;
  return [Math.cos(angle) * r, Math.sin(angle) * r * SQUASH - h];
}

function drawRobe(ctx: Ctx, p: WitchPose): void {
  const hemSwing = Math.sin(p.phase) * 1.4 * p.walk;
  ctx.beginPath();
  for (let i = PROFILE.length - 1; i >= 0; i--) {
    const [h, r] = PROFILE[i];
    ctx.lineTo(r + (i === 0 ? hemSwing : 0), -h);
  }
  for (let a = 0; a <= Math.PI + 0.01; a += Math.PI / 14) {
    const r = PROFILE[0][1];
    ctx.lineTo(Math.cos(a) * r + hemSwing, Math.sin(a) * r * SQUASH - PROFILE[0][0] + Math.sin(a * 7 + p.bodyYaw * 7) * 0.5);
  }
  for (const [h, r] of PROFILE) ctx.lineTo(-r, -h);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, -15, 0, 15, 0, [
    [0, '#121a3c'],
    [0.45, '#27376f'],
    [0.72, '#3d539f'],
    [1, '#25346c'],
  ]);
  ctx.fill();

  ctx.save();
  ctx.clip();
  // Folds run down the cloth and travel around her as she turns.
  ctx.lineWidth = 1.1;
  for (let k = 0; k < 9; k++) {
    const a = p.bodyYaw + (k / 9) * TAU + 0.35;
    const facing = Math.sin(a);
    if (facing < 0.05) continue;
    const [x0, y0] = robePoint(a, 28);
    const [x1, y1] = robePoint(a, 14);
    const [x2, y2] = robePoint(a, 3);
    ctx.strokeStyle = `rgba(8,12,34,${(0.5 * facing).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x1, y1, x2 + hemSwing, y2);
    ctx.stroke();
  }
  // Pale front panel
  if (Math.sin(p.bodyYaw) > -0.1) {
    for (const off of [-0.16, 0.16]) {
      const a = p.bodyYaw + off;
      if (Math.sin(a) < 0) continue;
      strokePoly(ctx, [robePoint(a, 44), robePoint(a, 30), robePoint(a, 14), robePoint(a, 3)], 'rgba(150,200,245,0.75)', 0.9, false);
    }
  }
  ctx.restore();

  ring(ctx, 6.6, 0.2, '#bfe3fb', 2, hemSwing);
  ring(ctx, 30, 0.3, '#9cc8f0', 1.5, 0);
  if (Math.sin(p.bodyYaw) > 0.1) {
    const [bx, by] = robePoint(p.bodyYaw, 30, 0.4);
    ellipse(ctx, bx, by, 1.6, 1.8, '#eaf7ff');
  }
}

/** The visible front half of a band around the robe. */
function ring(ctx: Ctx, h: number, grow: number, color: string, width: number, shift: number): void {
  const r = robeRadius(h) + grow;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.ellipse(shift, -h, r, r * SQUASH, 0, 0, Math.PI);
  ctx.stroke();
}

/** One half of the cape: the part nearer the viewer than her body, or the part beyond it. */
function drawCape(ctx: Ctx, p: WitchPose, near: boolean): void {
  const back = p.capeYaw + Math.PI;
  const spread = 1.35;
  const steps = 26;
  const heights = [44, 31, 18, 8];
  const at = (a: number, row: number): Pt => {
    const h = heights[row];
    const t = row / (heights.length - 1);
    // The hem billows out behind her when she walks, with a ripple running through it.
    const flow = t * t * (p.walk * (6 + Math.sin(p.phase * 2 - 1) * 1.5) + 0.6);
    const ripple = t * Math.sin(a * 5 + p.time * 3 + p.phase) * (0.5 + p.walk * 0.9);
    const r = robeRadius(h) + 1.2 + ripple;
    const x = Math.cos(a) * r + Math.cos(back) * flow;
    const z = Math.sin(a) * r + Math.sin(back) * flow;
    return [x, z * SQUASH - h - t * p.walk * 1.2];
  };
  for (let i = 0; i < steps; i++) {
    const a0 = back - spread + (2 * spread * i) / steps;
    const a1 = back - spread + (2 * spread * (i + 1)) / steps;
    const mid = (a0 + a1) / 2;
    if (Math.sin(mid) > 0 !== near) continue;
    // Outside of the cape when near, its darker lining when seen past her.
    const light = 0.5 + 0.5 * Math.cos(mid + 0.5);
    const pleat = 0.5 + 0.5 * Math.sin((mid - back) * 11);
    const color = numToHex(near ? lerpColor(0x10173a, 0x33458a, light * 0.75 + pleat * 0.25) : lerpColor(0x0b1028, 0x1a2450, light));
    const quad: Pt[] = [];
    for (let r = 0; r < heights.length; r++) quad.push(at(a0, r));
    for (let r = heights.length - 1; r >= 0; r--) quad.push(at(a1, r));
    fillPoly(ctx, quad, color);
    strokePoly(ctx, quad, color, 0.7);
    strokePoly(ctx, [at(a0, heights.length - 1), at(a1, heights.length - 1)], near ? '#7fa6de' : '#3a5490', 1.2, false);
  }
}

type P3 = [number, number, number];

function drawArm(ctx: Ctx, yaw: number, shoulder: P3, elbow: P3, hand: P3): void {
  const s = project(yaw, ...shoulder);
  const e = project(yaw, ...elbow);
  const h = project(yaw, ...hand);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [w, c] of [[6, '#141c42'], [4.6, '#2f4188']] as const) {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(s[0], s[1]);
    ctx.quadraticCurveTo(e[0], e[1], h[0], h[1]);
    ctx.stroke();
  }
  ellipse(ctx, h[0], h[1], 3, 2.6, '#bfe3fb');
  ellipse(ctx, h[0], h[1] + 0.9, 2.1, 2, '#ecd8c9');
}

function drawCollar(ctx: Ctx, yaw: number): void {
  for (let i = 0; i < 12; i++) {
    const a = yaw + (i / 12) * TAU;
    ellipse(ctx, Math.cos(a) * 5.4, Math.sin(a) * 5.4 * SQUASH - 43, 2.1, 1.5, i % 2 ? '#8fc4ee' : '#6ba3d6');
  }
}

function drawHead(ctx: Ctx, yaw: number): void {
  const cy = -51;
  const toward = Math.sin(yaw);
  // Silver braid down her back
  const [hx, hy, hz] = project(yaw, 0, -4.5, 43);
  const hair = () => {
    // A long braid tied with a ribbon. Loose hair here looked like a beard seen from the front.
    for (let i = 0; i < 9; i++) {
      const bx = hx + (i % 2 ? 0.7 : -0.7);
      const by = hy - 5 + i * 2.9;
      const r = 3 - i * 0.12;
      ellipse(ctx, bx, by, r + 0.5, 2.3, '#7f90ab');
      ellipse(ctx, bx, by - 0.3, r, 1.8, i % 2 ? '#d3dde9' : '#f0f4f9');
    }
    ellipse(ctx, hx, hy + 21.5, 2.6, 1.5, '#4fb4f5');
    ellipse(ctx, hx, hy + 24, 1.7, 2.4, '#d3dde9');
  };
  // Locks framing the face, falling over each shoulder. The far one goes behind the head.
  const lock = (side: number) => {
    const [x0, y0] = project(yaw, side * 6, 1, 52);
    const [x1, y1] = project(yaw, side * 7.6, 2.5, 45);
    const [x2, y2] = project(yaw, side * 6.2, 4.5, 36);
    ctx.lineCap = 'round';
    for (const [w, c] of [[3.4, '#93a3bb'], [2.1, '#eaf0f7']] as const) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x1, y1, x2, y2);
      ctx.stroke();
    }
  };
  const lockNear = (side: number) => project(yaw, side * 6, 2.5, 0)[2] > 0;
  for (const side of [-1, 1]) if (!lockNear(side)) lock(side);
  ellipse(ctx, 0, cy, 6.9, 7.2, linear(ctx, -7, 0, 7, 0, [[0, '#a9b7cb'], [0.65, '#eef3f9'], [1, '#c6d1e0']]));

  // Face: slides around the head with her yaw and disappears when she looks away.
  if (toward > -0.55) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, cy, 6.6, 6.9, 0, 0, TAU);
    ctx.clip();
    const past = toward < 0 ? Math.sign(Math.cos(yaw)) * -toward * 9 : 0;
    const fx = Math.cos(yaw) * 3.8 + past;
    ellipse(ctx, fx, cy + 0.8, 5.5, 6.6, radial(ctx, fx + 1, cy - 1, 8, [[0, '#f8e8dc'], [1, '#d3b7a5']]));
    for (const side of [-0.4, 0.4]) {
      const a = yaw + side;
      if (Math.sin(a) < 0.08) continue;
      const ex = Math.cos(a) * 6;
      ellipse(ctx, ex, cy + 1.4, 1.8 * Math.max(0.5, Math.sin(a)), 1.8, 'rgba(120,200,255,0.45)');
      ellipse(ctx, ex, cy + 1.4, 0.95 * Math.max(0.5, Math.sin(a)), 1.3, '#14233f');
    }
    if (toward > 0.2) ellipse(ctx, Math.cos(yaw) * 5.6, cy + 4.1, 1.2, 0.5, 'rgba(160,84,84,0.6)');
    ctx.restore();
  }
  for (const side of [-1, 1]) if (lockNear(side)) lock(side);
  if (hz > 0) hair();
}

function drawHat(ctx: Ctx, p: WitchPose): void {
  ctx.save();
  ctx.translate(0, -57.5);
  ctx.rotate(p.hatTilt);
  ellipse(ctx, 0, 0.7, 15, 4.3, '#070a1a');
  ellipse(ctx, 0, 0, 15, 4.1, linear(ctx, -15, 0, 15, 0, [[0, '#0f1534'], [0.65, '#2d3c7c'], [1, '#1a2450']]));
  ctx.strokeStyle = 'rgba(190,220,248,0.75)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.ellipse(0, 0, 14.6, 3.9, 0, 0, TAU);
  ctx.stroke();
  // The cone is a stack of shrinking discs along a curve that flops toward her back.
  const steps = 30;
  const sway = Math.sin(p.phase * 2) * 1.2 * p.walk + Math.sin(p.time * 1.3) * 0.5;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = 8.8 * Math.pow(1 - t, 0.85) + 0.7;
    const bend = -(t * t) * 11;
    const x = Math.cos(p.hatYaw) * bend + t * t * sway;
    const y = -t * 27 + Math.sin(p.hatYaw) * bend * SQUASH + t * t * t * 3;
    const band = t > 0.02 && t < 0.17;
    ellipse(ctx, x, y, r, r * 0.42, linear(ctx, x - r, 0, x + r, 0, band
      ? [[0, '#4e86bd'], [0.65, '#b5e2ff'], [1, '#6ea9dc']]
      : [[0, '#0e1431'], [0.65, '#32428a'], [1, '#1b2552']]));
    if (i === steps) ellipse(ctx, x, y, 1.7, 1.7, '#d6f0ff');
  }
  if (Math.sin(p.hatYaw) > 0) ellipse(ctx, Math.cos(p.hatYaw) * 8, -2.6 + Math.sin(p.hatYaw) * 3.3, 1.7 * Math.max(0.4, Math.sin(p.hatYaw)), 1.8, '#ffffff');
  ctx.restore();
}

function drawStaff(ctx: Ctx, x: number, y: number, tilt: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2f1e13';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 31);
  ctx.lineTo(0, -36);
  ctx.stroke();
  ctx.strokeStyle = '#8a6343';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0.5, 30);
  ctx.lineTo(0.5, -36);
  ctx.stroke();
  ctx.strokeStyle = '#5f422b';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -33);
  ctx.quadraticCurveTo(-6.5, -39, -3.6, -46);
  ctx.moveTo(0, -33);
  ctx.quadraticCurveTo(6.5, -39, 3.6, -46);
  ctx.stroke();
  // Deep ice blue with a dark edge: a pale crystal vanishes against snow.
  const crystal: Pt[] = [[0, -55], [4.6, -48], [3.2, -37.5], [-3.2, -37.5], [-4.6, -48]];
  fillPoly(ctx, crystal, linear(ctx, -4.6, 0, 4.6, 0, [[0, '#0f62c4'], [0.55, '#4fc3ff'], [1, '#1c86e6']]));
  fillPoly(ctx, [[0, -53], [1.8, -47], [0, -40], [-1.2, -47]], '#d8f6ff');
  strokePoly(ctx, crystal, '#0a2a5e', 0.9);
  ctx.restore();
}
