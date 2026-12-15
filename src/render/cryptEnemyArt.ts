import type { Ctx } from './canvas';
import type { EnemyAnim, EnemyArt } from './enemyArt';
import { disc, Figure, spike, type P3 } from './figure';

const TAU = Math.PI * 2;
const ease = (t: number) => t * t * (3 - 2 * t);
/** How far through raising a weapon, and through bringing it down, a frame is. */
const swing = (anim: EnemyAnim, t: number) => ({
  raise: anim === 'wind' ? ease(Math.min(1, t * 1.15)) : anim === 'strike' ? 1 - ease(Math.min(1, t * 3)) : 0,
  slam: anim === 'strike' ? ease(Math.min(1, t * 3)) * (1 - ease(Math.max(0, (t - 0.55) / 0.45))) : 0,
});

// ---------------------------------------------------------------------------------------------
// Frost Ghoul: a starved, hunched thing in a torn shroud, knuckles near the floor

const SKIN = ['#bcd6df', '#7398ab', '#31495a'] as const;
const SHROUD = ['#5d6c80', '#39465a', '#1a2233'] as const;

function drawGhoul(ctx: Ctx, yaw: number, anim: EnemyAnim, t: number): void {
  ctx.scale(1.22, 1.22);
  const f = new Figure(yaw, 0.42, '#0f1726');
  const phase = t * TAU;
  const run = anim === 'move' ? 1 : 0;
  const { raise, slam } = swing(anim, t);
  const breath = anim === 'idle' ? Math.sin(phase) * 0.6 : 0;
  const lope = Math.abs(Math.sin(phase)) * 2.2 * run;
  const lean = raise * -3 + slam * 5 + run * 1.5;

  for (const s of [-1, 1]) {
    const step = Math.sin(phase + (s > 0 ? 0 : Math.PI)) * 7 * run;
    const lift = Math.max(0, Math.cos(phase + (s > 0 ? 0 : Math.PI))) * 4 * run;
    f.limb([[s * 3.6, 0, 15 + lope], [s * 4.6, 3.5 + step * 0.5, 8.5 + lift], [s * 4, step, 1.8 + lift]], 3.2, '#5d8194');
    f.limb([[s * 4, step, 1.6 + lift], [s * 4.4, step + 4, 1.3 + lift]], 2.8, '#7398ab');
  }
  // Shroud hanging from the hips in strips
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.3;
    const drop = 5 + ((i * 7) % 5);
    const sway = Math.sin(phase + i) * (0.8 + run * 1.6);
    f.limb([[Math.sin(a) * 5.4, Math.cos(a) * 4.6, 17 + lope], [Math.sin(a) * 7 + sway, Math.cos(a) * 6 - run * 2, 17 + lope - drop]], 4, i % 2 ? SHROUD[1] : '#46556b');
  }
  // Bent back, up to the shoulders
  for (let i = 0; i <= 7; i++) {
    const k = i / 7;
    f.flesh([0, k * (6 + lean), 16 + lope + breath * k + k * 11 - slam * k * 5], 6 + Math.sin(k * Math.PI) * 0.9 + k * 1.3, ...SHROUD);
  }
  const shoulderF = 6 + lean;
  const shoulderH = 27 + lope + breath - slam * 5;
  // Knobs of the spine, with ice grown through them
  for (let i = 0; i < 4; i++) {
    const k = 0.2 + i * 0.25;
    const a = f.at([0, k * shoulderF - 3.5, 16 + lope + k * 11 + 5.5]);
    f.add({ z: a[2] + 2, fill: (c) => spike(c, [a[0] - 1.8, a[1] + 1], [a[0] + 1.8, a[1] + 1], [a[0] - Math.cos(yaw) * 2.5, a[1] - 5 - i], '#a8dcf2') });
  }
  // Arms: far too long
  for (const s of [-1, 1]) {
    const sw = Math.sin(phase + (s > 0 ? Math.PI : 0)) * 5 * run;
    const elbow: P3 = [s * (9 + raise * 2 - slam * 2), shoulderF + 3 + sw * 0.5 + slam * 6, shoulderH - 7 + raise * 15 - slam * 2];
    const hand: P3 = [s * (8 - slam * 5), shoulderF + 6 + sw + raise * -1 + slam * 11, 7 + lope * 0.5 + raise * 33 + slam * 2];
    f.limb([[s * 6.2, shoulderF, shoulderH], elbow, hand], 2.8, '#7a9fb2');
    for (const c of [-1, 0, 1]) f.limb([hand, [hand[0] + c * 2, hand[1] + 3.6, hand[2] - 2.8 + raise * 6]], 1.3, '#dcebf2');
  }
  // Head thrust forward, jaw hanging
  const head: P3 = [0, shoulderF + 6.5 + slam * 2, shoulderH + 2.5 + raise * 2];
  f.flesh([0, shoulderF + 3.5, shoulderH + 0.8], 3.6, ...SKIN);
  f.ball(head, 5.4, ...SKIN);
  f.ball([0, head[1] + 2.6, head[2] - 3.2 - (raise + slam) * 1.4], 3.1, SKIN[1], '#557b8e', SKIN[2]);
  f.mark(head, 4.9, 0, 2.2 + (raise + slam) * 0.8, (c, x, y, facing) => {
    c.fillStyle = '#0a0f18';
    c.beginPath();
    c.ellipse(x, y, 2.1 * facing, 1.5 + (raise + slam) * 1.2, 0, 0, TAU);
    c.fill();
  });
  for (const s of [-0.5, 0.5]) {
    f.mark(head, 4.8, s, -1.4, (c, x, y) => {
      disc(c, x, y, 1.9, '#0c1420');
      disc(c, x, y, 2.4, 'rgba(120,255,220,0.35)');
      disc(c, x, y, 0.95, '#c8fff0');
    });
  }
  // A few strands of frozen hair
  for (const s of [-1, 0, 1]) f.limb([[s * 2.5, head[1] - 1.5, head[2] + 4.6], [s * 4, head[1] - 5, head[2] - 1]], 1.2, '#cfe2ea', { outline: false });
  f.draw(ctx);
}

