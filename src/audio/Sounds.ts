import { RECIPES } from './recipes';
import { render, type Recipe } from './synth';

export type SoundName = keyof typeof RECIPES;

/**
 * A real recording in place of a made-up sound: the file in `public/sounds`, how loud it plays (in
 * decibels; 0 is as recorded), and which part of it to play, in seconds.
 */
export interface Recording {
  file: string;
  db: number;
  from?: number;
  to?: number;
  /** Played faster (above 1) or slower and deeper (below 1). */
  rate?: number;
  /** Seconds to fade in and out, when the part chosen doesn't start or end in silence. */
  fade?: [number, number];
  /** Keep only what's between these pitches (Hz): drops a close microphone's rumble, and the hiss of somewhere else. */
  band?: [number, number];
}

/** Kept well under the fight: a death shouldn't be louder than the hit that caused it. */
const BODY_FALL: readonly Recording[] = [
  { file: 'fall-669674.mp3', db: 4, from: 0.4 },
  { file: 'fall-372225.mp3', db: -10, from: 0.04 },
];

/**
 * Real recordings that take the place of made-up sounds. When a sound has several, they take turns
 * at random, never the same one twice in a row. Each is first as loud as the sound it replaces; some
 * are then turned down further by ear. Who made them, and their licences: `public/sounds/CREDITS.md`.
 */
export const SOUND_FILES: Partial<Record<SoundName, readonly Recording[]>> = {
  // Only the tear: unwrapping takes half a second.
  paper: [
    { file: 'paper-141131.mp3', db: -17, from: 1.75, to: 2.5 },
    { file: 'paper-141130.mp3', db: -1, from: 0.89, to: 1.64 },
  ],
  shard: [{ file: 'shard-541479.mp3', db: -14, from: 0.04 }],
  shardHit: [{ file: 'shardHit-138484.mp3', db: -23 }],
  shatter: [{ file: 'shatter-422633.mp3', db: -15, from: 0.26 }],
  nova: [{ file: 'nova-683180.mp3', db: -12 }],
  thud: [{ file: 'thud-167080.mp3', db: -11 }],
  // Dogs, really: a little slower makes them bigger. Only the first snap of each, for a bite, and
  // without the closeness of the microphone, as if heard through the wind.
  bite: [
    { file: 'bite-547368.mp3', db: -8, from: 0.12, to: 0.75, rate: 0.88, band: [220, 3200], fade: [0.01, 0.12] },
    { file: 'bite-547369.mp3', db: -10, from: 0.16, to: 0.72, rate: 0.88, band: [220, 3200], fade: [0.01, 0.12] },
  ],
  // Only the howl, not the place it was recorded in, softened by the wind.
  howl: [{ file: 'howl-753896.mp3', db: 4, from: 0.45, to: 2.1, band: [260, 2600], fade: [0.15, 0.5] }],
  dieGhoul: BODY_FALL,
  dieWolf: BODY_FALL,
  coins: [{ file: 'coins-163451.mp3', db: -7 }],
  hurt: [{ file: 'hurt-378059.mp3', db: 0, from: 0.03, to: 0.6 }],
  blast: [{ file: 'blast-431174.mp3', db: -7, to: 0.75 }],
  moan: [{ file: 'moan-398254.mp3', db: -10 }],
  dieCaroler: [{ file: 'dieCaroler-848208.mp3', db: -6, from: 0.14, to: 1.4 }],
  levelUp: [{ file: 'levelUp-482618.mp3', db: 2 }],
  dieSnow: [{ file: 'dieSnow-450848.mp3', db: -12 }],
  ignite: [{ file: 'ignite-539972.mp3', db: -8 }],
};
/** How a place sounds: how long its echo rings, how much of it is heard close by, and how dark it is. */
export type Space = 'outdoors' | 'crypt';
const SPACES: Record<Space, { seconds: number; wet: number; dark: number }> = {
  // Snow swallows sound: a short, soft echo off the houses and trees.
  outdoors: { seconds: 0.8, wet: 0.09, dark: 2400 },
  crypt: { seconds: 1.7, wet: 0.2, dark: 3200 },
};

/** Fades at the ends of a cut recording, so it doesn't click. */
const CUT_FADE = { in: 0.006, out: 0.04 };

const RATE = 32000;
const VOLUME_KEY = 'the-long-night.volume';
/** The same sound isn't started twice within this many seconds: five hits at once are one sound. */
const APART = 0.045;
const MAX_VOICES = 28;
const FADE = 1.2;

export interface PlayOptions {
  /** -1 left to 1 right. */
  pan?: number;
  gain?: number;
  /** 1 is the normal pitch. */
  rate?: number;
  /**
   * How far away it happened, in tiles. Everything that happens in the world has one, menus don't.
   * Far sounds are duller and carry more of the place's echo, so they sound like part of it.
   */
  distance?: number;
}

