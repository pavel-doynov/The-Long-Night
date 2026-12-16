import { Rng } from '../sim/rng';

/** One voice of a sound. Pairs are values at the start and the end. */
export interface Layer {
  wave: 'sine' | 'tri' | 'saw' | 'square' | 'noise';
  /** Pitch in Hz. Not for noise. */
  hz?: [number, number];
  /** Loudness against the other layers. */
  vol: number;
  /** Seconds until it starts, and how long it lasts. */
  at?: number;
  for: number;
  /** Seconds to swell up to full. */
  attack?: number;
  /** How sharply it dies away: 0 holds until the end, 5 is a natural ring, 12 a click. */
  fade?: number;
  /** Let only lows through, below this many Hz. */
  low?: [number, number];
  /** Let only a narrow band around this many Hz through. */
  band?: [number, number];
  /** Wobble: times per second, and semitones each way. */
  wobble?: [number, number];
  /** Loops: swells this many times over the loop, how deep (0 to 1), and where in a swell it begins (0 to 1). */
  swell?: [times: number, depth: number, from?: number];
  /** With `band`: the band rises and falls by this many semitones along with the swell, as wind does. */
  drift?: number;
  /** With `band`: how airy it is. 0.22 is a soft rush; smaller is thinner, more of a whistle. */
  air?: number;
}

export interface Recipe {
  layers: Layer[];
  /** Loudness in the mix, 0 to 1. */
  gain: number;
  /** Another number gives the same sound made of different noise, for things heard over and over. */
  seed?: number;
  /** Plays round and round without a seam. */
  loop?: boolean;
}

/** Seconds at the end of a loop that melt into its beginning. */
const SEAM = 1;

/** Turn a recipe into samples between -1 and 1. The same recipe always sounds the same. */
export function render(recipe: Recipe, rate: number): Float32Array<ArrayBuffer> {
  const seconds = Math.max(...recipe.layers.map((l) => (l.at ?? 0) + l.for));
  const out = new Float32Array(Math.ceil(seconds * rate));
  recipe.layers.forEach((l, i) => addLayer(out, l, rate, new Rng(101 + i * 977 + (recipe.seed ?? 0) * 7919)));

  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] *= 0.9 / peak;
  if (!recipe.loop) {
    // End on silence, or it clicks.
    const tail = Math.min(out.length, Math.round(rate * 0.008));
    for (let i = 0; i < tail; i++) out[out.length - 1 - i] *= i / tail;
    return out;
  }
  const seam = Math.round(SEAM * rate);
  const looped = out.slice(0, out.length - seam);
  for (let i = 0; i < seam; i++) {
    const t = i / seam;
    looped[i] = looped[i] * Math.sqrt(t) + out[looped.length + i] * Math.sqrt(1 - t);
  }
  return looped;
}

function addLayer(out: Float32Array, l: Layer, rate: number, rng: Rng): void {
  const from = Math.round((l.at ?? 0) * rate);
  const n = Math.min(out.length - from, Math.round(l.for * rate));
  const attack = Math.max(1, (l.attack ?? 0.003) * rate);
  const fade = l.fade ?? 5;
  const slide = (pair: [number, number], t: number) => pair[0] * Math.pow(pair[1] / pair[0], t);
  let phase = 0;
  // State of the filters
  let a = 0;
  let b = 0;
  let lowA = 0;
  let lowB = 0;
  let f = 0;
  const air = l.air ?? 0.22;
  /** Where the swell is: 0 at its quietest, 1 at its fullest. */
  const gust = (t: number) => 0.5 - 0.5 * Math.cos((t * l.swell![0] + (l.swell![2] ?? 0)) * Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    let v: number;
    if (l.wave === 'noise') v = rng.next() * 2 - 1;
    else {
      let hz = slide(l.hz!, t);
      if (l.wobble) hz *= Math.pow(2, (Math.sin((i / rate) * l.wobble[0] * Math.PI * 2) * l.wobble[1]) / 12);
      phase = (phase + hz / rate) % 1;
      v = l.wave === 'sine' ? Math.sin(phase * Math.PI * 2) : l.wave === 'tri' ? 1 - Math.abs(phase * 4 - 2) : l.wave === 'saw' ? phase * 2 - 1 : phase < 0.5 ? 1 : -1;
    }
    if (l.band) {
      // It moves far too slowly to need working out for every sample.
      if (i % 16 === 0) {
        const bend = l.drift && l.swell ? Math.pow(2, ((gust(t) - 0.5) * l.drift) / 12) : 1;
        f = 2 * Math.sin((Math.PI * Math.min(slide(l.band, t) * bend, rate / 7)) / rate);
      }
      a += f * b;
      b += f * (v - a - b * air);
      v = b;
    }
    if (l.low) {
      const k = 1 - Math.exp((-2 * Math.PI * slide(l.low, t)) / rate);
      lowA += (v - lowA) * k;
      lowB += (lowA - lowB) * k;
      v = lowB;
    }
    let loud = Math.min(1, i / attack) * Math.exp(-fade * t);
    if (fade === 0) loud *= Math.min(1, (n - i) / attack);
    if (l.swell) loud *= 1 - l.swell[1] * (1 - gust(t));
    out[from + i] += v * loud * l.vol;
  }
}