// ---------------------------------------------------------------------------------------------
// Possessed Caroler: still in their Christmas best, drifting, mouth wide open

const COAT = ['#9b3d4c', '#5c1c2a', '#260a14'] as const;
const PALLOR = ['#eef3ea', '#b5c3bd', '#647873'] as const;

function drawCaroler(ctx: Ctx, yaw: number, anim: EnemyAnim, t: number): void {
  ctx.scale(1.25, 1.25);
  const f = new Figure(yaw, 0.4, '#0f1422');
  const phase = t * TAU;
  const { raise, slam } = swing(anim, t);
  const sing = Math.max(raise, slam);
  const float = 3.5 + Math.sin(phase) * 1.2;
  const lean = raise * -2.5 + slam * 3 + (anim === 'move' ? 2 : 0);

  // The hem trails off into nothing
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const w = Math.sin(phase + i * 1.7) * 1.8;
    f.limb([[Math.sin(a) * 7, Math.cos(a) * 7, 8 + float], [Math.sin(a) * 6.5 + w, Math.cos(a) * 6 - 2, float - 1]], 3.4, i % 2 ? '#3c1420' : '#52202c', { outline: false });
  }
  for (let i = 0; i <= 9; i++) {
    const k = i / 9;
    f.flesh([0, lean * k, 9 + float + k * 21], 9.4 - k * 3.2 + Math.sin(k * Math.PI) * 0.6, ...COAT);
  }
  const chest = 30 + float;
  for (const dy of [-11, -5, 1]) f.mark([0, lean * 0.6, chest - 9], 7.4, 0, dy + 2, (c, x, y) => disc(c, x, y, 1.1, '#e0b34c'));
  // Open songbook held in front
  const bookF = 10.5 + lean;
  const bookH = chest - 5 + raise * 2;
  for (const s of [-1, 1]) {
    f.limb([[s * 6, lean, chest - 1], [s * 8, 5 + lean, chest - 7], [s * 4.4, bookF - 1, bookH - 0.5]], 3, '#7a2c3a');
    f.shape([[0, bookF, bookH - 1], [s * 5.6, bookF - 0.5, bookH + 0.5], [s * 5.6, bookF + 1.5, bookH + 6.5], [0, bookF + 1, bookH + 5]], s > 0 ? '#f2ead2' : '#d9cfb4', { zBias: 1 });
  }
  // Scarf
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    f.flesh([Math.sin(a) * 4.8, lean + Math.cos(a) * 4.8, chest + 1.5], 2.1, '#7fb08a', '#3f6e50', '#1c3a2a');
  }
  f.limb([[-4, lean + 3.5, chest + 1], [-5.5, lean + 4.5 + Math.sin(phase), chest - 8]], 3, '#3f6e50');

  const head: P3 = [0, lean + 0.5 - raise * 2, chest + 8 + sing];
  f.ball(head, 5.9, ...PALLOR);
  for (const s of [-0.48, 0.48]) {
    f.mark(head, 5.3, s, -1.2, (c, x, y, facing) => {
      c.fillStyle = '#07090f';
      c.beginPath();
      c.ellipse(x, y, 1.9 * Math.max(0.5, facing), 2.3, 0, 0, TAU);
      c.fill();
      disc(c, x, y + 0.2, 0.7, '#8ff0ff');
    });
  }
  f.mark(head, 5.3, 0, 3 + sing * 0.6, (c, x, y, facing) => {
    const open = 1.5 + sing * 2.2 + Math.sin(phase) * 0.3;
    if (sing > 0.2) disc(c, x, y, open + 3, `rgba(130,235,255,${(0.35 * sing).toFixed(2)})`);
    c.fillStyle = '#07090f';
    c.beginPath();
    c.ellipse(x, y, (1.2 + sing * 0.9) * Math.max(0.5, facing), open, 0, 0, TAU);
    c.fill();
  });
  // Top hat with a sprig of holly
  const [hx, hy, hz] = f.at([0, head[1] - 0.8, head[2] + 4.4]);
  f.add({
    z: hz + 6,
    fill: (c) => {
      const oval = (y: number, rx: number, ry: number, color: string) => {
        c.fillStyle = color;
        c.beginPath();
        c.ellipse(hx, y, rx, ry, 0, 0, TAU);
        c.fill();
      };
      oval(hy + 0.8, 9.6, 3.6, '#0a0d16');
      oval(hy, 9, 3.2, '#262c3c');
      for (let i = 0; i <= 10; i++) oval(hy - i * 1.05, 5.6 + i * 0.07, 2.2, i < 3 ? '#8e1f2c' : '#1b2130');
      oval(hy - 10.6, 6.3, 2.3, '#30384c');
      disc(c, hx + 4.2, hy - 2, 1.2, '#c9303c');
      disc(c, hx + 2.6, hy - 3, 1.5, '#3c7a4a');
    },
  });
  f.draw(ctx);
}

