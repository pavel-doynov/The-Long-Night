import * as THREE from 'three';
import { load, makeCamera, makeScene, recolour, renderer, rough, save, snowy, toBlob } from './stage.js';

/*
 * Everything that stands still and fits on a tile or so. Each recipe returns a group in tiles,
 * standing on the origin. They're packed onto one picture, under the names the game uses.
 */

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DS = THREE.DoubleSide;

function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}
const box = (w, h, d, mat, x, y, z, ry = 0) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z, 0, ry);
export const group = (...parts) => {
  const g = new THREE.Group();
  g.add(...parts);
  return g;
};

/** A model from a pack. `dress` gets each material and returns what to use instead. */
export async function model(file, scale = 1, dress = (m) => m, turn = 0) {
  const g = (await load(file)).scene.clone(true);
  const done = new Map();
  g.traverse((o) => {
    if (!o.isMesh) return;
    const swap = (m) => {
      if (!done.has(m)) done.set(m, dress(m.clone()));
      return done.get(m);
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
  if (typeof scale === 'number') g.scale.setScalar(scale);
  else g.scale.set(...scale);
  g.rotation.y = turn;
  return group(g);
}

const winter = (from = 0.55, to = 0.8, tint) => (m) => {
  if (tint) m.color.set(tint);
  return snowy(m, { from, to });
};
const tex = (m, fn) => {
  if (m.map) m.map = recolour(m.map.image, fn, 512);
  return m;
};

// -- Nature --------------------------------------------------------------------------------------

const pine = (n, sx, sy, hue, dark = 1) => () =>
  model(`/Pine_${n}.gltf`, [sx, sy, sx], (m) => {
    if (/Leaves|Leaf|Pine/i.test(m.name) && m.map && !/Bark/i.test(m.name)) {
      tex(m, (h, s, l) => [hue, 0.36, Math.min(1, l * 0.78 * dark)]);
      // `recolour` drops the see-through parts of the leaf cards: keep the old mask.
      m.alphaMap = null;
      m.side = DS;
      return snowy(m, { from: 0.7, to: 0.92 });
    }
    m.color.set(0x8a7468);
    return snowy(m, { from: 0.75, to: 0.95 });
  }, n * 1.3);

const dead = () => model('/DeadTree_2.gltf', [0.27, 0.27, 0.27], (m) => { m.color.set(0x9a8a84); return snowy(m, { from: 0.35, to: 0.7 }); }, 0.6);

const grey = (m) => tex(m, (h, s, l) => [0.62, 0.1, l * 0.95]);
const rock = () => model('/Rock_Medium_1.gltf', 0.27, (m) => snowy(grey(m), { from: 0.5, to: 0.72 }), 0.8);

function tomb() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.24, 0);
  shape.lineTo(-0.24, 0.58);
  shape.absarc(0, 0.58, 0.24, Math.PI, 0, true);
  shape.lineTo(0.24, 0);
  const stone = rough(0x7c8494, { snow: { from: 0.6, to: 0.8 }, grain: 0.4 });
  const slab = mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.13, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 2 }), stone, 0, 0, -0.06, -0.06);
  const cut = new THREE.MeshStandardMaterial({ color: 0x2a2f3c, roughness: 1 });
  const g = group(slab, box(0.05, 0.36, 0.02, cut, 0, 0.3, 0.085), box(0.2, 0.05, 0.02, cut, 0, 0.5, 0.083), mesh(new THREE.SphereGeometry(0.34, 16, 8), rough(0xe6edf7, { grain: 0.06 }), 0, -0.02, 0.02));
  g.children[3].scale.set(1.05, 0.2, 0.6);
  g.rotation.y = 0.35;
  return g;
}