/**
 * Plays every sound in the game. Browsers only allow sound after a click or key press, so it
 * wakes up on the first one; until then, playing does nothing.
 */
class Sounds {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private readonly buffers = new Map<SoundName, AudioBuffer>();
  private readonly recorded = new Map<SoundName, { buffer: AudioBuffer; gain: number; rate: number }[]>();
  private echo: { convolver: ConvolverNode; send: GainNode } | null = null;
  private where: Space = 'outdoors';
  private readonly lastTake = new Map<SoundName, number>();
  private readonly lastPlayed = new Map<SoundName, number>();
  private voices = 0;
  private background: SoundName | null = null;
  private playing: { name: SoundName; source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private level = readVolume();

  constructor() {
    if (typeof window === 'undefined') return;
    const wake = () => this.wake();
    for (const type of ['pointerdown', 'mousedown', 'keydown', 'touchend']) window.addEventListener(type, wake, { capture: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.context?.suspend();
      else void this.context?.resume();
    });
  }

  get volume(): number {
    return this.level;
  }

  set volume(v: number) {
    this.level = Math.min(1, Math.max(0, v));
    try {
      window.localStorage.setItem(VOLUME_KEY, String(this.level));
    } catch {
      // Not remembered, then.
    }
    this.master?.gain.setTargetAtTime(this.level, this.context!.currentTime, 0.02);
  }

  play(name: SoundName, { pan = 0, gain = 1, rate = 1, distance }: PlayOptions = {}): void {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running' || this.level <= 0 || this.voices >= MAX_VOICES) return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -1) < APART) return;
    this.lastPlayed.set(name, now);

    const take = this.take(name);
    const source = ctx.createBufferSource();
    source.buffer = take?.buffer ?? this.buffer(name);
    // No two footsteps are quite alike.
    source.playbackRate.value = rate * (take?.rate ?? 1) * (0.95 + Math.random() * 0.1);
    const volume = ctx.createGain();
    volume.gain.value = (take?.gain ?? RECIPES[name].gain) * gain;
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    let out: AudioNode = source.connect(volume);
    const ends: AudioNode[] = [side];
    if (distance !== undefined && this.echo) {
      const dull = ctx.createBiquadFilter();
      dull.type = 'lowpass';
      dull.frequency.value = Math.max(2500, 14000 / (1 + distance / 5));
      dull.Q.value = 0.5;
      out = out.connect(dull);
      const send = ctx.createGain();
      send.gain.value = SPACES[this.where].wet * Math.min(2.5, 0.5 + distance / 8);
      out.connect(send).connect(this.echo.send);
      ends.push(send);
    }
    out.connect(side).connect(this.master);
    this.voices++;
    source.onended = () => {
      this.voices--;
      for (const n of ends) n.disconnect();
    };
    source.start();
  }

  /** Where she is, for the echo. */
  space(where: Space): void {
    if (where === this.where && this.echo) return;
    this.where = where;
    if (this.echo && this.context) this.echo.convolver.buffer = echoOf(this.context, SPACES[where]);
  }

  /** Change what's heard in the background. It fades from one to the next. */
  ambience(name: SoundName | null): void {
    this.background = name;
    const ctx = this.context;
    if (!ctx || this.playing?.name === name) return;
    if (this.playing) {
      const { source, gain } = this.playing;
      gain.gain.setTargetAtTime(0, ctx.currentTime, FADE / 3);
      source.stop(ctx.currentTime + FADE * 2);
      this.playing = null;
    }
    if (!name) return;
    const source = ctx.createBufferSource();
    source.buffer = this.buffer(name);
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(RECIPES[name].gain, ctx.currentTime, FADE / 2);
    source.connect(gain).connect(this.master);
    source.start();
    this.playing = { name, source, gain };
  }

  private wake(): void {
    if (this.context) {
      if (this.context.state === 'suspended' && !document.hidden) void this.context.resume();
      return;
    }
    try {
      this.context = new AudioContext();
    } catch (e) {
      console.warn('No sound on this device', e);
      return;
    }
    this.master = this.context.createGain();
    this.master.gain.value = this.level;
    // Keeps a busy fight from distorting.
    this.master.connect(this.context.createDynamicsCompressor()).connect(this.context.destination);
    // One echo that every sound in the world shares.
    const convolver = this.context.createConvolver();
    // Its own level is set here: the echo carries as much sound as went into it, no more.
    convolver.normalize = false;
    convolver.buffer = echoOf(this.context, SPACES[this.where]);
    const send = this.context.createGain();
    send.connect(convolver).connect(this.master);
    this.echo = { convolver, send };
    this.ambience(this.background);
    this.prepare();
  }

  /** Make the rest a little at a time, so nothing stutters the first time it's heard. */
  private prepare(): void {
    const names = Object.keys(RECIPES) as SoundName[];
    for (const [name, takes] of Object.entries(SOUND_FILES) as [SoundName, Recording[]][]) for (const t of takes) void this.fetch(name, t);
    const next = () => {
      const name = names.pop();
      if (!name) return;
      this.buffer(name);
      setTimeout(next, 25);
    };
    next();
  }

  /** One of a sound's recordings, if any have loaded: a different one from last time. */
  private take(name: SoundName): { buffer: AudioBuffer; gain: number; rate: number } | undefined {
    const takes = this.recorded.get(name);
    if (!takes?.length) return undefined;
    let i = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && i === this.lastTake.get(name)) i = (i + 1) % takes.length;
    this.lastTake.set(name, i);
    return takes[i];
  }