// ---------------------------------------------------------------------------------------------
// Coal Imp: a lump of coal with legs and a grudge

function drawImp(ctx: Ctx, yaw: number, anim: EnemyAnim, t: number): void {
  ctx.scale(1.2, 1.2);
  const f = new Figure(yaw, 0.45, '#0b090d');
  const phase = t * TAU;
  const run = anim === 'move' ? 1 : 0;
  const { raise, slam } = swing(anim, t);
  const hop = Math.abs(Math.sin(phase)) * 3 * run + (anim === 'idle' ? Math.sin(phase) * 0.5 : 0);
  const body: P3 = [0, slam * 4 - raise * 2, 11 + hop];

  for (const s of [-1, 1]) {
    const step = Math.sin(phase + (s > 0 ? 0 : Math.PI)) * 5 * run;
    f.limb([[s * 3.4, 0, 7 + hop], [s * 4, step, 1.4 + Math.max(0, Math.cos(phase + (s > 0 ? 0 : Math.PI))) * 3 * run]], 2, '#2a2428');
    const hand: P3 = [s * (9 - slam * 4), 3 + slam * 8 - step * 0.6, 10 + hop + raise * 10 - slam * 3];
    f.limb([[s * 6, body[1], 12 + hop], hand], 1.9, '#2a2428');
    f.ball(hand, 1.7, '#ffb45a', '#c94a1c', '#4a1408');
  }
  f.ball(body, 8, '#6a5f66', '#312b30', '#100d11');
  f.ball([3.4, body[1] - 2.5, 15 + hop], 4.2, '#5d5359', '#2a2529', '#0f0c10');
  f.ball([-4, body[1] - 1, 9 + hop], 4, '#5d5359', '#2a2529', '#0f0c10');
  // Glowing cracks
  for (const [a, dy] of [[0.9, 2], [-1.1, 3], [2.4, -1], [3.7, 1.5], [5, -2]] as const) {
    f.mark(body, 7.7, a, dy, (c, x, y, facing) => {
      c.lineCap = 'round';
      for (const [w, col] of [[2.4, 'rgba(255,110,30,0.4)'], [1, '#ffcf6a']] as const) {
        c.strokeStyle = col;
        c.lineWidth = w * Math.max(0.4, facing);
        c.beginPath();
        c.moveTo(x - 1.5, y - 2.6);
        c.lineTo(x + 0.7, y - 0.4);
        c.lineTo(x - 0.5, y + 2.6);
        c.stroke();
      }
    });
  }
  for (const s of [-0.42, 0.42]) {
    f.mark(body, 7.6, s, -1.8, (c, x, y) => {
      disc(c, x, y, 2.6, 'rgba(255,150,40,0.45)');
      disc(c, x, y, 1.5, '#fff0a8');
    });
  }
  f.mark(body, 7.6, 0, 2.4, (c, x, y, facing) => {
    c.strokeStyle = '#ffa03c';
    c.lineWidth = 1.3;
    c.beginPath();
    for (let i = -3; i <= 3; i++) c.lineTo(x + i * 1.1 * facing, y + (i % 2 ? 1 : -0.4) - Math.abs(i) * 0.3);
    c.stroke();
  });
  // Horns, and a lick of flame on top
  for (const s of [-1, 1]) f.limb([[s * 4, body[1] + 1, 17 + hop], [s * 6, body[1] + 1.5, 21.5 + hop]], 1.9, '#463c42');
  const top = f.at([0, body[1] - 1, 18 + hop]);
  f.add({
    z: top[2] + 4,
    fill: (c) => {
      const flick = Math.sin(phase * 2) * 1.6;
      spike(c, [top[0] - 3.4, top[1] + 1], [top[0] + 3.4, top[1] + 1], [top[0] + flick, top[1] - 8], '#ff7a22');
      spike(c, [top[0] - 1.8, top[1] + 1], [top[0] + 1.8, top[1] + 1], [top[0] + flick * 0.6, top[1] - 4.8], '#ffd96a');
    },
  });
  f.draw(ctx);
}