const shrub = () => model('/Bush_Common.gltf', [0.36, 0.3, 0.36], (m) => {
  tex(m, (h, s, l) => [0.38, 0.28, l * 0.5]);
  m.side = DS;
  return snowy(m, { from: 0.25, to: 0.6 });
});
const grass = () => model('/Grass_Wispy_Short.gltf', [0.32, 0.36, 0.32], (m) => { tex(m, (h, s, l) => [0.1, 0.3, l * 0.8]); m.side = DS; return m; });

// -- Village -------------------------------------------------------------------------------------

const crate = () => model('/Crate_Wooden.gltf', 0.66, winter(0.7, 0.9), 0.12);
const barrel = () => model('/Barrel.gltf', 0.82, winter(0.75, 0.9), 0.4);
const IRON = () => rough(0x2c303b, { roughness: 0.6, metalness: 0.2, snow: { from: 0.8, to: 0.95 } });
const glow = (color, strength = 1.2) => new THREE.MeshStandardMaterial({ color: 0x402408, emissive: color, emissiveIntensity: strength });

function lanternHead(lit, size = 1) {
  const iron = IRON();
  const g = new THREE.Group();
  const s = 0.15 * size;
  g.add(mesh(new THREE.CylinderGeometry(s * 1.15, s * 0.85, 0.36 * size, 4, 1), lit ? glow(0xffc766, 1.25) : new THREE.MeshStandardMaterial({ color: 0x1d2b45, emissive: 0x28507c, emissiveIntensity: 0.5, roughness: 0.2 }), 0, 0.18 * size, 0, 0, Math.PI / 4));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.add(mesh(new THREE.BoxGeometry(0.035 * size, 0.38 * size, 0.035 * size), iron, x * s * 0.76, 0.19 * size, z * s * 0.76));
  g.add(box(0.3 * size, 0.04 * size, 0.3 * size, iron, 0, -0.03 * size, 0));
  g.add(mesh(new THREE.ConeGeometry(0.29 * size, 0.24 * size, 4), rough(0x2c303b, { snow: { from: 0.45, to: 0.65 } }), 0, 0.49 * size, 0, 0, Math.PI / 4));
  g.add(mesh(new THREE.SphereGeometry(0.035 * size, 8, 6), iron, 0, 0.62 * size, 0));
  return g;
}

function lamp() {
  const iron = IRON();
  const head = lanternHead(true, 1);
  head.position.y = 2.1;
  return group(
    mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.14, 8), iron, 0, 0.07, 0),
    mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.22, 8), iron, 0, 0.24, 0),
    mesh(new THREE.CylinderGeometry(0.036, 0.046, 2.0, 8), iron, 0, 1.1, 0),
    mesh(new THREE.TorusGeometry(0.055, 0.02, 6, 12), iron, 0, 1.35, 0, Math.PI / 2),
    head,
  );
}

function shrine(lit) {
  const stone = rough(0x858d9e, { grain: 0.35, snow: { from: 0.75, to: 0.92 } });
  const wood = rough(0x6a4c38, { grain: 0.3, size: 9 });
  const head = lanternHead(lit, 1.5);
  head.position.y = 1.52;
  const rune = glow(lit ? 0xffc766 : 0x6fb4ff, lit ? 1.2 : 0.7);
  const g = group(
    box(0.82, 0.16, 0.82, stone, 0, 0, 0),
    box(0.6, 0.24, 0.6, stone, 0, 0.16, 0),
    mesh(new THREE.CylinderGeometry(0.055, 0.075, 1.12, 8), wood, 0, 0.96, 0),
    box(0.34, 0.06, 0.34, wood, 0, 1.46, 0),
    head,
  );
  // A star cut into the plinth, on both faces you can see
  for (let i = 0; i < 3; i++) {
    g.add(mesh(new THREE.BoxGeometry(0.17, 0.018, 0.01), rune, 0, 0.28, 0.305, 0, 0, (i * Math.PI) / 3));
    g.add(mesh(new THREE.BoxGeometry(0.01, 0.018, 0.17), rune, 0.305, 0.28, 0, (i * Math.PI) / 3));
  }
  return g;
}

