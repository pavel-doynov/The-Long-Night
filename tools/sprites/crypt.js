import * as THREE from 'three';
import { group, model, stairsDown } from './props.js';
import { recolour, rough } from './stage.js';

/* The catacombs: walls and floors one tile at a time, and what stands in them. */

const TALL = 66 / 39.19;
const LOW = 14 / 39.19;
/** A little more than a tile, so neighbours overlap and no gap shows. */
const TILE = 1.035;
const DS = THREE.DoubleSide;

/** Cold grey, then dark and damp, then scorched. */
const STONE = [
  { wall: 0x7d869c, floor: 0x7c8498, top: 0x343b4d },
  { wall: 0x687386, floor: 0x6b7587, top: 0x2a3140 },
  { wall: 0x806a66, floor: 0x7c6a67, top: 0x33282a },
];

function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}
const glow = (color, strength = 1.5) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: strength });
const ice = () => new THREE.MeshStandardMaterial({ color: 0xc6e8fb, emissive: 0x4f86a8, emissiveIntensity: 0.35, roughness: 0.2 });
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A block with its edges knocked off. */
function block(w, h, d, bevel = 0.016) {
  const s = new THREE.Shape();
  const [a, b] = [w / 2 - bevel, h / 2 - bevel];
  s.moveTo(-a, -b);
  s.lineTo(a, -b);
  s.lineTo(a, b);
  s.lineTo(-a, b);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - bevel * 2), bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  g.translate(0, 0, -d / 2 + bevel);
  return g;
}

function skull(size = 1) {
  const bone = rough(0xd8d2bc, { grain: 0.18, size: 14 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x0b0d14 });
  const g = new THREE.Group();
  const head = mesh(new THREE.SphereGeometry(0.1, 16, 12), bone, 0, 0.1, 0);
  head.scale.set(0.92, 0.95, 1.1);
  g.add(head, mesh(block(0.11, 0.07, 0.1, 0.02), bone, 0, 0.03, 0.05));
  for (const s of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.027, 8, 6), dark, s * 0.04, 0.09, 0.092));
  g.add(mesh(new THREE.ConeGeometry(0.014, 0.03, 4), dark, 0, 0.055, 0.106));
  g.scale.setScalar(size);
  return g;
}

function wall(depth, tall, v) {
  const stone = STONE[depth - 1];
  const h = tall ? TALL : LOW;
  const rnd = dice(101 + depth * 31 + v * 7 + (tall ? 3 : 0));
  const g = new THREE.Group();
  const mortar = rough(new THREE.Color(stone.wall).multiplyScalar(0.28), { grain: 0.2 });
  const inner = TILE - 0.05;
  g.add(mesh(new THREE.BoxGeometry(inner, h - 0.01, inner), mortar, 0, h / 2 - 0.005, 0));
  const rows = tall ? 5 : 1;
  for (const front of [true, false]) {
    for (let r = 0; r < rows; r++) {
      const cuts = r % 2 ? [0, 0.5, 1] : [0, 0.28, 0.74, 1];
      for (let c = 0; c + 1 < cuts.length; c++) {
        const w = (cuts[c + 1] - cuts[c]) * TILE;
        const rh = h / rows;
        const tone = new THREE.Color(stone.wall).multiplyScalar(0.8 + rnd() * 0.32);
        const b = mesh(block(w - 0.02, rh - 0.02, 0.1, 0.018), rough(tone, { grain: 0.4, size: 7 }));
        const along = (cuts[c] + cuts[c + 1]) / 2 - 0.5;
        const out = TILE / 2 - 0.05 + rnd() * 0.014 - 0.007;
        b.position.set(front ? along * TILE : out, rh * (r + 0.5), front ? out : along * TILE);
        if (!front) b.rotation.y = Math.PI / 2;
        g.add(b);
      }
    }
  }
  const cap = rough(stone.top, { grain: 0.22, size: 3 });
  g.add(mesh(new THREE.BoxGeometry(TILE, 0.03, TILE), cap, 0, h - 0.005, 0));
  if (!tall) return g;
  const f = TILE / 2;
  if (depth < 3) {
    const frost = ice();
    for (let i = 0; i < 6; i++) {
      const len = 0.07 + rnd() * rnd() * 0.32;
      const at = rnd() - 0.5;
      const cone = mesh(new THREE.ConeGeometry(0.022, len, 6), frost, 0, h - len / 2 + 0.01, 0, Math.PI);
      if (i % 2) cone.position.set(at, cone.position.y, f + 0.012);
      else cone.position.set(f + 0.012, cone.position.y, at);
      g.add(cone);
    }
  } else if (v % 2 === 0) {
    // Fire in the cracks of the scorched stone
    const vein = new THREE.CatmullRomCurve3([[f + 0.012, 1.3, 0.1], [f + 0.012, 1.0, -0.06], [f + 0.012, 0.78, 0.08], [f + 0.012, 0.45, -0.1], [f + 0.012, 0.12, 0.02]].map((p) => new THREE.Vector3(...p)));
    g.add(mesh(new THREE.TubeGeometry(vein, 24, 0.014, 5), glow(0xff8a2e, 1.8)));
  }
  if (v === 1) {
    // A niche with a skull in it
    const dark = new THREE.MeshBasicMaterial({ color: 0x07080d });
    const arch = new THREE.Shape();
    arch.moveTo(-0.17, 0);
    arch.lineTo(-0.17, 0.26);
    arch.absarc(0, 0.26, 0.17, Math.PI, 0, true);
    arch.lineTo(0.17, 0);
    g.add(mesh(new THREE.ShapeGeometry(arch), dark, f + 0.016, 0.62, 0, 0, Math.PI / 2));
    const s = skull(1.25);
    s.position.set(f - 0.03, 0.63, 0);
    s.rotation.y = Math.PI / 2 - 0.35;
    g.add(s, mesh(new THREE.BoxGeometry(0.1, 0.04, 0.44), rough(stone.wall, { grain: 0.3 }), f + 0.01, 0.61, 0));
  }
  return g;
}

