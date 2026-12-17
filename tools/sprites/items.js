import * as THREE from 'three';
import { cloth, Drape, keepOnly, witchHat } from './cast.js';
import { Figure, library } from './figure.js';
import { group, shoot } from './props.js';
import { image, makeScene, recolour, renderer, rough, save, toBlob } from './stage.js';

/*
 * Everything that can be worn or wielded. Each is built once and photographed twice: upright for
 * the bag, and lying on the ground for when it drops.
 */

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const DS = THREE.DoubleSide;
const TAU = Math.PI * 2;
function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}
const metal = (color, shine = 0.35) => new THREE.MeshStandardMaterial({ color, roughness: shine, metalness: 0.45, emissive: color, emissiveIntensity: 0.12 });
export const GOLD = () => metal(0xe2ab3c);
export const ICE = () => new THREE.MeshStandardMaterial({ color: 0x9fe2ff, emissive: 0x2f8fd0, emissiveIntensity: 0.55, roughness: 0.12, flatShading: true });

/** A branch: a tube that gets thinner along its way. */
export function branch(points, r0, r1, mat, bumps = 0) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => V(...p)));
  const [n, m] = [40, 10];
  const g = new THREE.TubeGeometry(curve, n, 1, m);
  const p = g.attributes.position;
  const c = V(0, 0);
  for (let i = 0; i <= n; i++) {
    curve.getPointAt(i / n, c);
    const r = THREE.MathUtils.lerp(r0, r1, i / n) * (1 + bumps * Math.sin(i * 1.7) * Math.sin(i * 0.6 + 1));
    for (let j = 0; j <= m; j++) {
      const k = i * (m + 1) + j;
      p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r);
    }
  }
  g.computeVertexNormals();
  return group(new THREE.Mesh(g, mat), mesh(new THREE.SphereGeometry(r1, 8, 6), mat, ...points[points.length - 1]), mesh(new THREE.SphereGeometry(r0, 8, 6), mat, ...points[0]));
}

/** A texture painted on a small canvas. */
export function painted(w, h, draw, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}
function stroke(x, color, width, ...pts) {
  x.strokeStyle = color;
  x.lineWidth = width;
  x.beginPath();
  pts.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)));
  x.stroke();
}

/** Lumpy fur or wool round a cuff. */
export function fluff(r, thick, color, flat = 1) {
  const g = new THREE.Group();
  const mat = rough(color, { grain: 0.18, size: 14 });
  const n = Math.round((r / thick) * 7);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    g.add(mesh(new THREE.IcosahedronGeometry(thick * (1 + 0.16 * Math.sin(i * 2.7)), 1), mat, Math.cos(a) * r, Math.sin(i * 1.9) * thick * 0.18, Math.sin(a) * r * flat, i, i * 2));
  }
  return g;
}

export function holly(size = 1) {
  const leaf = new THREE.Shape();
  leaf.moveTo(0, 0);
  for (const [x, y, cx, cy] of [[0.09, 0.07, 0.03, 0.06], [0.1, 0.17, 0.06, 0.11], [0.07, 0.26, 0.06, 0.2], [0, 0.36, 0.03, 0.29], [-0.07, 0.26, -0.03, 0.29], [-0.1, 0.17, -0.06, 0.2], [-0.09, 0.07, -0.06, 0.11], [0, 0, -0.03, 0.06]]) leaf.quadraticCurveTo(cx, cy, x, y);
  const green = rough(0x2f7d45, { grain: 0.2, size: 10, side: DS });
  const red = new THREE.MeshStandardMaterial({ color: 0xd2263a, roughness: 0.3 });
  const g = new THREE.Group();
  for (const s of [-1, 1]) g.add(mesh(new THREE.ExtrudeGeometry(leaf, { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 }), green, 0, 0, 0.05, 0.2, 0, s * -1.15));
  for (const [x, y] of [[-0.045, 0.02], [0.045, 0.025], [0, -0.04]]) g.add(mesh(new THREE.SphereGeometry(0.042, 12, 10), red, x, y, 0.1));
  g.scale.setScalar(size);
  return g;
}