async function campfire() {
  const g = new THREE.Group();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = await model(`/Rock_Medium_${(i % 3) + 1}.gltf`, 0.075 + (i % 4) * 0.006, (m) => snowy(grey(m), { from: 0.72, to: 0.9 }), i * 1.7);
    r.position.set(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46);
    g.add(r);
  }
  const bark = rough(0x4a3224, { grain: 0.5, size: 12, emissive: 0x2a0a02 });
  const ember = glow(0xff6a1e, 1.1);
  for (let i = 0; i < 4; i++) {
    const a = i * 0.8 + 0.2;
    g.add(mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.66, 8), bark, Math.cos(a) * 0.05, 0.1 + i * 0.035, Math.sin(a) * 0.05, Math.PI / 2 - 0.12, 0, a));
  }
  g.add(mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.03, 14), rough(0x1a1210, { grain: 0.5 }), 0, 0.01, 0));
  for (let i = 0; i < 9; i++) g.add(mesh(new THREE.IcosahedronGeometry(0.04, 0), ember, Math.cos(i * 2.4) * 0.16, 0.06, Math.sin(i * 2.4) * 0.16));
  return g;
}

async function brick(tint, repeat) {
  const src = [];
  (await load('/Wall_UnevenBrick_Straight.gltf')).scene.traverse((o) => o.isMesh && src.push(o.material));
  const m = src.find((x) => /UnevenBrick/.test(x.name)).clone();
  for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) {
    m[k] = m[k].clone();
    m[k].wrapS = m[k].wrapT = THREE.RepeatWrapping;
    m[k].repeat.set(...repeat);
    m[k].needsUpdate = true;
  }
  m.color.set(tint);
  return m;
}

async function well() {
  const wallMat = snowy(await brick(0xbfc4d4, [2.5, 0.5]), { from: 0.8, to: 0.95 });
  const wood = rough(0x6d4e3a, { grain: 0.35, size: 10, snow: { from: 0.8, to: 0.95 } });
  const cap = rough(0x9aa2b2, { grain: 0.3, snow: { from: 0.7, to: 0.85 } });
  const g = group(
    mesh(new THREE.CylinderGeometry(0.5, 0.54, 0.5, 24, 1, true), wallMat, 0, 0.25, 0),
    mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.5, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x1b1f2a, side: THREE.BackSide }), 0, 0.26, 0),
    mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.02, 24), new THREE.MeshStandardMaterial({ color: 0x05070c }), 0, 0.2, 0),
    mesh(new THREE.TorusGeometry(0.46, 0.075, 8, 28), cap, 0, 0.5, 0, Math.PI / 2),
  );
  for (const s of [-1, 1]) g.add(box(0.08, 1.35, 0.08, wood, s * 0.5, 0.05, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.08, 10), wood, 0, 1.08, 0, 0, 0, Math.PI / 2));
  const slate = rough(0x4c4a58, { grain: 0.3, size: 8, snow: { from: 0.35, to: 0.6 } });
  for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(1.32, 0.05, 0.56), slate, 0, 1.5, s * 0.22, s * 0.72));
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 5), rough(0xa08a68), 0.04, 0.9, 0));
  const bucket = await model('/Bucket_Wooden_1.gltf', 0.4);
  bucket.position.set(0.04, 0.6, 0);
  g.add(bucket);
  return g;
}

