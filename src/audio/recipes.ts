import type { Layer, Recipe } from './synth';

const sound = (gain: number, ...layers: Layer[]): Recipe => ({ gain, layers });
const tone = (hz: number, to: number, vol: number, seconds: number, more: Partial<Layer> = {}): Layer => ({ wave: 'sine', hz: [hz, to], vol, for: seconds, ...more });
const hiss = (vol: number, seconds: number, more: Partial<Layer> = {}): Layer => ({ wave: 'noise', vol, for: seconds, ...more });
/** A struck bell: a note and the slightly sour overtones that make it metal. */
const bell = (hz: number, vol: number, seconds: number, at = 0): Layer[] => [
  tone(hz, hz, vol, seconds, { at }),
  tone(hz * 2.76, hz * 2.76, vol * 0.45, seconds * 0.6, { at }),
  tone(hz * 5.4, hz * 5.4, vol * 0.2, seconds * 0.3, { at }),
];

/**
 * A boot pressing into snow: a low, soft push, and the snow giving way under it. Nothing in it
 * may start suddenly or ring, or it turns into a tap on something hard. `n` makes each differ.
 */
const snowStep = (n: number): Recipe => ({
  seed: n,
  gain: 0.055,
  layers: [
    hiss(1, 0.2, { low: [620 - n * 40, 240], attack: 0.03, fade: 4 }),
    hiss(0.3, 0.13 + n * 0.01, { at: 0.015, band: [900 + n * 90, 620], air: 0.95, attack: 0.025, fade: 4 }),
    hiss(0.22, 0.12, { at: 0.07 + n * 0.008, band: [1250 - n * 110, 800], air: 0.95, attack: 0.03, fade: 4 }),
  ],
});
/** A boot on flagstones: firmer, but still leather and not a hammer. */
const stoneStep = (n: number): Recipe => ({
  seed: n,
  gain: 0.065,
  layers: [hiss(0.8, 0.1, { low: [1100 - n * 90, 420], attack: 0.007, fade: 6 }), tone(125 - n * 6, 80, 0.4, 0.09, { attack: 0.008 })],
});

/**
 * Placeholder sounds, described rather than recorded. To use a real recording instead,
 * add it to SOUND_FILES in Sounds.ts under the same name.
 */