function floor(depth, v) {
  const { floor: color } = STONE[depth - 1];
  const rnd = dice(900 + depth * 57 + v * 13);
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(TILE, 0.02, TILE), rough(new THREE.Color(color).multiplyScalar(0.32), { grain: 0.2 }), 0, -0.05, 0));
  const cuts = v % 3 === 0 ? [[0, 0, 1, 1]] : v % 3 === 1 ? [[0, 0, 0.5, 1], [0.5, 0, 1, 1]] : [[0, 0, 0.55, 0.5], [0.55, 0, 1, 0.5], [0, 0.5, 0.42, 1], [0.42, 0.5, 1, 1]];
  for (const [x0, z0, x1, z1] of cuts) {
    const tone = new THREE.Color(color).multiplyScalar(0.8 + rnd() * 0.2);
    const s = mesh(block((x1 - x0) * TILE - 0.022, (z1 - z0) * TILE - 0.022, 0.06, 0.014), rough(tone, { grain: 0.42, size: 4 + rnd() * 2 }), ((x0 + x1) / 2 - 0.5) * TILE, -0.03 - rnd() * 0.012, ((z0 + z1) / 2 - 0.5) * TILE, -Math.PI / 2 + (rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.03);
    g.add(s);
  }
  if (v === 4) {
    const crack = new THREE.CatmullRomCurve3([[-0.4, 0, -0.1], [-0.15, 0, 0.02], [0, 0, -0.14], [0.2, 0, 0.06], [0.38, 0, 0.1]].map((p) => new THREE.Vector3(...p)));
    g.add(mesh(new THREE.TubeGeometry(crack, 24, 0.008, 4), new THREE.MeshBasicMaterial({ color: 0x0a0c13 })));
  }
  return g;
}

function pillar() {
  const stone = rough(0x8089a0, { grain: 0.35, size: 5 });
  const n = 40;
  // Fluted: the radius dips between ridges
  const g = new THREE.CylinderGeometry(0.31, 0.34, 2.2, n, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 - 0.075 * Math.max(0, Math.cos(a * 10));
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  const out = group(
    mesh(block(0.94, 0.16, 0.94, 0.03), stone, 0, 0.08, 0),
    mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.12, 28), stone, 0, 0.22, 0),
    mesh(g, stone, 0, 1.36, 0),
    mesh(new THREE.CylinderGeometry(0.42, 0.33, 0.16, 28), stone, 0, 2.52, 0),
    mesh(block(0.9, 0.2, 0.9, 0.03), stone, 0, 2.7, 0),
  );
  const frost = ice();
  const rnd = dice(44);
  for (let i = 0; i < 9; i++) {
    const len = 0.08 + rnd() * 0.22;
    const at = (rnd() - 0.5) * 0.8;
    out.add(mesh(new THREE.ConeGeometry(0.024, len, 6), frost, i % 2 ? at : 0.43, 2.62 - len / 2, i % 2 ? 0.43 : at, Math.PI));
  }
  return out;
}

