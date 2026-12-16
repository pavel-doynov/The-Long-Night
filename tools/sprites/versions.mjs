// Writes public/sprites/versions.json: a fingerprint of every art file. The game asks for each file
// by its fingerprint, so a browser can never pair a new picture with an old list of its frames.
// serve.mjs runs this after every save; run it by hand if you change a file some other way.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPRITES = fileURLToPath(new URL('../../public/sprites/', import.meta.url));

export function fingerprints(dir = SPRITES) {
  const files = readdirSync(dir).filter((f) => f !== 'versions.json').sort();
  return Object.fromEntries(files.map((f) => [f, createHash('sha256').update(readFileSync(join(dir, f))).digest('hex').slice(0, 10)]));
}

export const writeVersions = (dir = SPRITES) => writeFileSync(join(dir, 'versions.json'), JSON.stringify(fingerprints(dir), null, 1) + '\n');

if (process.argv[1] === fileURLToPath(import.meta.url)) writeVersions();
