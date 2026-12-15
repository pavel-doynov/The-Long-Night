import Phaser from 'phaser';
import { hash2, noise2, Rng } from '../sim/rng';
import type { LevelMap, TileDef } from '../world/mapLoader';
import { hexToNum, lerpColor, shadeNum } from './canvas';
import { worldToScreen } from './iso';
import { GRAIN_VARIANTS } from './textures';

/** Colour the world fades to past the map edge (matches the camera background). */
export const VOID_COLOR = 0x0b101c;
/** Not a power of two on purpose: those textures wrap at the edges, which bleeds a dark line into the seam. */
const CHUNK = 2000;
/** Chunks overlap by this many px so no seam shows between them when the camera is between pixels. */
const OVERLAP = 4;
const SHADOW = 0x141a2a;

/** True if a decorative tree stands at this out-of-map cell. Shared with the scene so shadows match. */
export function marginTreeAt(map: LevelMap, x: number, y: number): boolean {
  return hash2(x, y, map.width * 131 + 17) < 0.8;
}

/**
 * Paints the static ground (snow, paths, ice, shadows, sparkle) once into a few large render
 * textures. Neighbouring tiles are drawn with soft-edged brushes so they blend instead of
 * showing diamond seams. Outside the map the snow fades into the night.
 */
export function paintGround(scene: Phaser.Scene, map: LevelMap, defs: Record<string, TileDef>, margin: number): void {
  const { width: W, height: H } = map;
  const left = Math.floor(worldToScreen(-margin, H + margin).x) - 64;
  const right = Math.ceil(worldToScreen(W + margin, -margin).x) + 64;
  const top = Math.floor(worldToScreen(-margin, -margin).y) - 48;
  const bottom = Math.ceil(worldToScreen(W + margin, H + margin).y) + 48;

  const chunks: Phaser.GameObjects.RenderTexture[] = [];
  for (let y = top; y < bottom; y += CHUNK - OVERLAP) {
    for (let x = left; x < right; x += CHUNK - OVERLAP) {
      const rt = scene.add
        .renderTexture(x, y, Math.min(CHUNK, right - x), Math.min(CHUNK, bottom - y))
        .setOrigin(0, 0)
        .setDepth(0);
      rt.fill(VOID_COLOR, 1);
      chunks.push(rt);
    }
  }

  // Stamps are queued and then drawn per chunk in one batch: stamping one at a time flushes
  // the GPU batch on every call and takes seconds.
  const queue: { key: string; sx: number; sy: number; reach: number; cfg: Phaser.Types.Textures.StampConfig }[] = [];
  const stamp = (key: string, sx: number, sy: number, reach: number, cfg: Phaser.Types.Textures.StampConfig) => {
    queue.push({ key, sx, sy, reach, cfg: { ...cfg, skipBatch: true } });
  };

  const rng = new Rng(map.variant.length * 31 + 7);
  const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const tileAt = (x: number, y: number) => (inMap(x, y) ? map.tiles[y * W + x] : 'snow');
  const outside = (x: number, y: number) => Math.max(0, -x, -y, x - (W - 1), y - (H - 1));
  const fade = (x: number, y: number) => Math.min(1, outside(x, y) / margin);
  const snow = hexToNum(defs.snow.color);
  const tint = (c: number, x: number, y: number) => lerpColor(c, VOID_COLOR, Math.pow(fade(x, y), 0.8) * 0.92);

  const cells: [number, number][] = [];
  for (let y = -margin; y < H + margin; y++) for (let x = -margin; x < W + margin; x++) cells.push([x, y]);

  // 1. Snow everywhere.
  for (const [x, y] of cells) {
    const c = worldToScreen(x + 0.5, y + 0.5);
    // Broad, gentle changes in tone across many tiles, never from one tile to the next.
    const n = noise2(x / 5, y / 5, 5) * 0.7 + noise2(x / 2.2, y / 2.2, 6) * 0.3;
    // Oversized, so the soft edges overlap enough to fully cover the dark base colour.
    stamp('brush_diamond', c.x, c.y, 90, { tint: tint(lerpColor(0xc6d2e8, 0xeef3fb, n), x, y), scale: 1.5 });
  }

  // 2. Other ground (paths, fields, ice, trampled patches under props), with ragged edges.
  for (const [x, y] of cells) {
    if (!inMap(x, y)) continue;
    const def = defs[tileAt(x, y)];
    const col = hexToNum(def.color);
    if (col === snow) continue;
    const c = worldToScreen(x + 0.5, y + 0.5);
    stamp('brush_diamond', c.x, c.y, 60, { tint: shadeNum(col, rng.range(0.985, 1.01)), scale: 0.98 });
    // Overlapping soft blobs break up the diamond outline into a ragged, worn-in edge.
    for (let k = 0; k < 4; k++) {
      stamp('brush_blob', c.x + rng.range(-22, 22), c.y + rng.range(-11, 11), 50, {
        tint: shadeNum(col, rng.range(0.97, 1.02)),
        alpha: rng.range(0.35, 0.6),
        scaleX: rng.range(0.5, 0.95),
        scaleY: rng.range(0.25, 0.45),
      });
    }
    if (def.pattern === 'furrows') stamp('furrows', c.x, c.y, 40, { tint: 0x7d8597, alpha: 0.55 });
    if (def.pattern === 'ice') {
      for (let k = 0; k < 2; k++) {
        stamp('ice_sheen', c.x + rng.range(-16, 16), c.y + rng.range(-6, 6), 30, { alpha: rng.range(0.25, 0.5), angle: 26.5 });
      }
    }
  }

  // 3. Drifts: long low mounds, bright where they face the moon and cool in their lee.
  for (const [x, y] of cells) {
    if (tileAt(x, y) !== 'snow' || hash2(x, y, 91) > 0.13) continue;
    const c = worldToScreen(x + hash2(x, y, 92), y + hash2(x, y, 93));
    const size = 0.9 + hash2(x, y, 94) * 0.9;
    const a = 1 - fade(x, y);
    stamp('brush_blob', c.x - 9 * size, c.y + 5 * size, 80, { tint: 0x8c9fc6, alpha: 0.3 * a, scaleX: size * 1.15, scaleY: size * 0.42, angle: -12 });
    stamp('brush_blob', c.x + 5 * size, c.y - 3 * size, 80, { tint: 0xffffff, alpha: 0.5 * a, scaleX: size, scaleY: size * 0.34, angle: -12 });
  }

  // 4. Grain over snow and trodden paths, and a few glints.
  for (const [x, y] of cells) {
    const id = tileAt(x, y);
    if (id === 'ice' || id === 'bridge') continue;
    const c = worldToScreen(x + 0.5, y + 0.5);
    const f = fade(x, y);
    stamp(`grain_${rng.int(0, GRAIN_VARIANTS - 1)}`, c.x, c.y, 60, {
      alpha: (hexToNum(defs[id].color) === snow ? 0.5 : 0.2) * (1 - f),
      angle: rng.chance(0.5) ? 180 : 0,
    });
    if (f < 0.5 && rng.chance(0.2)) {
      stamp('dot', c.x + rng.range(-24, 24), c.y + rng.range(-12, 12), 4, { alpha: rng.range(0.5, 0.95), scale: rng.range(0.35, 0.6) });
    }
  }

  // 5. Shadows. The moon is up and to the right, so shadows fall toward +y (down-left on screen).
  const treeShadow = (x: number, y: number, a: number) => {
    const base = worldToScreen(x + 0.5, y + 0.5);
    const cast = worldToScreen(x + 0.6, y + 1.3);
    stamp('brush_blob', cast.x, cast.y, 60, { tint: SHADOW, alpha: 0.4 * a, scaleX: 1.2, scaleY: 0.5 });
    stamp('brush_blob', base.x, base.y, 40, { tint: SHADOW, alpha: 0.45 * a, scaleX: 0.75, scaleY: 0.38 });
  };
  for (const [x, y] of cells) {
    const f = fade(x, y);
    if (inMap(x, y)) {
      const def = defs[tileAt(x, y)];
      if (def.prop === 'tree') treeShadow(x, y, 1);
      else if (def.prop && def.prop !== 'bridge' && def.prop !== 'crypt') {
        const c = worldToScreen(x + 0.5, y + 0.6);
        stamp('brush_blob', c.x, c.y, 40, { tint: SHADOW, alpha: 0.35, scaleX: 0.7, scaleY: 0.35 });
      }
    } else if (marginTreeAt(map, x, y)) {
      treeShadow(x, y, 1 - f);
    }
  }
  for (const s of map.structures) {
    for (let x = s.x; x < s.x + s.w + 1; x++) {
      for (let y = s.y + s.h - 1; y < s.y + s.h + 2; y++) {
        const c = worldToScreen(x + 0.3, y + 0.5);
        stamp('brush_blob', c.x, c.y, 60, { tint: SHADOW, alpha: 0.32, scaleX: 1.1, scaleY: 0.55 });
      }
    }
  }

  for (const rt of chunks) {
    rt.beginDraw();
    for (const q of queue) {
      if (q.sx + q.reach < rt.x || q.sx - q.reach > rt.x + rt.width || q.sy + q.reach < rt.y || q.sy - q.reach > rt.y + rt.height) continue;
      rt.stamp(q.key, undefined, q.sx - rt.x, q.sy - rt.y, q.cfg);
    }
    rt.endDraw();
  }
}