/** A rigged mesh as a plain one, standing as it does now. `place` moves each point. */
function freeze(skinned, place) {
  skinned.updateWorldMatrix(true, false);
  const index = skinned.geometry.index.array;
  const uv = skinned.geometry.attributes.uv;
  const spots = new Map();
  const [pts, uvs, idx] = [[], [], []];
  const v = V(0, 0);
  // Only the points in use: the rest of the body would throw off its size
  for (const i of index) {
    if (!spots.has(i)) {
      spots.set(i, pts.length / 3);
      skinned.getVertexPosition(i, v);
      place(v.applyMatrix4(skinned.matrixWorld));
      pts.push(v.x, v.y, v.z);
      uvs.push(uv.getX(i), uv.getY(i));
    }
    idx.push(spots.get(i));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// -- Weapons: upright, about 2 tall ---------------------------------------------------------------

export function gnarledBranch() {
  const bark = rough(0x7a563a, { grain: 0.6, size: 9 });
  const twine = rough(0xb08a5c, { grain: 0.4, size: 20 });
  return group(
    branch([[-0.06, -1, 0], [0.03, -0.6, 0.03], [-0.07, -0.15, -0.02], [0.05, 0.3, 0.03], [-0.02, 0.7, 0], [0.12, 1, 0.02]], 0.075, 0.04, bark, 0.14),
    branch([[0.03, 0.2, 0.02], [0.2, 0.45, 0.06], [0.2, 0.72, 0.04]], 0.04, 0.016, bark),
    branch([[-0.05, -0.2, 0], [-0.24, 0, 0.04], [-0.28, 0.16, 0]], 0.035, 0.014, bark),
    branch([[0, 0.6, 0], [-0.17, 0.82, 0.03], [-0.16, 1.0, 0]], 0.035, 0.014, bark),
    mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 14), twine, -0.03, -0.42, 0.01, Math.PI / 2, 0.1),
    mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 14), twine, -0.04, -0.36, 0.01, Math.PI / 2, -0.1),
  );
}

export function candyCaneStaff() {
  const stripes = painted(64, 64, (x) => {
    x.fillStyle = '#f7f1ea';
    x.fillRect(0, 0, 64, 64);
    for (const o of [-64, 0, 64]) {
      stroke(x, '#c8243a', 22, [o - 20, -20], [o + 84, 84]);
      stroke(x, '#e0606e', 5, [o + 1, -20], [o + 105, 84]);
    }
  }, [13, 1]);
  const curve = new THREE.CatmullRomCurve3([[-0.14, -1, 0], [-0.14, -0.4, 0], [-0.14, 0.25, 0], [-0.13, 0.62, 0], [-0.05, 0.88, 0], [0.12, 0.96, 0], [0.27, 0.84, 0], [0.3, 0.62, 0]].map((p) => V(...p)));
  const g = group(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.085, 16), new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.22 })));
  for (const t of [0, 1]) g.add(mesh(new THREE.SphereGeometry(0.085, 14, 10), new THREE.MeshStandardMaterial({ color: 0xf7f1ea, roughness: 0.22 }), ...curve.getPointAt(t).toArray()));
  const green = cloth(0x2f8a4c);
  const bow = new THREE.Group();
  for (const s of [-1, 1]) {
    const loop = mesh(new THREE.TorusGeometry(0.1, 0.034, 8, 20), green, s * 0.13, 0.03, 0.1, 0, s * 0.5, 0);
    loop.scale.set(1.25, 0.75, 1);
    bow.add(loop, mesh(new THREE.BoxGeometry(0.07, 0.28, 0.02), green, s * 0.08, -0.17, 0.1, 0, 0, s * 0.35));
  }
  bow.add(mesh(new THREE.SphereGeometry(0.05, 12, 8), green, 0, 0.02, 0.13));
  bow.position.set(-0.14, 0.24, 0);
  g.add(bow);
  return g;
}

export function icicleRod() {
  const ice = ICE();
  const g = group(
    mesh(new THREE.ConeGeometry(0.085, 1.35, 7), ice, 0, -0.35, 0, Math.PI),
    mesh(new THREE.ConeGeometry(0.15, 0.62, 6), ice, 0, 0.72, 0, 0, 0.3),
    mesh(new THREE.ConeGeometry(0.15, 0.2, 6), ice, 0, 0.32, 0, Math.PI, 0.3),
  );
  for (const [a, l, t] of [[0.2, 0.46, 0.62], [2.2, 0.4, 0.7], [4.1, 0.44, 0.56], [3.2, 0.26, 1]]) {
    const lean = group(mesh(new THREE.ConeGeometry(0.062, l, 5), ice, 0, l / 2, 0));
    lean.rotation.z = -t;
    const round = group(lean);
    round.position.y = 0.3;
    round.rotation.y = a;
    g.add(round);
  }
  const silver = metal(0xb9c6dc, 0.3);
  for (const y of [0.2, 0.12, -0.34]) g.add(mesh(new THREE.TorusGeometry(y < 0 ? 0.066 : 0.095, 0.022, 8, 20), silver, 0, y, 0, Math.PI / 2));
  return g;
}

