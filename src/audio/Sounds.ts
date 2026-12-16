import { RECIPES } from './recipes';
import { render, type Recipe } from './synth';

export type SoundName = keyof typeof RECIPES;

/** Real recordings that take the place of a made-up sound, e.g. `howl: '/sounds/howl.ogg'`. */
const SOUND_FILES: Partial<Record<SoundName, string>> = {};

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
}

/**
 * Plays every sound in the game. Browsers only allow sound after a click or key press, so it
 * wakes up on the first one; until then, playing does nothing.
 */
class Sounds {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private readonly buffers = new Map<SoundName, AudioBuffer>();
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

  play(name: SoundName, { pan = 0, gain = 1, rate = 1 }: PlayOptions = {}): void {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running' || this.level <= 0 || this.voices >= MAX_VOICES) return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -1) < APART) return;
    this.lastPlayed.set(name, now);

    const source = ctx.createBufferSource();
    source.buffer = this.buffer(name);
    // No two footsteps are quite alike.
    source.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    const volume = ctx.createGain();
    volume.gain.value = RECIPES[name].gain * gain;
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    source.connect(volume).connect(side).connect(this.master);
    this.voices++;
    source.onended = () => {
      this.voices--;
      side.disconnect();
    };
    source.start();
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
    this.ambience(this.background);
    this.prepare();
  }

  /** Make the rest a little at a time, so nothing stutters the first time it's heard. */
  private prepare(): void {
    const names = Object.keys(RECIPES) as SoundName[];
    for (const [name, url] of Object.entries(SOUND_FILES) as [SoundName, string][]) void this.fetch(name, url);
    const next = () => {
      const name = names.pop();
      if (!name) return;
      this.buffer(name);
      setTimeout(next, 25);
    };
    next();
  }

  private async fetch(name: SoundName, url: string): Promise<void> {
    try {
      const data = await (await fetch(url)).arrayBuffer();
      this.buffers.set(name, await this.context!.decodeAudioData(data));
    } catch (e) {
      console.warn(`Could not load the sound ${url}, keeping the placeholder`, e);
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

function readVolume(): number {
  try {
    const v = parseFloat(window.localStorage.getItem(VOLUME_KEY) ?? '');
    return v >= 0 && v <= 1 ? v : 0.7;
  } catch {
    return 0.7;
  }
}

export const sounds = new Sounds();