function coffin() {
  const stone = rough(0x8d96aa, { grain: 0.35, size: 5 });
  const lid = rough(0xa2abbe, { grain: 0.3, size: 5 });
  const carve = rough(0x5a6379, { grain: 0.2 });
  const top = new THREE.Group();
  top.add(mesh(block(0.74, 0.1, 1.34, 0.03), lid), mesh(block(0.09, 0.03, 0.86, 0.01), carve, 0, 0.055, 0), mesh(block(0.4, 0.03, 0.09, 0.01), carve, 0, 0.055, -0.18));
  top.position.set(0.05, 0.5, 0.03);
  top.rotation.y = 0.09;
  const g = group(
    mesh(block(0.78, 0.1, 1.36, 0.02), stone, 0, 0.05, 0),
    mesh(block(0.64, 0.36, 1.22, 0.02), stone, 0, 0.27, 0),
    mesh(new THREE.BoxGeometry(0.56, 0.02, 1.12), new THREE.MeshBasicMaterial({ color: 0x06070c }), 0, 0.452, 0),
    top,
  );
  for (const z of [-0.36, 0, 0.36]) g.add(mesh(block(0.02, 0.22, 0.24, 0.008), carve, 0.325, 0.27, z));
  for (const x of [-0.15, 0.15]) g.add(mesh(block(0.2, 0.22, 0.02, 0.008), carve, x, 0.27, 0.615));
  return g;
}

/** Burning coals, heaped. */
function coals(r, n, seed = 5) {
  const rnd = dice(seed);
  const g = new THREE.Group();
  const black = rough(0x241b1e, { grain: 0.4, size: 12 });
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const d = r * Math.sqrt((i + 0.5) / n);
    const hot = rnd() < 0.45;
    g.add(mesh(new THREE.IcosahedronGeometry(0.045 + rnd() * 0.03, 0), hot ? glow(rnd() < 0.5 ? 0xff6a1c : 0xffa83c, 1.3) : black, Math.cos(a) * d, (1 - d / r) * r * 0.28, Math.sin(a) * d, rnd() * 3, rnd() * 3));
  }
  return g;
}

async function brazier() {
  const g = group(await model('/Cauldron.gltf', [0.72, 0.7, 0.72], (m) => { m.color.set(0xa0a4b4); return m; }, 0.5));
  const c = coals(0.25, 18);
  c.position.y = 0.44;
  g.add(c);
  return g;
}

async function altar() {
  const stone = rough(0x776468, { grain: 0.38, size: 5 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a63f, roughness: 0.4, metalness: 0.3, emissive: 0x3a2206, emissiveIntensity: 0.5 });
  const red = new THREE.MeshStandardMaterial({ color: 0x8e1f2b, roughness: 0.9, side: DS });
  const g = group(
    mesh(block(1.5, 0.18, 1.3, 0.03), stone, 0, 0.09, 0),
    mesh(block(1.1, 0.6, 0.78, 0.03), stone, 0, 0.48, 0),
    mesh(block(1.3, 0.14, 0.96, 0.03), stone, 0, 0.85, 0),
    mesh(block(0.62, 0.012, 1.0, 0.004), red, 0, 0.925, 0),
    mesh(block(0.62, 0.52, 0.012, 0.004), red, 0, 0.67, 0.495),
    mesh(block(0.62, 0.035, 0.016, 0.004), gold, 0, 0.42, 0.5),
    mesh(block(0.035, 0.26, 0.016, 0.004), gold, 0, 0.68, 0.505),
    mesh(block(0.17, 0.035, 0.016, 0.004), gold, 0, 0.73, 0.505),
  );
  const c = coals(0.3, 34, 9);
  c.position.y = 0.95;
  g.add(c);
  for (const [x, z] of [[0.5, 0.34], [0.5, -0.34]]) {
    const s = skull(1.1);
    s.position.set(x, 0.92, z);
    s.rotation.y = 0.5;
    g.add(s);
  }
  return g;
}

function bones() {
  const bone = rough(0xd5cfb8, { grain: 0.2, size: 12 });
  const g = new THREE.Group();
  const rnd = dice(71);
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Group();
    const len = 0.2 + rnd() * 0.14;
    b.add(mesh(new THREE.CylinderGeometry(0.017, 0.017, len, 7), bone, 0, 0, 0, 0, 0, Math.PI / 2));
    for (const s of [-1, 1]) for (const k of [-1, 1]) b.add(mesh(new THREE.SphereGeometry(0.024, 8, 6), bone, (s * len) / 2, 0, k * 0.016));
    b.position.set((rnd() - 0.5) * 0.5, 0.025 + i * 0.006, (rnd() - 0.5) * 0.4);
    b.rotation.y = rnd() * 3.14;
    g.add(b);
  }
  const s = skull(1.15);
  s.position.set(-0.12, 0.0, 0.1);
  s.rotation.set(0.1, 0.4, 0.2);
  g.add(s);
  return g;
}

