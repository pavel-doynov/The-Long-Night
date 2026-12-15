import type { Ctx } from './canvas';
import { CRYPT_ENEMY_ART } from './cryptEnemyArt';
import { disc, Figure, spike } from './figure';

/** What an enemy is doing in a frame. `t` runs 0..1 through the action. */
export type EnemyAnim = 'idle' | 'move' | 'wind' | 'strike';

export interface EnemyArt {
  /** Logical canvas size and the ground point under the creature. */
  width: number;
  height: number;
  footX: number;
  footY: number;
  /** Frames drawn for each action. */
  frames: Record<EnemyAnim, number>;
  /** World tiles covered by one movement cycle. */
  stride: number;
  /** How quickly it turns, per second. */
  turnRate: number;
  /** Px it jumps toward its target when striking. */
  lunge: number;
  /** Height of the body's middle above the ground, for hits and picking. */
  middle: number;
  shadow: number;
  /** Canvas px per px shown. Big creatures use less, to save graphics memory. */
  res?: number;
  /** Light it gives off, if it burns. */
  light?: { color: number; radius: number; intensity: number };
  draw(ctx: Ctx, yaw: number, anim: EnemyAnim, t: number): void;
}

const TAU = Math.PI * 2;
const ease = (t: number) => t * t * (3 - 2 * t);

// ---------------------------------------------------------------------------------------------
// Frost Wolf: lean and slate-dark (pale fur vanished against the snow), with a ridge of ice

const FUR = ['#b9c7de', '#64769a', '#2a3654'] as const;
const WOLF_SCALE = 1.28;
const MANE = ['#6e81a6', '#3a4a70', '#18213c'] as const;

function drawWolf(ctx: Ctx, yaw: number, anim: EnemyAnim, t: number): void {
  ctx.scale(WOLF_SCALE, WOLF_SCALE);
  const f = new Figure(yaw, 0.5, '#18223c');
  const run = anim === 'move' ? 1 : 0;
  const phase = t * TAU;
  const crouch = anim === 'wind' ? ease(t) : anim === 'strike' ? 1 - ease(t) : 0;
  const bite = anim === 'strike' ? Math.sin(Math.min(1, t * 1.3) * Math.PI) : anim === 'wind' ? t * 0.4 : 0;
  const breath = anim === 'idle' ? Math.sin(phase) * 0.4 : 0;

  const base = 14.5 - crouch * 4 + breath;
  const chestH = base + Math.sin(phase) * 2.2 * run;
  const hipH = base + Math.sin(phase + 2.4) * 2 * run - crouch * 0.5;
  const reach = bite * 3 - crouch * 2;

  // Legs
  const legs = [
    { side: 3.4, at: 6.5, off: 0, top: chestH },
    { side: -3.4, at: 6.5, off: 0.7, top: chestH },
    { side: 3.3, at: -8, off: Math.PI, top: hipH },
    { side: -3.3, at: -8, off: Math.PI + 0.7, top: hipH },
  ];
  for (const l of legs) {
    const swing = Math.sin(phase + l.off) * 7 * run + (l.at > 0 ? bite * 4 : -crouch * 2);
    const lift = Math.max(0, Math.cos(phase + l.off)) * 5 * run;
    const bend = l.at > 0 ? 1.5 : -2.5;
    f.limb([[l.side, l.at, l.top - 2], [l.side, l.at + swing * 0.45 + bend, l.top * 0.5 + lift * 0.7], [l.side, l.at + swing, 1.5 + lift]], 3, '#4a5b80');
    f.limb([[l.side, l.at + swing - 0.2, 1.3 + lift], [l.side, l.at + swing + 1.8, 1.2 + lift]], 3.2, '#a9bad6');
  }

  // Tail
  const sway = Math.sin(phase + 1) * (run ? 2 : 1.2);
  for (let i = 0; i < 7; i++) {
    const k = i / 6;
    f.flesh([sway * k * 1.6, -12.5 - i * 2, hipH + 1 - k * k * 5 + run * k * 4], 2.6 + Math.sin(k * Math.PI) * 1.3 - k * 0.9, FUR[0], i > 4 ? FUR[0] : FUR[1], FUR[2]);
  }

  // Body, from hips to chest
  for (let i = 0; i <= 14; i++) {
    const k = i / 14;
    const r = 5.2 - Math.sin(k * Math.PI) * 0.7 + k * 1.3;
    f.flesh([0, -10 + k * 17, hipH + (chestH - hipH) * k], r, ...FUR);
  }
  // Shaggy mane over the shoulders
  for (const s of [-2.6, 0, 2.6]) f.flesh([s, 6, chestH + 3 - Math.abs(s) * 0.4], 4.3, ...MANE);
  f.flesh([0, 1.5, chestH + 2.4], 3.8, ...MANE);

  // Neck and head
  const headH = chestH + 6.5 - crouch * 3.5 - run * 1.5 - bite * 1.5;
  const headF = 14.5 + reach;
  f.flesh([0, 10.5 + reach * 0.5, (chestH + headH) / 2 + 1], 4.4, ...MANE);
  f.flesh([0, headF, headH], 4.4, ...FUR);
  f.flesh([0, headF + 3.6, headH - 0.8], 2.9, ...FUR);
  f.flesh([0, headF + 6.6, headH - 1.2 + bite], 2.1, ...FUR);
  if (bite > 0.15) f.flesh([0, headF + 5, headH - 3.2 - bite * 2], 1.9, '#7c2836', '#5a1826', '#2c0a14', -0.5);
  const nose = f.at([0, headF + 8.7, headH - 0.8 + bite]);
  f.add({ z: nose[2] + 1, fill: (c) => disc(c, nose[0], nose[1], 1.2, '#141b2c') });
  for (const s of [-1, 1]) {
    const back = run * 1.8 + crouch * 2.4;
    f.shape([[s * 3.4, headF - 0.6, headH + 2.6], [s * 1, headF + 0.8, headH + 3.6], [s * 3.3, headF - 1.4 - back, headH + 9 - back]], '#46567c');
  }
  // Eyes burn cold blue
  for (const s of [-0.62, 0.62]) {
    f.mark([0, headF + 0.5, headH], 4.2, s, -0.6, (c, x, y, facing) => {
      disc(c, x, y, 2.3, 'rgba(90,220,255,0.45)');
      disc(c, x, y, 1 + facing * 0.3, '#d8fbff');
    });
  }

  // Ridge of ice along the spine
  for (let i = 0; i < 6; i++) {
    const k = i / 5;
    const forward = -8 + k * 15;
    const h = hipH + (chestH - hipH) * k + 4.5 + k * 2;
    const size = 4 + Math.sin(k * Math.PI) * 3.2;
    const a = f.at([0, forward - 1.5, h]);
    const b = f.at([0, forward + 1.5, h]);
    const tip = f.at([0, forward - 2.5, h + size]);
    f.add({
      z: a[2] + 3,
      fill: (c) => {
        spike(c, [a[0] - 1.6, a[1]], [b[0] + 1.6, b[1]], [tip[0], tip[1]], '#4d9ad6');
        spike(c, [a[0] - 0.2, a[1]], [b[0] + 1.4, b[1]], [tip[0], tip[1]], '#c9f1ff');
      },
    });
  }
  f.draw(ctx);
}