function star(r, depth, mat) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + Math.PI / 2;
    const q = i % 2 ? r * 0.45 : r;
    if (i) s.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    else s.moveTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  return mesh(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: r * 0.1, bevelThickness: depth * 0.9, bevelSegments: 2 }), mat, 0, 0, -depth / 2);
}

export function yuleScepter() {
  const gold = GOLD();
  const g = group(mesh(new THREE.CylinderGeometry(0.05, 0.042, 1.6, 14), gold, 0, -0.2, 0), mesh(new THREE.SphereGeometry(0.075, 14, 10), gold, 0, -1.0, 0));
  for (const y of [-0.82, -0.3, 0.18, 0.52]) g.add(mesh(new THREE.TorusGeometry(0.062, 0.024, 8, 20), gold, 0, y, 0, Math.PI / 2));
  const s = star(0.31, 0.05, new THREE.MeshStandardMaterial({ color: 0xffd45e, emissive: 0xff9a1e, emissiveIntensity: 0.4, roughness: 0.25, metalness: 0.3 }));
  s.position.y = 0.8;
  const h = holly(1.05);
  h.position.set(0, 0.42, 0.03);
  g.add(s, h);
  return g;
}

// -- Helms ----------------------------------------------------------------------------------------

/** Knitting: rows of little Vs, with bands of other wool. */
export const knit = (base, bands) => painted(64, 256, (x, w, h) => {
  x.fillStyle = base;
  x.fillRect(0, 0, w, h);
  for (const [y, t, c] of bands) {
    x.fillStyle = c;
    x.fillRect(0, y * h, w, t * h);
  }
  for (let y = 0; y < h; y += 10) for (let k = 0; k < w; k += 16) {
    stroke(x, 'rgba(0,0,0,0.28)', 2.4, [k, y], [k + 8, y + 8], [k + 16, y]);
    stroke(x, 'rgba(255,255,255,0.16)', 2.4, [k, y + 3], [k + 8, y + 11], [k + 16, y + 3]);
  }
}, [9, 1]);

function ribbed(r, tube, mat, flat = 1) {
  const g = new THREE.TorusGeometry(r, tube, 12, 120);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.035 * Math.cos(Math.atan2(p.getY(i), p.getX(i)) * 30);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * 1.7);
  }
  g.computeVertexNormals();
  const m = mesh(g, mat, 0, 0, 0, Math.PI / 2);
  m.scale.y = flat;
  return m;
}

export function woolCap() {
  const wool = new THREE.MeshStandardMaterial({ map: knit('#b3303f', [[0.42, 0.06, '#f4ece0'], [0.54, 0.04, '#f4ece0']]), roughness: 1 });
  const dome = mesh(new THREE.SphereGeometry(0.5, 40, 28, 0, TAU, 0, Math.PI / 2), wool);
  dome.scale.y = 1.18;
  const g = group(dome, ribbed(0.49, 0.085, rough(0xf1e9dc, { grain: 0.14, size: 16 })));
  const white = rough(0xf6f2ea, { grain: 0.16, size: 18 });
  for (let i = 0; i < 46; i++) {
    const y = 1 - (2 * (i + 0.5)) / 46;
    const a = i * 2.4;
    const r = Math.sqrt(1 - y * y);
    g.add(mesh(new THREE.IcosahedronGeometry(0.052, 0), white, Math.cos(a) * r * 0.115, 0.68 + y * 0.115, Math.sin(a) * r * 0.115, i, i));
  }
  return g;
}

function pointedHat() {
  const h = witchHat();
  h.scale.setScalar(1.75);
  h.rotation.set(0.08, -0.7, 0);
  h.add(mesh(new THREE.OctahedronGeometry(0.035), ICE(), 0, 0.045, 0.155));
  return group(h);
}

