import { describe, expect, it } from 'vitest';
import { SOUND_FILES } from '../src/audio/Sounds';
import credits from '../public/sounds/CREDITS.md?raw';
import { creditLines, needsCredit, SOUND_CREDITS } from '../src/credits';
import { RECIPES } from '../src/audio/recipes';
import { render, type Recipe } from '../src/audio/synth';

const RATE = 16000;

describe('sounds', () => {
  for (const [name, recipe] of Object.entries(RECIPES) as [string, Recipe][]) {
    it(`${name} is clean: audible, never too loud, and without a click at either end`, () => {
      const s = render(recipe, RATE);
      let peak = 0;
      let sum = 0;
      for (const v of s) {
        expect(Number.isFinite(v)).toBe(true);
        peak = Math.max(peak, Math.abs(v));
        sum += v * v;
      }
      expect(peak).toBeGreaterThan(0.5);
      // A loop's seam may add up to a little more.
      expect(peak).toBeLessThanOrEqual(recipe.loop ? 1.3 : 1);
      expect(Math.sqrt(sum / s.length)).toBeGreaterThan(0.01);
      if (recipe.loop) {
        // Going round is no bigger a jump than any other step.
        let biggest = 0;
        for (let i = 1; i < s.length; i++) biggest = Math.max(biggest, Math.abs(s[i] - s[i - 1]));
        expect(Math.abs(s[0] - s[s.length - 1])).toBeLessThanOrEqual(biggest);
        // It never fades so far that it seems to stop: that reads as a broken sound.
        const span = Math.round(s.length / 96);
        const loudness: number[] = [];
        for (let from = 0; from + span <= s.length; from += span) {
          let power = 0;
          for (let i = from; i < from + span; i++) power += s[i] ** 2;
          loudness.push(Math.sqrt(power / span));
        }
        const usual = loudness.reduce((x, y) => x + y, 0) / loudness.length;
        expect(Math.min(...loudness)).toBeGreaterThan(usual * 0.6);
      } else {
        expect(Math.abs(s[0])).toBeLessThan(0.1);
        expect(Math.abs(s[s.length - 1])).toBeLessThan(0.02);
      }
    });
  }
});

describe('recordings', () => {
  const files = Object.keys(import.meta.glob('../public/sounds/*.mp3')).map((f) => f.split('/').pop());
  for (const [name, takes] of Object.entries(SOUND_FILES)) {
    for (const { file, from = 0, to } of takes ?? []) {
      it(`${name}: ${file} is there, credited, and cut the right way round`, () => {
        expect(files).toContain(file);
        expect(credits).toContain(`| ${file} |`);
        if (to !== undefined) expect(to).toBeGreaterThan(from);
      });
    }
  }
});

describe('credits', () => {
  it('name every recording the game plays, with a link for each one that needs a credit', () => {
    const files = Object.values(SOUND_FILES).flatMap((t) => (t ?? []).map((r) => r.file));
    for (const f of files) expect(SOUND_CREDITS.map((c) => c.file)).toContain(f);
    for (const c of SOUND_CREDITS.filter(needsCredit)) {
      expect(c.author).not.toBe('');
      expect(c.link).toMatch(/^https:\/\/freesound\.org\/s\/\d+\/$/);
    }
    expect(creditLines().join('\n')).toContain(SOUND_CREDITS.filter(needsCredit)[0].author);
  });
});