async function candles() {
  const g = new THREE.Group();
  const flame = new THREE.MeshBasicMaterial({ color: 0xfff0b8 });
  const halo = new THREE.MeshBasicMaterial({ color: 0xffb23e });
  g.add(mesh(new THREE.CylinderGeometry(0.21, 0.24, 0.02, 20), rough(0xcabf9f, { grain: 0.15 }), 0, 0.01, 0));
  for (const [x, z, h] of [[-0.11, 0.06, 1.7], [0.03, -0.07, 2.7], [0.12, 0.08, 1.3]]) {
    const c = await model('/Candle_1.gltf', [0.95, h, 0.95], (m) => { m.emissive = new THREE.Color(0x6a4a1c); m.emissiveIntensity = 0.5; return m; }, x * 9);
    c.position.set(x, 0.015, z);
    const top = 0.13 * h + 0.03;
    const f = mesh(new THREE.SphereGeometry(0.02, 8, 8), halo, x, top + 0.025, z);
    f.scale.y = 2.2;
    const core = mesh(new THREE.SphereGeometry(0.012, 8, 8), flame, x + 0.008, top + 0.018, z + 0.008);
    core.scale.y = 2;
    g.add(c, f, core);
  }
  return g;
}

async function rubble() {
  const g = new THREE.Group();
  const rnd = dice(23);
  for (let i = 0; i < 8; i++) {
    const r = await model(`/Rock_Medium_${(i % 3) + 1}.gltf`, 0.035 + rnd() * 0.055, (m) => {
      if (m.map) m.map = recolour(m.map.image, (h, s, l) => [0.62, 0.1, l], 256);
      m.color.set(0xb9bfd0);
      return m;
    }, rnd() * 6);
    r.position.set((rnd() - 0.5) * 0.55, -0.01, (rnd() - 0.5) * 0.5);
    g.add(r);
  }
  return g;
}

/** Steps climbing to a doorway full of pale light. */
function stairsUp() {
  const n = 6;
  const size = 1.25;
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const h = (i + 1) * 0.2;
    const tone = new THREE.Color(0x626b80).lerp(new THREE.Color(0xc8d4ea), i / (n - 1));
    g.add(mesh(block(size, h, size / n + 0.004, 0.012), rough(tone, { grain: 0.3, size: 6 }), 0, h / 2, size / 2 - ((i + 0.5) * size) / n));
  }
  const frame = rough(0x7d879d, { grain: 0.35 });
  const back = -size / 2;
  for (const s of [-1, 1]) g.add(mesh(block(0.18, 2.3, 0.2, 0.02), frame, s * 0.56, 1.15, back));
  g.add(mesh(block(1.4, 0.2, 0.24, 0.02), frame, 0, 2.36, back));
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const x = c.getContext('2d');
  const grad = x.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#9fc2ee');
  grad.addColorStop(1, '#f4faff');
  x.fillStyle = grad;
  x.fillRect(0, 0, 4, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  g.add(mesh(new THREE.PlaneGeometry(1.0, 1.1), new THREE.MeshBasicMaterial({ map: t }), 0, 1.73, back + 0.02));
  const light = new THREE.PointLight(0xcfe4ff, 3.5, 3);
  light.position.set(0, 1.8, back + 0.5);
  g.add(light);
  return g;
}

export const CRYPT = {
  crypt_pillar: [pillar, [36, 16]],
  crypt_coffin: [coffin, [40, 18]],
  crypt_brazier: [brazier, [22, 10]],
  crypt_altar: [altar, [56, 25]],
  crypt_bones: [bones, [17, 7]],
  crypt_candles: [candles, [13, 6]],
  crypt_rubble: [rubble, [18, 8]],
  stairs_up: [stairsUp, [46, 20]],
  stairs_down: [() => stairsDown(0.62, 0.18, 0x666f82, false), null],
};
for (const d of [1, 2, 3]) {
  for (let v = 0; v < 4; v++) for (const tall of [true, false]) CRYPT[`crypt_wall_${d}_${tall ? 't' : 'l'}_${v}`] = [() => wall(d, tall, v), null];
  for (let v = 0; v < 6; v++) CRYPT[`crypt_floor_${d}_${v}`] = [() => floor(d, v), null];
}