async function antleredHood() {
  const f = await Figure.from('Modular Parts/Female_Ranger_Head_Hood.gltf');
  let hood;
  f.root.traverse((o) => o.isSkinnedMesh && (hood = o));
  const map = recolour(hood.material.map.image, (h, s, l) => [0.065, 0.42, Math.min(0.9, l * 1.25 + 0.06)]);
  const hide = new THREE.MeshStandardMaterial({ map, roughness: 0.95, side: DS });
  const g = freeze(hood, (v) => v.multiplyScalar(3.1));
  g.center();
  g.computeBoundingBox();
  const b = g.boundingBox;
  const out = group(new THREE.Mesh(g, hide));
  const top = (b.max.y - b.min.y) / 2;
  const horn = rough(0xcdb48a, { grain: 0.35, size: 12 });
  for (const s of [-1, 1]) {
    out.add(
      branch([[s * 0.14, top - 0.16, 0], [s * 0.3, top + 0.12, -0.02], [s * 0.3, top + 0.4, 0.02], [s * 0.2, top + 0.58, 0.05]], 0.05, 0.016, horn),
      branch([[s * 0.28, top + 0.1, 0], [s * 0.46, top + 0.22, 0.06], [s * 0.5, top + 0.38, 0.08]], 0.034, 0.012, horn),
      branch([[s * 0.31, top + 0.32, 0], [s * 0.44, top + 0.48, 0.02]], 0.026, 0.01, horn),
    );
  }
  return out;
}

// -- Clothes --------------------------------------------------------------------------------------

/** A garment with nobody in it: the top half of an outfit, arms down, with a skirt below. */
async function garment({ outfit, tint, skirt, hem, length, trim, plain }) {
  const clips = await library();
  const f = await Figure.from(`Outfits/${outfit}.gltf`);
  const fabric = recolour(await image(`Outfits/T_${outfit.split('_')[1]}_BaseColor.png`), tint);
  f.root.traverse((o) => {
    if (!o.isMesh) return;
    o.visible = /Body|Arms/.test(o.name) && !/Bracer|Pauldron/.test(o.name) && !(plain && /Belt/.test(o.name));
    o.material = o.material.clone();
    o.material.map = fabric;
    o.material.side = DS;
    // Sleeves stay, hands go
    if (/Arms/.test(o.name)) keepOnly(o, (b) => !/hand|thumb|index|middle|ring|pinky/.test(b));
  });
  f.reset();
  f.apply(clips.Idle_Loop, 0);
  for (const [s, k] of [['_l', 1], ['_r', -1]]) f.turn(`upperarm${s}`, 0.1, 0, k * 0.16);
  const hips = f.at('pelvis');
  const d = new Drape(cloth(skirt), { top: 1, bottom: 1 - length, rTop: 0.165, rBottom: 0.3, open: 0, flat: 0.82, hem });
  d.shape({ at: V(hips.x, hips.y + 0.14, hips.z), blow: 0, wave: 0.2, ripple: 0.022 });
  const inner = group(f.root);
  f.root.add(d.mesh);
  if (trim) {
    const neck = f.at('neck_01');
    const collar = fluff(0.115, 0.042, trim, 0.9);
    collar.position.set(0, neck.y - 0.035, neck.z + 0.01);
    collar.rotation.x = 0.25;
    inner.add(collar);
    for (const s of ['_l', '_r']) {
      const c = fluff(0.048, 0.026, trim);
      c.position.copy(f.at(`lowerarm${s}`).lerp(f.at(`hand${s}`), 0.9));
      inner.add(c);
    }
    const low = fluff(0.295, 0.036, trim, 0.82);
    low.position.set(hips.x, hips.y + 0.14 - length, hips.z);
    inner.add(low);
  }
  inner.position.y = -1.05;
  return { outer: group(inner), inner, skirt: d.mesh };
}

async function patchedRobe() {
  const { outer, inner } = await garment({ outfit: 'Male_Peasant', tint: (h, s, l) => [0.62, 0.42, l * 0.95], skirt: 0x47609c, hem: 0x9db6e4, length: 0.78 });
  const patch = (color) => new THREE.MeshStandardMaterial({ roughness: 1, map: painted(48, 48, (x) => {
    x.fillStyle = color;
    x.fillRect(0, 0, 48, 48);
    x.setLineDash([6, 5]);
    x.strokeStyle = '#f2e8d2';
    x.lineWidth = 3;
    x.strokeRect(5, 5, 38, 38);
  }) });
  for (const [x, y, z, c, r] of [[-0.12, 0.62, 0.24, '#8e4650', 0.2], [0.13, 0.42, 0.265, '#6d8d5e', -0.15], [0.08, 1.2, 0.155, '#a08a4c', 0.1]]) inner.add(mesh(new THREE.BoxGeometry(0.13, 0.13, 0.016), patch(c), x, y, z, -0.12, x * 0.8, r));
  return outer;
}