async function stall() {
  const g = new THREE.Group();
  g.add(await model('/Stall_Empty.gltf', [0.78, 0.74, 0.86], (m) => {
    if (/Cloth|Fabric|Banner/i.test(m.name)) m.color.set(0xffffff);
    return snowy(m, { from: 0.86, to: 0.97 });
  }));
  // A striped awning over the top
  const n = 9;
  const [red, white] = [rough(0xb3283a, { grain: 0.1, side: DS, snow: { from: 0.93, to: 1 } }), rough(0xf0e8de, { grain: 0.08, side: DS, snow: { from: 0.93, to: 1 } })];
  for (let i = 0; i < n; i++) {
    const w = 1.56 / n;
    const x = -0.78 + w * (i + 0.5);
    g.add(mesh(new THREE.BoxGeometry(w, 0.03, 1.02), i % 2 ? white : red, x, 2.02, 0.08, 0.3));
    g.add(mesh(new THREE.CylinderGeometry(w / 2, w / 2, 0.02, 12, 1, false, 0, Math.PI), i % 2 ? white : red, x, 1.87, 0.57, Math.PI / 2, Math.PI / 2, 0));
  }
  const gifts = [['A_red', -0.5, 0.1], ['B_yellow', -0.24, -0.12], ['C_white', 0.02, 0.12], ['D_green', 0.3, -0.08], ['A_blue', 0.54, 0.14], ['C_green', -0.3, 0.24], ['sphere_A_red', 0.26, 0.24]];
  for (const [k, x, z] of gifts) {
    const p = await model(`gltf/present_${k}.gltf`, 0.3, (m) => m, x * 5);
    p.position.set(x, 0.72, z);
    g.add(p);
  }
  return g;
}

function bridge() {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const c = new THREE.Color(0x7a5a43).multiplyScalar(0.85 + ((i * 7) % 5) * 0.07);
    g.add(mesh(new THREE.BoxGeometry(0.185, 0.05, 1.04), rough(c, { grain: 0.4, size: 7, snow: { from: 0.97, to: 1.16 } }), -0.4 + i * 0.2, -0.025, 0));
  }
  return g;
}

/** A hole in the ground: whatever is below ground shows only through the opening. */
export function pit(half) {
  const mask = new THREE.MeshBasicMaterial({ colorWrite: false });
  const g = new THREE.Group();
  const far = 6;
  for (const [x, z, w, d] of [[0, half + far / 2, far * 3, far], [0, -half - far / 2, far * 3, far], [half + far / 2, 0, far, half * 2], [-half - far / 2, 0, far, half * 2]]) {
    const m = mesh(new THREE.BoxGeometry(w, 3, d), mask, x, -1.5, z);
    m.renderOrder = -1;
    m.userData.mask = true;
    g.add(m);
  }
  return g;
}

/** Steps going down into a red glow. */
export async function stairsDown(half, rim, tint, outdoors = true) {
  const g = pit(half);
  const wall = await brick(tint, [1.2, 1]);
  wall.side = DS;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const c = new THREE.Color(tint).multiplyScalar(Math.max(0.16, 1 - i * 0.16));
    g.add(box(half * 2, 0.6, (half * 2) / n + 0.005, rough(c, { grain: 0.3, size: 7, emissive: 0x5a1406, emissiveIntensity: i * 0.12 }), 0, -0.14 * (i + 1) - 0.6, -half + ((i + 0.5) * half * 2) / n));
  }
  g.add(mesh(new THREE.PlaneGeometry(half * 2, 2), wall, 0, -1, -half));
  g.add(mesh(new THREE.PlaneGeometry(half * 2, 2), wall, -half, -1, 0, 0, Math.PI / 2));
  const fire = new THREE.PointLight(0xff4a18, 6, 2.4);
  fire.position.set(0, -0.35, half * 0.4);
  g.add(fire);
  const r = rim;
  const edge = rough(tint, { grain: 0.35, size: 6, snow: outdoors && { from: 0.8, to: 1 } });
  g.add(box(half * 2 + r * 2, 0.1, r, edge, 0, 0, -half - r / 2), box(half * 2 + r * 2, 0.1, r, edge, 0, 0, half + r / 2), box(r, 0.1, half * 2, edge, -half - r / 2, 0, 0), box(r, 0.1, half * 2, edge, half + r / 2, 0, 0));
  return g;
}

export const shrineModel = shrine;

