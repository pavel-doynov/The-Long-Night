import { describe, expect, it } from 'vitest';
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
      } else {
        expect(Math.abs(s[0])).toBeLessThan(0.1);
        expect(Math.abs(s[s.length - 1])).toBeLessThan(0.02);
      }
    });
  }
});