async function quiltedCoat() {
  const { outer, inner, skirt } = await garment({ outfit: 'Male_Ranger', plain: true, tint: (h, s, l) => [0.975, 0.5, Math.min(0.8, l * 0.95 + 0.03)], skirt: 0x8d2c3b, length: 0.7, trim: 0xf2ebdf });
  // Diamonds sewn into the skirt
  skirt.material = new THREE.MeshStandardMaterial({ side: DS, roughness: 1, map: painted(64, 64, (x) => {
    x.fillStyle = '#9a3040';
    x.fillRect(0, 0, 64, 64);
    for (const [w, c, d] of [[5, 'rgba(50,8,16,0.6)', 0], [2, 'rgba(255,190,190,0.3)', 4]]) {
      stroke(x, c, w, [0, d], [64, 64 + d]);
      stroke(x, c, w, [64, d], [0, 64 + d]);
    }
  }, [11, 5]) });
  const gold = GOLD();
  for (const [y, z] of [[1.36, 0.135], [1.22, 0.155], [1.06, 0.165], [0.9, 0.205], [0.74, 0.225]]) inner.add(mesh(new THREE.SphereGeometry(0.024, 12, 10), gold, 0, y, z));
  return outer;
}

async function sleighCoat() {
  const { outer, inner } = await garment({ outfit: 'Male_Ranger', tint: (h, s, l) => [0.065, 0.45, Math.min(0.9, l * 1.15 + 0.02)], skirt: 0x6f4a2e, hem: 0xc7a878, length: 0.66, trim: 0xe4d6bb });
  const strap = rough(0x33231a, { grain: 0.3, size: 12 });
  const bell = GOLD();
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const x = THREE.MathUtils.lerp(0.16, -0.17, t);
    const y = THREE.MathUtils.lerp(1.4, 0.98, t);
    const z = 0.145 + Math.sin(t * Math.PI) * 0.045;
    inner.add(mesh(new THREE.BoxGeometry(0.1, 0.05, 0.016), strap, x, y, z, -0.1, -x * 1.6, 0.9));
    if (i % 2) inner.add(mesh(new THREE.SphereGeometry(0.036, 14, 10), bell, x, y, z + 0.03), mesh(new THREE.BoxGeometry(0.05, 0.007, 0.01), strap, x, y - 0.012, z + 0.063));
  }
  return outer;
}

// -- Hands and feet: always a pair ----------------------------------------------------------------

function pair(make, gap, turn = 0.16) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const h = group(make());
    h.scale.x = s;
    h.position.set(s * gap, s * 0.03, s * -0.04);
    h.rotation.z = s * -turn;
    g.add(h);
  }
  return g;
}

function knittedMittens() {
  const map = knit('#3f8a68', [[0.3, 0.05, '#f4ece0'], [0.42, 0.1, '#f4ece0'], [0.45, 0.04, '#b3303f'], [0.59, 0.05, '#f4ece0']]);
  map.repeat.set(4, 1);
  const wool = new THREE.MeshStandardMaterial({ roughness: 1, side: DS, map });
  const cuff = rough(0xf1e9dc, { grain: 0.14, size: 16 });
  return pair(() => {
    const palm = mesh(new THREE.CapsuleGeometry(0.2, 0.3, 12, 28), wool, 0, 0.12, 0);
    palm.scale.z = 0.55;
    const thumb = mesh(new THREE.CapsuleGeometry(0.075, 0.16, 8, 16), wool, -0.23, 0.06, 0.02, 0, 0, 0.6);
    thumb.scale.z = 0.8;
    const cuffs = [-0.22, -0.33].map((y) => {
      const c = ribbed(0.17, 0.052, cuff, 0.66);
      c.position.y = y;
      return c;
    });
    return group(palm, thumb, ...cuffs);
  }, 0.29);
}

async function leatherGloves() {
  const f = await Figure.from('Godot - UE/Superhero_Male_FullBody.gltf');
  const hide = rough(0x8d6240, { grain: 0.35, size: 24, side: DS });
  const dark = rough(0x63422b, { grain: 0.35, size: 24, side: DS });
  let hand;
  f.root.traverse((o) => {
    if (o.isSkinnedMesh && /male/i.test(o.name)) hand = o;
  });
  keepOnly(hand, (b) => /^(hand|thumb|index|middle|ring|pinky).*_l$/.test(b));
  // Freeze the hand with its fingers pointing up and the wrist at the origin
  const wrist = f.at('hand_l');
  const up = new THREE.Quaternion().setFromUnitVectors(f.at('middle_02_l').sub(wrist).normalize(), V(0, 1, 0));
  const still = freeze(hand, (v) => v.sub(wrist).applyQuaternion(up).multiplyScalar(3.4));
  return pair(() => {
    const flare = mesh(new THREE.CylinderGeometry(0.125, 0.2, 0.34, 22, 1, true), dark, 0, -0.1, 0);
    flare.scale.z = 0.75;
    const rim = mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 28), hide, 0, -0.27, 0, Math.PI / 2);
    const band = mesh(new THREE.TorusGeometry(0.133, 0.02, 8, 26), GOLD(), 0, 0.02, 0, Math.PI / 2);
    rim.scale.y = band.scale.y = 0.76;
    return group(mesh(still, hide, 0, 0, 0, 0, -Math.PI / 2 - 0.2), flare, rim, band);
  }, 0.27, 0.12);
}