// ---------------------------------------------------------------------------------------------
// The Coal Bishop: vestments over a body of burning coal

const COAL = ['#71666c', '#342d32', '#110e12'] as const;
const VESTMENT = ['#8e2f34', '#4f1419', '#1e0609'] as const;

function drawBishop(ctx: Ctx, yaw: number, anim: EnemyAnim, t: number): void {
  ctx.scale(1.75, 1.75);
  const f = new Figure(yaw, 0.4, '#09070b');
  const phase = t * TAU;
  const { raise, slam } = swing(anim, t);
  const sway = Math.sin(phase) * (anim === 'move' ? 1.4 : 0.6);
  const lean = raise * -4 + slam * 6 + (anim === 'move' ? 1.5 : 0);
  const sink = slam * 3;

  // Robes, gathered at the waist, hem alight
  for (let i = 0; i <= 12; i++) {
    const k = i / 12;
    f.flesh([sway * k * 0.4, lean * k, 6 + k * 30 - sink * k], 14.5 - k * 5.2 + Math.sin(k * Math.PI) * 0.8, ...VESTMENT);
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    f.ball([Math.sin(a) * 13.4, Math.cos(a) * 13.4, 4.2], 2.6, '#ffc46a', '#d9541c', '#571608');
  }
  // Gold stripe down the front
  for (let h = 8; h < 34; h += 3) {
    const k = (h - 6) / 30;
    f.mark([0, lean * k, h - sink * k], 14.2 - k * 5.2, 0, 0, (c, x, y, facing) => {
      c.fillStyle = '#d8a93f';
      c.fillRect(x - 1.7 * facing, y - 2, 3.4 * facing, 3.4);
    });
  }
  // Chest and shoulders of raw coal
  const chest: P3 = [sway * 0.4, lean, 38 - sink];
  f.ball(chest, 10, ...COAL);
  for (const s of [-1, 1]) {
    f.ball([s * 9, lean - 1, 42 - sink], 6.2, ...COAL);
    f.ball([s * 7, lean - 4, 46 - sink], 4, ...COAL);
  }
  for (const [a, dy] of [[0.55, 1], [-0.6, -1], [0, 4], [2.3, 0], [3.4, 2], [4.4, -2]] as const) {
    f.mark(chest, 9.6, a, dy, (c, x, y, facing) => {
      c.lineCap = 'round';
      for (const [w, col] of [[3.4, 'rgba(255,100,25,0.45)'], [1.5, '#ffb347'], [0.7, '#fff1b0']] as const) {
        c.strokeStyle = col;
        c.lineWidth = w * Math.max(0.4, facing);
        c.beginPath();
        c.moveTo(x - 2.5, y - 4);
        c.lineTo(x + 1, y - 1);
        c.lineTo(x - 1, y + 1.5);
        c.lineTo(x + 2, y + 4.5);
        c.stroke();
      }
    });
  }

  // Right hand: the crozier, lifted high and brought down hard
  const grip: P3 = [13 - slam * 5, 6 + lean + slam * 9 - raise * 2, 32 + raise * 14 - slam * 10];
  f.limb([[9.5, lean, 42 - sink], [14, 3 + lean, 37 + raise * 8 - sink], grip], 5, '#5a1a20');
  f.ball(grip, 3.2, ...COAL);
  const tip = raise * -6 + slam * 12;
  const foot: P3 = [grip[0], grip[1] - tip * 0.6, Math.max(1, grip[2] - 32)];
  const neck: P3 = [grip[0], grip[1] + tip, grip[2] + 26];
  f.limb([foot, grip, neck], 2.6, '#c9973a');
  const curl: P3[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * TAU * 0.86;
    const r = 5.4 - i * 0.22;
    curl.push([neck[0], neck[1] + 5 + Math.sin(a) * r, neck[2] + 2 + Math.cos(a) * r]);
  }
  f.limb(curl, 2.4, '#e0b34c');
  f.ball([neck[0], neck[1] + 5, neck[2] + 2], 2.8 + raise * 1.6, '#fff6c0', '#ff9a30', '#a8340c', 2);

  // Left hand: a fistful of fire
  const palm: P3 = [-13 + slam * 4, 7 + lean + raise * 2, 33 + raise * 16 - slam * 6];
  f.limb([[-9.5, lean, 42 - sink], [-14.5, 3 + lean, 36 + raise * 8 - sink], palm], 5, '#5a1a20');
  f.ball(palm, 3.2, ...COAL);
  const fire = f.at([palm[0], palm[1], palm[2] + 3]);
  f.add({
    z: fire[2] + 2,
    fill: (c) => {
      const s = 1 + raise * 0.9;
      const w = Math.sin(phase * 2) * 1.5;
      disc(c, fire[0], fire[1] - 2, 7 * s, 'rgba(255,120,30,0.3)');
      spike(c, [fire[0] - 4 * s, fire[1] + 1], [fire[0] + 4 * s, fire[1] + 1], [fire[0] + w, fire[1] - 13 * s], '#ff7a22');
      spike(c, [fire[0] - 2.2 * s, fire[1] + 1], [fire[0] + 2.2 * s, fire[1] + 1], [fire[0] + w * 0.6, fire[1] - 8 * s], '#ffdf7a');
    },
  });

  // Head, and the mitre with its burning cross
  const head: P3 = [sway * 0.6, lean * 1.25 + 1.5, 53.5 - sink - slam * 2];
  f.ball(head, 7.6, ...COAL);
  for (const s of [-0.45, 0.45]) {
    f.mark(head, 7.2, s, -0.8, (c, x, y) => {
      disc(c, x, y, 3.2, 'rgba(255,130,30,0.5)');
      disc(c, x, y, 1.7, '#fff3b4');
    });
  }
  f.mark(head, 7.2, 0, 3.4, (c, x, y, facing) => {
    c.strokeStyle = '#ff8a2a';
    c.lineWidth = 1.8 + raise * 1.6;
    c.beginPath();
    for (let i = -3; i <= 3; i++) c.lineTo(x + i * 1.3 * facing, y + (i % 2 ? 0.9 : -0.6));
    c.stroke();
  });
  const hatH = head[2] + 4;
  // Full-bodied, so it holds its shape from the side: swelling a little, then coming to a point
  for (let i = 0; i <= 16; i++) {
    const k = i / 16;
    const r = k < 0.35 ? 6.2 + k * 3.4 : 7.4 * Math.pow(1 - (k - 0.35) / 0.65, 0.72) + 0.4;
    f.flesh([head[0], head[1], hatH + k * 23], r, '#a3343a', '#6b1d23', '#2c090d', i * 0.2);
  }
  f.mark([head[0], head[1], hatH + 9], 7.4, 0, 0, (c, x, y, facing) => {
    for (const [w, col] of [[4.2, 'rgba(255,130,40,0.4)'], [2, '#ffc04a'], [0.8, '#fff3c0']] as const) {
      c.strokeStyle = col;
      c.lineWidth = w * Math.max(0.35, facing);
      c.beginPath();
      c.moveTo(x, y - 8);
      c.lineTo(x, y + 6);
      c.moveTo(x - 4 * facing, y - 3);
      c.lineTo(x + 4 * facing, y - 3);
      c.stroke();
    }
  });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    f.flesh([head[0] + Math.sin(a) * 6.6, head[1] + Math.cos(a) * 6.6, hatH], 1.9, '#f0cf7a', '#c9973a', '#6e4c16');
  }
  f.draw(ctx);
}