// ---------------------------------------------------------------------------------------------
// Feral Snowman: lopsided and filthy, with ember eyes and claws of broken branches

const SNOW = ['#f7fbff', '#c3d2e6', '#6f84ab'] as const;
const SNOWMAN_SCALE = 1.25;
const TWIG = '#4a3323';

function drawSnowman(ctx: Ctx, yaw: number, anim: EnemyAnim, t: number): void {
  ctx.scale(SNOWMAN_SCALE, SNOWMAN_SCALE);
  const f = new Figure(yaw, 0.42, '#1a2440');
  const phase = t * TAU;
  const moving = anim === 'move' ? 1 : 0;
  const raise = anim === 'wind' ? ease(Math.min(1, t * 1.2)) : anim === 'strike' ? 1 - ease(Math.min(1, t * 3)) : 0;
  const slam = anim === 'strike' ? ease(Math.min(1, t * 3)) * (1 - ease(Math.max(0, (t - 0.55) / 0.45))) : 0;
  const wobble = Math.sin(phase) * (moving ? 1.6 : 0.5);
  const squash = moving * Math.cos(phase * 2) * 0.8 + slam * 2;
  const tip = raise * -3 + slam * 6;

  f.ball([0, 0, 11 - squash], 12.5 + squash * 0.5, ...SNOW);
  f.ball([wobble * 0.5, 1 + tip * 0.4, 26 - squash * 1.6], 9.6, ...SNOW);
  const head = [wobble, 2.5 + tip, 40 - squash * 2 - slam * 3] as const;
  f.ball([...head], 7.6, ...SNOW);

  // Clinging dirt and pine needles
  const grime: [number, number, number, number][] = [[0.9, 11, 3, 12.5], [2.4, 11, -4, 12.5], [4, 11, 1, 12.5], [5.2, 11, -2, 12.5], [2, 26, 2, 9.6], [4.6, 26, -2, 9.6]];
  for (const [a, h, dy, r] of grime) {
    f.mark([0, 0, h - squash], r * 0.86, a, dy, (c, x, y, facing) => {
      c.strokeStyle = `rgba(62,74,66,${(0.6 * facing).toFixed(2)})`;
      c.lineWidth = 0.9;
      c.beginPath();
      c.moveTo(x - 2, y);
      c.lineTo(x + 1.5, y - 1.5);
      c.moveTo(x - 1, y + 1.5);
      c.lineTo(x + 2, y + 1);
      c.stroke();
    });
  }
  // A crack down the belly, glowing faintly
  f.mark([wobble * 0.5, 1 + tip * 0.4, 26 - squash * 1.6], 9, 0.25, 0, (c, x, y, facing) => {
    c.lineCap = 'round';
    for (const [w, col] of [[2.6, 'rgba(255,120,50,0.35)'], [1.1, '#43201a']] as const) {
      c.strokeStyle = col;
      c.lineWidth = w * facing;
      c.beginPath();
      c.moveTo(x - 1.5, y - 6);
      c.lineTo(x + 1, y - 2);
      c.lineTo(x - 1, y + 1.5);
      c.lineTo(x + 1.5, y + 6);
      c.stroke();
    }
  });
  for (const dy of [-4.5, 0.5, 5.5]) {
    f.mark([wobble * 0.5, 1 + tip * 0.4, 26 - squash * 1.6], 9, -0.2, dy, (c, x, y) => disc(c, x, y, 1.5, '#1c1c24'));
  }

  // Branch arms ending in claws
  for (const s of [-1, 1]) {
    const swing = Math.sin(phase + (s > 0 ? 0 : Math.PI)) * 3 * moving;
    const shoulder = [s * 8, 1 + tip * 0.4, 29 - squash] as const;
    const elbow = [s * (15 - slam * 5), 4 + swing + raise * -2 + slam * 9, 31 + raise * 13 - slam * 6] as const;
    const hand = [s * (17 - raise * 4 - slam * 11), 9 + swing + raise * -1 + slam * 12, 25 + raise * 30 - slam * 14] as const;
    f.limb([shoulder, elbow, hand], 2.6, TWIG);
    f.limb([elbow, [elbow[0] + s * 4, elbow[1], elbow[2] + 4]], 1.4, TWIG);
    for (const spread of [-1, 0, 1]) {
      f.limb([hand, [hand[0] + spread * 3.2, hand[1] + 4.5, hand[2] - 3 + raise * 7 - Math.abs(spread)]], 1.5, '#5d4230');
    }
  }

  // Torn red scarf
  const neck = head[2] - 7;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    f.flesh([head[0] + Math.sin(a) * 5.8, head[1] - 0.5 + Math.cos(a) * 5.8, neck], 2.3, '#c9404a', '#8e1f2c', '#4c0d18');
  }
  f.limb([[5.5, head[1] + 4, neck], [7, head[1] + 4.5, neck - 6], [6 + wobble, head[1] + 3.5, neck - 12]], 3.6, '#8e1f2c');

  // Ember eyes, coal grin, snapped carrot
  for (const s of [-0.5, 0.5]) {
    f.mark([...head], 6.8, s, -1.8, (c, x, y, facing) => {
      disc(c, x, y, 2.5, '#15151c');
      disc(c, x, y, 2.8, 'rgba(255,120,40,0.4)');
      disc(c, x, y, 1.1 + facing * 0.3, '#ffc05a');
    });
  }
  for (let i = -3; i <= 3; i++) {
    f.mark([...head], 6.8, i * 0.21, 3.2 - i * i * 0.2 + (i % 2 ? 0.9 : 0), (c, x, y) => disc(c, x, y, 1.05, '#15151c'));
  }
  f.limb([[head[0], head[1] + 6.5, head[2] + 0.5], [head[0] + 0.6, head[1] + 11.5, head[2] - 0.4]], 2.8, '#c8662a', { zBias: 2 });

  // A crown of dead twigs
  for (const [a, len] of [[-0.9, 8], [-0.2, 11], [0.6, 9], [2.6, 8]] as const) {
    const x = head[0] + Math.sin(a) * 4;
    const y = head[1] + Math.cos(a) * 2;
    const top = [x + Math.sin(a) * 4, y, head[2] + 5 + len] as const;
    f.limb([[x, y, head[2] + 5], top], 1.5, TWIG);
    f.limb([[(x + top[0]) / 2, y, head[2] + 5 + len * 0.55], [(x + top[0]) / 2 - 3, y, head[2] + 7 + len * 0.7]], 1.1, TWIG);
  }
  f.draw(ctx);
}

export const ENEMY_ART: Record<string, EnemyArt> = {
  ...CRYPT_ENEMY_ART,
  wolf: {
    width: 98,
    height: 84,
    footX: 49,
    footY: 58,
    frames: { idle: 6, move: 10, wind: 4, strike: 5 },
    stride: 1.7,
    turnRate: 13,
    lunge: 14,
    middle: 18,
    shadow: 1.15,
    draw: drawWolf,
  },
  snowman: {
    width: 100,
    height: 116,
    footX: 50,
    footY: 94,
    frames: { idle: 6, move: 10, wind: 5, strike: 6 },
    stride: 1.1,
    turnRate: 6,
    lunge: 5,
    middle: 32,
    shadow: 1.3,
    draw: drawSnowman,
  },
};