/** A boot, toe toward +z: a shaft and a foot, rounded where they meet. `top` finishes it off. */
function boot({ color, sole, shaft = 0.46, top }) {
  const mat = rough(color, { grain: 0.3, size: 10 });
  const under = rough(sole, { grain: 0.2 });
  const toe = mesh(new THREE.SphereGeometry(0.165, 24, 16), mat, 0, 0.13, 0.2);
  toe.scale.set(1, 0.78, 1.25);
  const tread = mesh(new THREE.CapsuleGeometry(0.17, 0.26, 10, 24), under, 0, 0.03, 0.08, Math.PI / 2);
  tread.scale.set(1.02, 1.06, 0.24);
  const g = group(
    mesh(new THREE.CylinderGeometry(0.165, 0.145, shaft, 24, 1), mat, 0, 0.2 + shaft / 2, -0.06),
    mesh(new THREE.SphereGeometry(0.165, 24, 16), mat, 0, 0.17, -0.05),
    mesh(new THREE.CapsuleGeometry(0.15, 0.2, 10, 20), mat, 0, 0.17, 0.08, Math.PI / 2 + 0.2),
    toe,
    tread,
    mesh(new THREE.BoxGeometry(0.26, 0.07, 0.18), under, 0, 0.02, -0.12),
  );
  top(g, 0.2 + shaft);
  g.add(mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.01, 20), new THREE.MeshBasicMaterial({ color: 0x1a1210 }), 0, 0.2 + shaft + 0.048, -0.06));
  return g;
}

const bootPair = (make) => {
  const g = new THREE.Group();
  for (const [x, z, r] of [[-0.22, -0.06, 0.12], [0.22, 0.06, -0.05]]) {
    const b = make();
    b.position.set(x, -0.35, z);
    b.rotation.y = r;
    g.add(b);
  }
  return g;
};

const feltBoots = () => bootPair(() => boot({ color: 0x9a8875, sole: 0x3a2c24, top: (g, y) => {
  g.add(mesh(new THREE.CylinderGeometry(0.185, 0.18, 0.13, 24), cloth(0xb03344), 0, y - 0.02, -0.06), mesh(new THREE.TorusGeometry(0.184, 0.011, 6, 30), rough(0xf2e8d2), 0, y - 0.075, -0.06, Math.PI / 2));
} }));

const furBoots = () => bootPair(() => boot({ color: 0x77502f, sole: 0x2c2019, shaft: 0.5, top: (g, y) => {
  const f = fluff(0.16, 0.062, 0xf0e7d6);
  f.position.set(0, y, -0.06);
  g.add(f);
  const lace = rough(0xe2cfa4, { grain: 0.2 });
  for (const [k, h] of [0.36, 0.47, 0.58].entries()) for (const s of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.2, 6), lace, 0, h, 0.105 - k * 0.008, 0, 0, Math.PI / 2 + s * 0.45));
} }));

// -- Trinkets -------------------------------------------------------------------------------------

/** A fine chain hanging in a loop, its lowest point at the origin. */
function chain(mat, w = 0.52, h = 0.62) {
  const g = new THREE.Group();
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 - 1;
    const link = mesh(new THREE.TorusGeometry(0.03, 0.0095, 6, 12), mat, 0, 0, 0, i % 2 ? Math.PI / 2 : 0);
    link.scale.x = 1.4;
    const hold = group(link);
    hold.position.set(t * w * (1 - 0.18 * t * t), Math.pow(Math.abs(t), 1.7) * h, 0);
    hold.rotation.z = Math.atan2(1.7 * Math.pow(Math.abs(t), 0.7) * Math.sign(t) * h, w);
    g.add(hold);
  }
  return g;
}

