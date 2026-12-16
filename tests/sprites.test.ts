import { describe, expect, it } from 'vitest';
import { fingerprints } from '../tools/sprites/versions.mjs';
import versions from '../public/sprites/versions.json';

describe('art files', () => {
  it('are listed with the right fingerprints', () => {
    // If this fails, run: node tools/sprites/versions.mjs
    expect(versions).toEqual(fingerprints());
  });
});