export const CRYPT_ENEMY_ART: Record<string, EnemyArt> = {
  ghoul: {
    width: 92,
    height: 92,
    footX: 46,
    footY: 72,
    frames: { idle: 6, move: 10, wind: 4, strike: 5 },
    stride: 1.35,
    turnRate: 10,
    lunge: 9,
    middle: 22,
    shadow: 1.1,
    draw: drawGhoul,
  },
  caroler: {
    width: 80,
    height: 104,
    footX: 40,
    footY: 84,
    frames: { idle: 6, move: 6, wind: 5, strike: 5 },
    stride: 1.6,
    turnRate: 8,
    lunge: 3,
    middle: 32,
    shadow: 0.9,
    draw: drawCaroler,
  },
  imp: {
    width: 64,
    height: 62,
    footX: 32,
    footY: 46,
    frames: { idle: 6, move: 8, wind: 3, strike: 4 },
    stride: 0.9,
    turnRate: 14,
    lunge: 9,
    middle: 13,
    shadow: 0.75,
    light: { color: 0xff9a55, radius: 75, intensity: 0.6 },
    draw: drawImp,
  },
  bishop: {
    width: 170,
    height: 214,
    footX: 85,
    footY: 174,
    frames: { idle: 5, move: 6, wind: 4, strike: 5 },
    stride: 1.7,
    turnRate: 5,
    lunge: 6,
    middle: 62,
    shadow: 2.1,
    res: 1,
    light: { color: 0xffa060, radius: 260, intensity: 0.85 },
    draw: drawBishop,
  },
};