export const RECIPES = {
  // Spells
  shard: sound(0.2, hiss(0.7, 0.16, { band: [2600, 5200], fade: 6 }), tone(1500, 2300, 0.22, 0.12)),
  shardHit: sound(0.26, hiss(0.6, 0.12, { band: [4200, 2200], fade: 9 }), ...bell(2350, 0.22, 0.16)),
  nova: sound(0.5, hiss(1, 0.7, { band: [900, 4200], attack: 0.02 }), tone(170, 52, 0.9, 0.5), ...bell(1320, 0.12, 0.6, 0.04), ...bell(1760, 0.1, 0.6, 0.1)),
  blizzard: sound(0.42, hiss(1, 4.3, { band: [520, 900], attack: 0.5, fade: 1.2, swell: [5, 0.5] }), hiss(0.5, 4.2, { band: [2400, 3600], attack: 0.4, fade: 1.2, swell: [9, 0.7] }), tone(90, 60, 0.35, 1)),
  shatter: sound(0.55, hiss(0.9, 0.35, { band: [5200, 1500], fade: 7 }), ...bell(2100, 0.25, 0.4), ...bell(2900, 0.2, 0.35, 0.03), ...bell(3700, 0.15, 0.3, 0.07), tone(140, 45, 0.8, 0.3)),
  freeze: sound(0.24, hiss(0.4, 0.25, { band: [3000, 6000], fade: 4 }), ...bell(1900, 0.2, 0.35), ...bell(2500, 0.14, 0.3, 0.05)),
  noMana: sound(0.2, tone(210, 150, 0.6, 0.16, { wave: 'tri' })),
  notReady: sound(0.12, tone(320, 300, 0.5, 0.07, { wave: 'tri' })),

  // The witch
  hurt: sound(0.42, hiss(0.7, 0.16, { low: [1400, 400], fade: 7 }), tone(260, 120, 0.8, 0.18, { wave: 'tri' })),
  fall: sound(0.6, tone(220, 55, 0.8, 1.5, { wave: 'tri', fade: 3 }), hiss(0.5, 1.2, { low: [900, 120], fade: 3 }), ...bell(147, 0.5, 2.4, 0.25)),
  rise: sound(0.4, ...bell(392, 0.4, 1.2), ...bell(523, 0.4, 1.2, 0.14), ...bell(659, 0.4, 1.5, 0.28)),
  levelUp: sound(0.55, ...bell(392, 0.4, 0.9), ...bell(523, 0.4, 0.9, 0.11), ...bell(659, 0.4, 0.9, 0.22), ...bell(784, 0.5, 1.8, 0.33), hiss(0.16, 1.1, { band: [3000, 7000], attack: 0.3 })),
  frostbite: sound(0.3, hiss(0.6, 0.3, { band: [5000, 2600], fade: 5 }), tone(900, 500, 0.2, 0.2)),
  stepSnow1: snowStep(0),
  stepSnow2: snowStep(1),
  stepSnow3: snowStep(2),
  stepStone1: stoneStep(0),
  stepStone2: stoneStep(1),
  stepStone3: stoneStep(2),

  // Enemies
  thud: sound(0.2, hiss(0.7, 0.09, { low: [1800, 500], fade: 8 }), tone(190, 90, 0.7, 0.1)),
  howl: sound(0.34, tone(330, 560, 0.6, 0.5, { wave: 'tri', attack: 0.1, fade: 0.3, wobble: [5, 0.25], low: [1500, 1900] }), tone(560, 360, 0.6, 0.7, { wave: 'tri', at: 0.49, fade: 3, wobble: [5.5, 0.35], low: [1900, 900] })),
  bite: sound(0.26, tone(170, 90, 0.8, 0.16, { wave: 'saw', low: [1100, 500] }), hiss(0.5, 0.05, { at: 0.07, band: [2400, 1500] })),
  grumble: sound(0.36, tone(84, 62, 1, 0.6, { wave: 'saw', low: [420, 260], attack: 0.06, fade: 2, wobble: [11, 1.2] }), hiss(0.2, 0.5, { low: [600, 300] })),
  thump: sound(0.4, tone(120, 45, 1, 0.22), hiss(0.6, 0.18, { low: [900, 300] })),
  moan: sound(0.34, tone(150, 108, 0.9, 0.8, { wave: 'saw', low: [900, 420], attack: 0.1, fade: 2, wobble: [6, 0.6] }), hiss(0.16, 0.7, { band: [700, 450], attack: 0.1 })),
  claw: sound(0.22, hiss(0.9, 0.13, { band: [1300, 3000], attack: 0.02, fade: 5 })),
  cackle: sound(0.22, ...[0, 0.09, 0.18, 0.26].map((at, i) => tone(760 - i * 70, 560 - i * 60, 0.6, 0.08, { wave: 'square', at, low: [2400, 1500] }))),
  sing: sound(0.3, tone(587, 587, 0.5, 0.6, { wave: 'tri', attack: 0.06, fade: 2.5, wobble: [6, 0.3] }), tone(622, 616, 0.5, 0.6, { wave: 'tri', attack: 0.06, fade: 2.5, wobble: [5.2, 0.4] }), tone(880, 870, 0.2, 0.5, { attack: 0.08 })),
  dieWolf: sound(0.3, tone(620, 240, 0.7, 0.32, { wave: 'tri', wobble: [14, 0.5], fade: 4 }), hiss(0.4, 0.2, { low: [1600, 400] })),
  dieSnow: sound(0.42, hiss(1, 0.45, { low: [1500, 260], fade: 5 }), tone(110, 40, 0.8, 0.3)),
  dieGhoul: sound(0.34, tone(170, 62, 0.8, 0.55, { wave: 'saw', low: [1000, 260], fade: 3.5 }), hiss(0.4, 0.3, { low: [1300, 400] })),
  dieCaroler: sound(0.32, tone(587, 190, 0.5, 0.8, { wave: 'tri', wobble: [8, 0.8], fade: 3.5 }), tone(622, 170, 0.5, 0.8, { wave: 'tri', wobble: [7, 0.9], fade: 3.5 })),
  dieImp: sound(0.24, tone(900, 380, 0.6, 0.16, { wave: 'square', low: [2600, 900] }), hiss(0.5, 0.2, { band: [2600, 900] })),
  coalHit: sound(0.28, hiss(0.9, 0.22, { low: [2200, 400], fade: 6 }), tone(150, 70, 0.6, 0.14)),
  blast: sound(0.6, hiss(1, 0.6, { low: [2600, 160], fade: 5 }), tone(105, 34, 1, 0.5)),
  summon: sound(0.34, hiss(0.8, 0.5, { band: [300, 1400], attack: 0.15, fade: 3 }), tone(70, 130, 0.6, 0.4)),

  // The Coal Bishop
  toll: sound(0.75, ...bell(98, 1, 3.4), ...bell(147, 0.4, 2.6), hiss(0.2, 1.5, { low: [500, 120] })),
  charge: sound(0.32, hiss(0.8, 0.7, { band: [260, 1100], attack: 0.45, fade: 1 }), tone(62, 124, 0.5, 0.7, { wave: 'saw', low: [500, 900], attack: 0.4, fade: 1 })),
  coalThrow: sound(0.42, hiss(1, 0.4, { low: [3000, 420], fade: 5 }), tone(200, 80, 0.5, 0.25)),
  slam: sound(0.65, tone(92, 32, 1, 0.5), hiss(0.8, 0.3, { low: [1600, 200], fade: 6 })),
  fireWave: sound(0.55, hiss(1, 1.5, { low: [1700, 320], attack: 0.1, fade: 3 }), tone(70, 44, 0.6, 0.9)),
  rage: sound(0.7, tone(78, 58, 1, 1.3, { wave: 'saw', low: [900, 300], attack: 0.08, fade: 2, wobble: [9, 1.4] }), hiss(0.6, 1.2, { low: [2200, 260], fade: 3 }), ...bell(98, 0.5, 2)),
  bishopDown: sound(0.8, tone(90, 28, 1, 2.2, { fade: 3 }), hiss(0.7, 2, { low: [2600, 120], fade: 3 }), ...bell(196, 0.4, 3, 0.9), ...bell(294, 0.35, 3, 1.5), ...bell(392, 0.4, 3.2, 2.1)),

  // Finds and places
  paper: sound(0.22, ...[0, 0.08, 0.15, 0.27, 0.36].map((at, i) => hiss(0.5 + (i % 2) * 0.4, 0.09, { at, band: [3200 + i * 260, 2300], fade: 5 }))),
  openCommon: sound(0.24, ...bell(660, 0.4, 0.3)),
  openMagic: sound(0.28, ...bell(660, 0.4, 0.5), ...bell(880, 0.4, 0.6, 0.08)),
  openRare: sound(0.38, ...bell(660, 0.4, 0.6), ...bell(880, 0.4, 0.7, 0.08), ...bell(1108, 0.45, 1.1, 0.16)),
  openLegendary: sound(0.5, ...bell(440, 0.4, 1.2), ...bell(660, 0.4, 1.2, 0.09), ...bell(880, 0.4, 1.2, 0.18), ...bell(1318, 0.5, 2, 0.28), hiss(0.14, 1.4, { band: [3500, 8000], attack: 0.3 })),
  coins: sound(0.2, ...bell(1900, 0.4, 0.14), ...bell(2400, 0.4, 0.2, 0.05)),
  pickup: sound(0.22, hiss(0.5, 0.1, { band: [1300, 2100] }), tone(420, 560, 0.4, 0.1, { wave: 'tri' })),
  bag: sound(0.18, hiss(0.8, 0.16, { band: [800, 1300], attack: 0.03 })),
  click: sound(0.14, tone(540, 430, 0.6, 0.05, { wave: 'tri' })),
  deny: sound(0.2, tone(190, 170, 0.5, 0.09, { wave: 'tri' }), tone(160, 140, 0.5, 0.12, { wave: 'tri', at: 0.1 })),
  ignite: sound(0.5, hiss(0.9, 0.8, { low: [400, 2400], attack: 0.1, fade: 3 }), ...bell(523, 0.25, 1.4, 0.15), ...bell(784, 0.25, 1.6, 0.3)),
  travel: sound(0.4, hiss(0.6, 0.8, { band: [700, 3000], attack: 0.25, fade: 2.5 }), ...bell(784, 0.2, 1, 0.1)),
  stairs: sound(0.3, ...[0, 0.17, 0.34].flatMap((at) => [hiss(0.7, 0.08, { at, band: [1300, 600], fade: 7 }), tone(130, 80, 0.6, 0.09, { at })])),

  // Always there
  // Neither may fade so far that it seems to stop and start again. The wind must not be even
  // either: noise that never changes sounds like a fan. So its pitch drifts with every gust, the
  // gusts are long and of different lengths, and no two line up. It's faint, with no rumble.
  wind: {
    gain: 0.036,
    loop: true,
    layers: [
      { wave: 'noise', vol: 0.5, for: 33, fade: 0, attack: 0.01, band: [300, 300], swell: [2, 0.3, 0.35], drift: 9, air: 0.16 },
      { wave: 'noise', vol: 0.5, for: 33, fade: 0, attack: 0.01, band: [420, 420], swell: [3, 0.45, 0.85], drift: 12, air: 0.13 },
      { wave: 'noise', vol: 0.26, for: 33, fade: 0, attack: 0.01, band: [640, 640], swell: [4, 0.75, 0.15], drift: 10, air: 0.08 },
      { wave: 'noise', vol: 0.05, for: 33, fade: 0, attack: 0.01, band: [1500, 1500], swell: [5, 0.85, 0.6], drift: 5 },
    ],
  },
  drone: {
    gain: 0.15,
    loop: true,
    layers: [
      { wave: 'saw', hz: [49, 49], vol: 0.75, for: 25, fade: 0, attack: 0.01, low: [170, 170], swell: [3, 0.25] },
      { wave: 'saw', hz: [49.4, 49.4], vol: 0.2, for: 25, fade: 0, attack: 0.01, low: [150, 150] },
      { wave: 'noise', vol: 0.4, for: 25, fade: 0, attack: 0.01, band: [210, 210], swell: [4, 0.6, 0.4] },
    ],
  },
} satisfies Record<string, Recipe>;