/** name: [recipe, shadow radii in px (or none)] */
export const VILLAGE = {
  tree_0: [pine(1, 0.36, 0.44, 0.42), [30, 10]],
  tree_1: [pine(4, 0.27, 0.345, 0.43, 0.9), [25, 9]],
  tree_2: [pine(2, 0.33, 0.37, 0.4, 1.1), [32, 11]],
  tree_3: [pine(5, 0.31, 0.375, 0.48, 0.95), [32, 11]],
  tree_4: [dead, [18, 6]],
  rock: [rock, [24, 9]],
  tomb: [tomb, [17, 7]],
  shrub: [shrub, [18, 7]],
  grass: [grass, null],
  crate: [crate, [21, 9]],
  barrel: [barrel, [16, 7]],
  lamp: [lamp, [10, 4]],
  shrine_unlit: [() => shrine(false), [26, 12]],
  shrine_lit: [() => shrine(true), [26, 12]],
  campfire: [campfire, [30, 14]],
  well: [well, [34, 15]],
  stall: [stall, [44, 20]],
  bridge: [bridge, null],
  crypt: [() => stairsDown(0.5, 0.14, 0x555b6a), null],
};

/** Photograph one recipe. Returns the picture cut to size, and where the ground point is in it. */
export async function shoot([make, shadow], { S = 3, size = 420, foot = 300 } = {}) {
  const g = await make();
  g.traverse((o) => {
    if (o.isMesh && !o.userData.mask) o.castShadow = o.receiveShadow = true;
  });
  const scene = makeScene();
  scene.add(g);
  renderer.setPixelRatio(1);
  renderer.setSize(size * S, size * S, false);
  renderer.render(scene, makeCamera(size, size, size / 2, foot, Math.PI / 4));
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (shadow) {
    ctx.save();
    ctx.translate(size / 2, foot);
    ctx.scale(1, shadow[1] / shadow[0]);
    const r = shadow[0] * 1.15;
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, 'rgba(6,8,18,0.6)');
    grad.addColorStop(0.6, 'rgba(6,8,18,0.35)');
    grad.addColorStop(1, 'rgba(6,8,18,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }
  ctx.imageSmoothingQuality = 'high';
  // Halve in steps: shrinking by three in one go drops thin lines.
  ctx.drawImage(await createImageBitmap(renderer.domElement, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' }), 0, 0);
  const d = ctx.getImageData(0, 0, size, size).data;
  let [x0, y0, x1, y1] = [size, size, -1, -1];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (d[(y * size + x) * 4 + 3] > 3) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const cut = document.createElement('canvas');
  cut.width = x1 - x0 + 1;
  cut.height = y1 - y0 + 1;
  cut.getContext('2d').drawImage(c, -x0, -y0);
  return { cut, foot: [size / 2 - x0, foot - y0] };
}

/** Pack recipes onto one picture and describe where each went. */
export async function buildProps(name, recipes, preview = false) {
  const shots = [];
  for (const [key, r] of Object.entries(recipes)) shots.push({ key, ...(await shoot(r, r[2])) });
  shots.sort((a, b) => b.cut.height - a.cut.height);
  const W = 1024;
  let [x, y, row] = [0, 0, 0];
  const frames = {};
  for (const s of shots) {
    if (x + s.cut.width + 2 > W) [x, y, row] = [0, y + row + 2, 0];
    frames[s.key] = { x, y, w: s.cut.width, h: s.cut.height, foot: s.foot };
    x += s.cut.width + 2;
    row = Math.max(row, s.cut.height);
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = y + row + 2;
  const ctx = c.getContext('2d');
  if (preview) {
    ctx.fillStyle = '#7f8bab';
    ctx.fillRect(0, 0, c.width, c.height);
  }
  for (const s of shots) ctx.drawImage(s.cut, frames[s.key].x, frames[s.key].y);
  await save(`${name}.${preview ? 'png' : 'webp'}`, await toBlob(c, preview ? 'image/png' : 'image/webp', 0.93), preview);
  if (!preview) await save(`${name}.json`, JSON.stringify(frames));
  return [c.width, c.height];
}
