import * as THREE from 'three';
import { makeCamera, makeScene, renderer, save, toBlob } from './stage.js';
import * as cast from './cast.js';

document.body.append(renderer.domElement);
const log = (s) => (document.getElementById('log').textContent += s + '\n');

/** Put model-forward (+z) toward a game yaw: 0 = right, PI/2 = toward the viewer. */
export const faceYaw = (root, yaw) => (root.rotation.y = Math.PI / 2 - yaw);

/** A contact sheet of poses, to look at while working. */
window.sheet = async (name, actor, poses, yaws, zoom = 2) => {
  const a = await cast[actor]();
  const scene = makeScene();
  scene.add(a.root);
  const { w, h, footX, footY } = a.frame;
  const out = document.createElement('canvas');
  out.width = w * zoom * yaws.length;
  out.height = h * zoom * poses.length;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#8b95ad';
  ctx.fillRect(0, 0, out.width, out.height);
  renderer.setPixelRatio(1);
  renderer.setSize(w * zoom, h * zoom, false);
  const cam = makeCamera(w, h, footX, footY);
  for (const [r, p] of poses.entries()) for (const [c, y] of yaws.entries()) {
    faceYaw(a.root, y);
    a.pose(...p);
    renderer.render(scene, cam);
    ctx.drawImage(renderer.domElement, c * w * zoom, r * h * zoom);
  }
  await save(`${name}.png`, await toBlob(out), true);
  return [out.width, out.height];
};
/** Draw over a thin dark edge, so figures stand out against snow and stone alike. */
function inked(src, w, h, res) {
  const flat = document.createElement('canvas');
  flat.width = w;
  flat.height = h;
  const f = flat.getContext('2d');
  f.imageSmoothingQuality = 'high';
  f.drawImage(src, 0, 0, w, h);
  f.globalCompositeOperation = 'source-in';
  f.fillStyle = '#0c1226';
  f.fillRect(0, 0, w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = 0.5;
  const o = 0.55 * res;
  for (const [x, y] of [[o, 0], [-o, 0], [0, o], [0, -o]]) ctx.drawImage(flat, x, y);
  ctx.globalAlpha = 1;
  ctx.drawImage(src, 0, 0, w, h);
  return c;
}

/** The smallest box holding everything that isn't see-through. */
function bounds(c) {
  const { width: w, height: h } = c;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 6) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return x1 < 0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const PAGE = 4096;

/**
 * Photograph every frame of a character and pack them onto pages. With `layer`, only that piece
 * of gear is photographed, over her body, and saved as "name@layer".
 */
async function buildActor(name, layer = null) {
  const spec = cast.SHEETS[name];
  const a = await cast[name]();
  a.show?.(layer);
  const file = layer ? `${name}@${layer}` : name;
  const layered = layer && /^(weapon|gloves)_/.test(layer);
  const hands = !!layer && !!a.hand?.(null);
  const behind = [];
  const scene = makeScene();
  scene.add(a.root);
  const { w, h, footX, footY } = a.frame;
  const [W, H] = [Math.round(w * spec.res), Math.round(h * spec.res)];
  renderer.setPixelRatio(1);
  renderer.setSize(W * 2, H * 2, false);
  const cam = makeCamera(w, h, footX, footY);
  const shots = [];
  for (const [anim, d] of Object.entries(spec.anims)) {
    const yaws = d.yaws ?? spec.yaws;
    for (let i = 0; i < d.n; i++) for (let y = 0; y < yaws; y++) {
      faceYaw(a.root, (y / yaws) * Math.PI * 2);
      a.pose(...d.at(i));
      // Gloves: each hand is its own frame, "l/…" and "r/…", so each can be in front or behind.
      for (const side of hands ? ['l', 'r'] : [null]) {
        if (hands) a.hand(side);
        renderer.render(scene, cam);
        const c = inked(renderer.domElement, W, H, spec.res);
        const b = bounds(c);
        const cut = document.createElement('canvas');
        cut.width = b.w;
        cut.height = b.h;
        cut.getContext('2d').drawImage(c, -b.x, -b.y);
        const shot = { key: `${side ? `${side}/` : ''}${anim}_${y}_${i}`, cut, b };
        if (layered && a.behind(cam, side)) behind.push(shot.key);
        if (a.tip) {
          const p = a.tip.getWorldPosition(new THREE.Vector3()).project(cam);
          shot.tip = [Math.round((((p.x + 1) / 2) * w - footX) * 10) / 10, Math.round((((1 - p.y) / 2) * h - footY) * 10) / 10];
        }
        shots.push(shot);
      }
    }
    log(`${file} ${anim}`);
    await new Promise((r) => setTimeout(r));
  }
  // Tallest first, in rows.
  shots.sort((p, q) => q.b.h - p.b.h);
  const pages = [];
  let [x, y, rowH] = [0, 0, 0];
  let ctx = null;
  for (const s of shots) {
    if (ctx && x + s.b.w + 2 > PAGE) [x, y, rowH] = [0, y + rowH + 2, 0];
    if (!ctx || y + s.b.h + 2 > PAGE) {
      const c = document.createElement('canvas');
      c.width = c.height = PAGE;
      ctx = c.getContext('2d');
      pages.push({ c, frames: {}, bottom: 0 });
      [x, y, rowH] = [0, 0, 0];
    }
    ctx.drawImage(s.cut, x, y);
    const page = pages[pages.length - 1];
    page.frames[s.key] = { frame: { x, y, w: s.b.w, h: s.b.h }, rotated: false, trimmed: true, spriteSourceSize: { x: s.b.x, y: s.b.y, w: s.b.w, h: s.b.h }, sourceSize: { w: W, h: H } };
    page.bottom = Math.max(page.bottom, y + s.b.h);
    rowH = Math.max(rowH, s.b.h);
    x += s.b.w + 2;
  }
  const textures = [];
  for (const [i, p] of pages.entries()) {
    const c = document.createElement('canvas');
    c.width = PAGE;
    c.height = p.bottom + 2;
    c.getContext('2d').drawImage(p.c, 0, 0);
    const image = `${file}-${i}.webp`;
    await save(image, await toBlob(c, 'image/webp', 0.92));
    textures.push({ image, format: 'RGBA8888', size: { w: c.width, h: c.height }, scale: 1, frames: Object.entries(p.frames).map(([filename, f]) => ({ filename, ...f })) });
  }
  const anims = Object.fromEntries(Object.entries(spec.anims).map(([k, d]) => [k, { frames: d.n, yaws: d.yaws ?? spec.yaws }]));
  const tips = a.tip ? Object.fromEntries(shots.map((s) => [s.key, s.tip])) : undefined;
  const gear = layer ? { behind, glow: a.glow, hands: hands || undefined } : undefined;
  await save(`${file}.json`, JSON.stringify({ textures, meta: { res: spec.res, stride: spec.stride, middle: spec.middle, width: w, height: h, footX, footY, anims, tips, ...gear } }));
  log(`${file}: ${shots.length} frames, ${textures.map((t) => `${t.size.w}x${t.size.h}`).join(' + ')}`);
  return document.getElementById('log').textContent;
}

const props = async (set, preview) => {
  const [p, sets] = [await import('./props.js'), await import('./sets.js')];
  return p.buildProps(set, sets.SETS[set], preview);
};
window.previewProps = (set) => props(set, true);
window.previewItems = () => import('./items.js').then((m) => m.buildItems(true));
window.previewTitle = () => import('./title.js').then((m) => m.buildTitle(true));
window.build = (what) => {
  if (what === 'items') return import('./items.js').then((m) => m.buildItems());
  if (what === 'title') return import('./title.js').then((m) => m.buildTitle());
  if (what === 'houses') return import('./houses.js').then((m) => m.buildHouses());
  const [who, layer] = what.split('@');
  return cast.SHEETS[who] ? buildActor(who, layer ?? null) : props(what, false);
};
window.previewHouses = () => import('./houses.js').then((m) => m.buildHouses(true));
/** The order layers are stacked in, bottom first. Weapons and gloves behind her go under the coat. */
export const STACK = ['boots', 'back', 'chest', 'helm', 'front'];

/** Look at whole outfits, put together from their layers the way the game will. */
window.previewOutfits = async (outfits, poses, yaws, zoom = 2) => {
  const a = await cast.witch();
  const scene = makeScene();
  scene.add(a.root);
  const { w, h, footX, footY } = a.frame;
  const out = document.createElement('canvas');
  out.width = w * zoom * yaws.length * outfits.length;
  out.height = h * zoom * poses.length;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#8b95ad';
  ctx.fillRect(0, 0, out.width, out.height);
  renderer.setPixelRatio(1);
  renderer.setSize(w * zoom, h * zoom, false);
  const cam = makeCamera(w, h, footX, footY);
  const layer = () => {
    renderer.render(scene, cam);
    const c = document.createElement('canvas');
    c.width = w * zoom;
    c.height = h * zoom;
    c.getContext('2d').drawImage(renderer.domElement, 0, 0);
    return c;
  };
  for (const [o, outfit] of outfits.entries()) for (const [r, p] of poses.entries()) for (const [c, y] of yaws.entries()) {
    faceYaw(a.root, y);
    const shots = { base: [] };
    a.show(null);
    a.pose(...p);
    shots.base.push(layer());
    for (const key of outfit) {
      a.show(key);
      a.pose(...p);
      const slot = key.split('_')[0];
      const at = slot === 'weapon' || slot === 'gloves' ? (a.behind(cam) ? 'back' : 'front') : slot;
      (shots[at] ??= []).push(layer());
    }
    for (const k of ['base', ...STACK]) for (const img of shots[k] ?? []) ctx.drawImage(img, (o * yaws.length + c) * w * zoom, r * h * zoom);
  }
  a.show(null);
  await save('outfits.png', await toBlob(out), true);
  return [out.width, out.height];
};
window.THREE = THREE;
window.cast = cast;
window.ready = true;
log('Ready');