  private async fetch(name: SoundName, { file, db, from = 0, to, rate = 1, fade, band }: Recording): Promise<void> {
    const url = `${import.meta.env.BASE_URL}sounds/${file}`;
    try {
      const whole = await this.context!.decodeAudioData(await (await fetch(url)).arrayBuffer());
      const buffer = await shape(this.context!, whole, { file, db, from, to, rate, fade, band });
      const takes = this.recorded.get(name) ?? [];
      takes.push({ buffer, gain: 10 ** (db / 20), rate });
      this.recorded.set(name, takes);
    } catch (e) {
      console.warn(`Could not load the sound ${url}, keeping the made-up one`, e);
    }
  }

  private buffer(name: SoundName): AudioBuffer {
    let b = this.buffers.get(name);
    if (!b) {
      const samples = render(RECIPES[name] as Recipe, RATE);
      b = this.context!.createBuffer(1, samples.length, RATE);
      b.copyToChannel(samples, 0);
      this.buffers.set(name, b);
    }
    return b;
  }
}

/** What a place's echo sounds like: soft noise dying away, darker as it goes, a little different in each ear. */
function echoOf(ctx: BaseAudioContext, { seconds, dark }: { seconds: number; dark: number }): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.round(seconds * rate);
  const b = ctx.createBuffer(2, length, rate);
  const gap = Math.round(0.012 * rate);
  for (let c = 0; c < 2; c++) {
    const x = b.getChannelData(c);
    let low = 0;
    for (let i = gap; i < length; i++) {
      const t = (i - gap) / rate;
      // Darker as it dies away, as air and snow take the highs first.
      const k = 1 - Math.exp((-2 * Math.PI * dark) / (1 + t * 3) / rate);
      low += k * (Math.random() * 2 - 1 - low);
      x[i] = low * Math.exp((-6.9 * t) / seconds) * Math.min(1, t / 0.01);
    }
    let energy = 0;
    for (const v of x) energy += v * v;
    const k = 1 / Math.sqrt(energy);
    for (let i = 0; i < length; i++) x[i] *= k;
  }
  return b;
}

/** A recording as it's played: only the part chosen, faded in and out so it starts and ends cleanly, and filtered. */
export async function shape(ctx: BaseAudioContext, whole: AudioBuffer, { from = 0, to, fade, band }: Recording): Promise<AudioBuffer> {
  const part = cut(ctx, whole, from, to ?? whole.duration, fade);
  if (!band) return part;
  const off = new OfflineAudioContext(part.numberOfChannels, part.length, part.sampleRate);
  const source = off.createBufferSource();
  source.buffer = part;
  let out: AudioNode = source;
  for (const [type, hz] of [['highpass', band[0]], ['lowpass', band[1]]] as const) {
    const f = off.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = 0.6;
    out = out.connect(f);
  }
  out.connect(off.destination);
  source.start();
  return off.startRendering();
}

function cut(ctx: BaseAudioContext, whole: AudioBuffer, from: number, to: number, fade?: [number, number]): AudioBuffer {
  const rate = whole.sampleRate;
  const start = Math.max(0, Math.round(from * rate));
  const end = Math.min(whole.length, Math.round(to * rate));
  const part = ctx.createBuffer(whole.numberOfChannels, Math.max(1, end - start), rate);
  const fadeIn = Math.round((fade?.[0] ?? (from > 0 ? CUT_FADE.in : 0)) * rate);
  const fadeOut = Math.round((fade?.[1] ?? CUT_FADE.out) * rate);
  for (let c = 0; c < whole.numberOfChannels; c++) {
    const x = whole.getChannelData(c).slice(start, end);
    for (let i = 0; i < Math.min(fadeIn, x.length); i++) x[i] *= i / fadeIn;
    for (let i = 0; i < Math.min(fadeOut, x.length); i++) x[x.length - 1 - i] *= i / fadeOut;
    part.copyToChannel(x, c);
  }
  return part;
}

function readVolume(): number {
  try {
    const v = parseFloat(window.localStorage.getItem(VOLUME_KEY) ?? '');
    return v >= 0 && v <= 1 ? v : 0.7;
  } catch {
    return 0.7;
  }
}

export const sounds = new Sounds();