function tinBell() {
  const tin = metal(0xc3cddd, 0.3);
  tin.side = DS;
  const outline = [[0, 0.02], [0.07, 0], [0.12, -0.05], [0.145, -0.15], [0.165, -0.28], [0.21, -0.38], [0.27, -0.43], [0.265, -0.46], [0.2, -0.44]].map(([x, y]) => new THREE.Vector2(x, y));
  const c = chain(tin);
  c.position.y = 0.06;
  return group(
    c,
    mesh(new THREE.LatheGeometry(outline, 40), tin, 0, -0.07, 0),
    mesh(new THREE.TorusGeometry(0.05, 0.016, 8, 18), tin),
    mesh(new THREE.SphereGeometry(0.062, 14, 10), metal(0x707b90), 0, -0.54, 0),
    mesh(new THREE.TorusGeometry(0.152, 0.011, 8, 36), metal(0x8d99ae), 0, -0.26, 0, Math.PI / 2),
  );
}

function glassPendant() {
  const gold = GOLD();
  const shine = mesh(new THREE.SphereGeometry(0.055, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff6dc }), 0.1, -0.24, 0.2);
  shine.scale.set(1, 0.7, 0.4);
  const c = chain(gold);
  c.position.y = 0.06;
  return group(
    c,
    shine,
    mesh(new THREE.SphereGeometry(0.27, 32, 24), new THREE.MeshStandardMaterial({ color: 0xffa93a, emissive: 0xff7a10, emissiveIntensity: 0.75, roughness: 0.08 }), 0, -0.36, 0),
    mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.1, 18), gold, 0, -0.08, 0),
    mesh(new THREE.TorusGeometry(0.05, 0.016, 8, 18), gold, 0, 0.01, 0),
  );
}

function ringOf(color, extra) {
  const m = metal(color, 0.25);
  const g = group(mesh(new THREE.TorusGeometry(0.36, 0.078, 16, 60), m));
  for (const s of [-1, 1]) g.add(mesh(new THREE.TorusGeometry(0.365, 0.022, 8, 60), m, 0, 0, s * 0.06));
  extra(g, m);
  g.rotation.set(0.15, 0.55, 0);
  return group(g);
}

const copperBand = () => ringOf(0xd88148, (g) => {
  const dark = rough(0x7a3f1c, { grain: 0.2 });
  for (let i = 0; i < 14; i++) g.add(mesh(new THREE.SphereGeometry(0.02, 8, 6), dark, Math.cos((i / 14) * TAU) * 0.432, Math.sin((i / 14) * TAU) * 0.432, 0));
});
const silverBand = () => ringOf(0xdfe7f4, (g, m) => {
  const gem = mesh(new THREE.OctahedronGeometry(0.15, 0), ICE(), 0, 0.5, 0);
  gem.scale.y = 1.15;
  g.add(gem, mesh(new THREE.CylinderGeometry(0.12, 0.07, 0.1, 8), m, 0, 0.41, 0));
});

const FLAT = -Math.PI / 2;
/**
 * base: [recipe, bag size in cells, how it's turned for the bag, how it lies on the ground
 * (tipped over, then turned), and its longest side there in tiles].
 */
const ITEMS = {
  gnarledBranch: [gnarledBranch, [1, 3], [0.1, 0.3], [FLAT, 0.5], 1.35],
  candyCaneStaff: [candyCaneStaff, [1, 3], [0.05, 0.15], [FLAT, 0.5], 1.35],
  icicleRod: [icicleRod, [1, 3], [0.1, 0.3], [FLAT, 0.5], 1.3],
  yuleScepter: [yuleScepter, [1, 3], [0.05, 0.12], [FLAT, 0.5], 1.3],
  woolCap: [woolCap, [2, 2], [0.2, 0.4], [0, 0.7], 0.72],
  pointedHat: [pointedHat, [2, 2], [0.28, 0], [0, 0.9], 0.85],
  antleredHood: [antleredHood, [2, 2], [0.12, 0.35], [0, 0.6], 0.95],
  patchedRobe: [patchedRobe, [2, 3], [0.08, 0.22], [FLAT, 0.6], 1.2],
  quiltedCoat: [quiltedCoat, [2, 3], [0.08, 0.22], [FLAT, 0.6], 1.2],
  sleighCoat: [sleighCoat, [2, 3], [0.08, 0.22], [FLAT, 0.6], 1.2],
  knittedMittens: [knittedMittens, [2, 2], [0.1, 0.1], [FLAT, 0.7], 0.75],
  leatherGloves: [leatherGloves, [2, 2], [0.1, 0.1], [FLAT, 0.7], 0.78],
  feltBoots: [feltBoots, [2, 2], [0.28, -0.75], [0, 0.35], 0.72],
  furBoots: [furBoots, [2, 2], [0.28, -0.75], [0, 0.35], 0.76],
  tinBell: [tinBell, [1, 1], [0.1, 0.25], [FLAT, 0.7], 0.6],
  glassPendant: [glassPendant, [1, 1], [0.1, 0.2], [FLAT, 0.7], 0.6],
  copperBand: [copperBand, [1, 1], [0.1, 0], [-1.1, 0.2], 0.42],
  silverBand: [silverBand, [1, 1], [0.1, 0], [-1.1, 0.2], 0.46],
};

/** Canvas px per bag cell: the same as the drawn icons. */
const CELL = 70;

/** Photograph an item head on, to fill its cells. */
async function icon([make, [w, h], [tip, turn]]) {
  const hold = group(await make());
  hold.rotation.set(tip, turn, 0);
  const scene = makeScene();
  // The stage light comes from high up: fill in from the front so nothing hangs in the dark
  const fill = new THREE.DirectionalLight(0xffffff, 1.3);
  fill.position.set(1.5, 1, 6);
  scene.add(fill, hold);
  hold.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(hold, true);
  const c = b.getCenter(V(0, 0));
  const size = b.getSize(V(0, 0));
  const [W, H] = [w * CELL, h * CELL];
  const k = Math.max(size.x / W, size.y / H) * 1.08;
  const cam = new THREE.OrthographicCamera((-W * k) / 2, (W * k) / 2, (H * k) / 2, (-H * k) / 2, 0.1, 50);
  cam.position.set(c.x, c.y, c.z + 20);
  cam.lookAt(c);
  renderer.setPixelRatio(1);
  renderer.setSize(W * 3, H * 3, false);
  renderer.render(scene, cam);
  const shot = await createImageBitmap(renderer.domElement, { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' });
  const canvas = () => Object.assign(document.createElement('canvas'), { width: W, height: H });
  // A dark edge, like everything else that has to stand out
  const flat = canvas();
  const f = flat.getContext('2d');
  f.drawImage(shot, 0, 0);
  f.globalCompositeOperation = 'source-in';
  f.fillStyle = '#0a0e1c';
  f.fillRect(0, 0, W, H);
  const out = canvas();
  const x = out.getContext('2d');
  x.globalAlpha = 0.55;
  for (const [dx, dy] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) x.drawImage(flat, dx, dy);
  x.globalAlpha = 1;
  x.drawImage(shot, 0, 0);
  return out;
}

/** Lay an item down at its size on the ground. Twice as large as it's shown, like the presents. */
const dropped = ([make, [, cells], , [tip, turn], long]) => async () => {
  const flat = group(await make());
  // Clothes collapse when nobody's in them
  if (cells === 3 && long < 1.25) flat.scale.z = 0.42;
  const tipped = group(flat);
  tipped.rotation.x = tip;
  const laid = group(tipped);
  laid.rotation.y = turn;
  laid.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(laid, true);
  const size = b.getSize(V(0, 0));
  const c = b.getCenter(V(0, 0));
  laid.position.set(-c.x, -b.min.y, -c.z);
  const out = group(laid);
  out.scale.setScalar((long * 2) / Math.max(size.x, size.y, size.z));
  return out;
};

export async function buildItems(preview = false) {
  const shots = [];
  for (const [base, item] of Object.entries(ITEMS)) {
    const bag = await icon(item);
    shots.push({ key: `item_${base}`, cut: bag, foot: [bag.width / 2, bag.height / 2] });
    // Long thin things cast less of a shadow than their length suggests
    const r = item[4] * (item[4] > 1.25 ? 25 : 36);
    shots.push({ key: `drop_${base}`, ...(await shoot([dropped(item), [r, r * 0.42]])) });
  }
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
  const c = Object.assign(document.createElement('canvas'), { width: W, height: y + row + 2 });
  const ctx = c.getContext('2d');
  if (preview) {
    ctx.fillStyle = '#4a5270';
    ctx.fillRect(0, 0, c.width, c.height);
  }
  for (const s of shots) ctx.drawImage(s.cut, frames[s.key].x, frames[s.key].y);
  await save(`items.${preview ? 'png' : 'webp'}`, await toBlob(c, preview ? 'image/png' : 'image/webp', 0.94), preview);
  if (!preview) await save('items.json', JSON.stringify(frames));
  return [c.width, c.height];
}
