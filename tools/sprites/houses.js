import * as THREE from 'three';
import { load, makeCamera, makeScene, PX_UP, recolour, renderer, rough, save, snowy, toBlob } from './stage.js';

/*
 * Village houses, put together from 2 m wall pieces and squeezed onto the game's footprints.
 * In the game x runs down-right and y down-left; here those are x and z.
 */

/** Wall height is squeezed most, so houses don't tower over the street. */
const SY = 0.6;
const PAD = 46;

export const PLANS = {
  // Footprint in tiles, then size in metres: long side, gable side.
  house_4x3: { w: 4, h: 3, L: 6, D: 4, front: ['Window', 'Door', 'Window'], side: ['Window', 'Straight'], wall: 'Plaster', tint: 0xe3d3bd, roof: 'Roof_RoundTiles_4x6', chimney: [1.2, -0.75] },
  house_3x3: { w: 3, h: 3, L: 4, D: 4, front: ['Door', 'Window'], side: ['Straight', 'Window'], wall: 'UnevenBrick', tint: 0xc9c2c4, roof: 'Roof_RoundTiles_4x4', chimney: [0.8, -0.75] },
};
/** The kit's rough masonry, for surfaces it has no piece for. `size` is repeats per tile. */
async function brickwork(tint, size) {
  const g = (await load('/Wall_UnevenBrick_Straight.gltf')).scene;
  let m;
  g.traverse((o) => o.isMesh && /UnevenBrick/.test(o.material.name) && (m = o.material.clone()));
  for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) {
    m[k] = m[k].clone();
    m[k].wrapS = m[k].wrapT = THREE.RepeatWrapping;
    m[k].repeat.set(size, size);
    m[k].needsUpdate = true;
  }
  m.color.set(tint);
  return m;
}

const WALL = { Window: 'Window_Wide_Flat', Door: 'Door_Flat', Straight: 'Straight' };

let mats;
/** One dressed-for-winter copy of each material in the kit. */
function winter(m, tint, glass = 0xffa23c) {
  mats ??= new Map();
  const key = m.name + tint + glass;
  if (mats.has(key)) return mats.get(key);
  let out = m.clone();
  if (/Glass/.test(m.name)) {
    out = new THREE.MeshStandardMaterial({ color: 0x5a3010, emissive: glass, emissiveIntensity: 1.15 });
  } else if (/RoundTiles/.test(m.name)) {
    if (m.map) out.map = recolour(m.map.image, (h, s, l) => [0.62, s * 0.22, l * 0.62]);
    out = snowy(out, { from: 0.42, to: 0.66 });
  } else {
    if (/Plaster|Brick/.test(m.name)) out.color.set(tint);
    if (/RockTrim/.test(m.name) && glass !== 0xffa23c) out.color.set(0x646b7e);
    if (/Wood/.test(m.name)) out.color.set(0xb79a86);
    out = snowy(out, { from: 0.72, to: 0.9 });
  }
  out.side = THREE.DoubleSide;
  mats.set(key, out);
  return out;
}

async function piece(name, tint, glass) {
  const g = (await load(`/${name}.gltf`)).scene.clone(true);
  g.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.material = winter(o.material, tint, glass);
  });
  return g;
}

function wreath() {
  const g = new THREE.Group();
  const leaf = new THREE.MeshStandardMaterial({ color: 0x2f6b3c, roughness: 1, flatShading: true });
  const red = new THREE.MeshStandardMaterial({ color: 0xd02a3c, roughness: 0.7 });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 0), leaf);
    m.position.set(Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0);
    m.rotation.set(i, i * 2, 0);
    g.add(m);
    if (i % 6 === 2) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), red);
      b.position.set(Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0.09);
      g.add(b);
    }
  }
  for (const s of [-1, 1]) {
    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 4), red);
    bow.position.set(s * 0.11, -0.27, 0.09);
    bow.rotation.z = (s * Math.PI) / 2;
    g.add(bow);
  }
  return g;
}

async function build(plan) {
  const { w, h, L, D, tint } = plan;
  const g = new THREE.Group();
  const lights = [];
  // Metres to tiles, with the house's north corner at the origin.
  const sx = w / L;
  const sz = h / D;
  g.scale.set(sx, SY, sz);
  g.position.set(w / 2, 0, h / 2);
  const put = async (name, x, y, z, turn = 0) => {
    const p = await piece(name, tint);
    p.position.set(x, y, z);
    p.rotation.y = turn;
    g.add(p);
    return p;
  };
  const wall = async (kind, along, face) => {
    const front = face === 'front';
    const [x, z, turn] = front ? [along, D / 2, 0] : [L / 2, along, Math.PI / 2];
    await put(`Wall_${plan.wall}_${WALL[kind]}`, x, 0, z, turn);
    if (kind === 'Window') {
      await put('Window_Wide_Flat1', x, 0, z, turn);
      await put('WindowShutters_Wide_Flat_Open', x, 0, z, turn);
      const [tx, ty] = front ? [(x + L / 2) * sx, h] : [w, (z + D / 2) * sz];
      const z0 = 1.72 * SY * PX_UP;
      const out = (d) => (front ? { x: tx, y: ty + d } : { x: tx + d, y: ty });
      lights.push({ ...out(0.06), z: z0, color: 0xffb057, radius: 62, intensity: 0.85 });
      lights.push({ ...out(0.7), z: 0, color: 0xffb057, radius: 78, intensity: 0.4 });
    }
    if (kind === 'Door') {
      await put('DoorFrame_Flat_WoodDark', x, 0, z, turn);
      await put('Door_1_Flat', x - 0.51, 0, z - 0.02, turn);
      const wr = wreath();
      wr.position.set(x, 1.5, z + 0.13);
      g.add(wr);
    }
  };
  for (const [i, k] of plan.front.entries()) await wall(k, -L / 2 + 1 + i * 2, 'front');
  for (const [i, k] of plan.side.entries()) await wall(k, D / 2 - 1 - i * 2, 'side');
  // The two sides nobody sees still cast shadows.
  for (let i = 0; i < L / 2; i++) await put(`Wall_${plan.wall}_Straight`, -L / 2 + 1 + i * 2, 0, -D / 2, Math.PI);
  for (let i = 0; i < D / 2; i++) await put(`Wall_${plan.wall}_Straight`, -L / 2, 0, -D / 2 + 1 + i * 2, -Math.PI / 2);
  for (const [x, z] of [[-1, 1], [1, 1], [1, -1]]) await put('Corner_Exterior_Wood', (x * L) / 2, 0, (z * D) / 2);
  await put('Roof_Front_Brick4', L / 2, 3, 0, Math.PI / 2);
  await put(plan.roof, 0, 3, 0, Math.PI / 2);
  const [cx, cz] = plan.chimney;
  await put('Prop_Chimney2', cx, 4.3, cz);
  const chimney = { x: (cx + L / 2) * sx, y: (cz + D / 2) * sz, z: 7.3 * SY * PX_UP };

  // Icicles under the front eave.
  const ice = new THREE.MeshStandardMaterial({ color: 0xd8efff, roughness: 0.15, emissive: 0x7fa8c8, emissiveIntensity: 0.35 });
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let x = -L / 2 - 0.1; x < L / 2 + 0.5; x += 0.1 + rnd() * 0.22) {
    const len = 0.14 + rnd() * rnd() * 0.7;
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.045, len, 6), ice);
    m.rotation.x = Math.PI;
    m.position.set(x, 2.5 - len / 2, D / 2 + 0.72);
    g.add(m);
  }
  return { g, lights, chimney };
}

/**
 * The church: dark stone, red windows, and a tower over a door that stands open a crack.
 * Placed straight in tiles, each piece squeezed to fit.
 */
async function buildChurch({ w, h, tint }) {
  const g = new THREE.Group();
  const lights = [];
  const RED = 0xff3a1c;
  const put = async (name, at, scale, turn = 0) => {
    const p = await piece(name, tint, RED);
    const holder = new THREE.Group();
    holder.add(p);
    holder.position.set(...at);
    holder.rotation.y = turn;
    holder.scale.set(...scale);
    g.add(holder);
    return holder;
  };
  const side = Math.PI / 2;
  const WY = 0.56;
  // Nave: gable to the front-left, long wall to the front-right
  const windowOn = async (x, z, turn, sx, y = 0, sy = WY) => {
    await put('Wall_UnevenBrick_Window_Thin_Round', [x, y, z], [sx, sy, 1], turn);
    await put('Window_Thin_Round1', [x, y, z], [sx, sy, 1], turn);
  };
  for (const x of [0.75, 5.25]) await windowOn(x, h, 0, 0.75);
  for (const x of [2.25, 3.75]) await put('Wall_UnevenBrick_Straight', [x, 0, h], [0.75, WY, 1]);
  for (let i = 0; i < 5; i++) {
    const z = h - 0.7 - i * 1.4;
    if (i % 2 === 0) await windowOn(w, z, side, 0.7);
    else await put('Wall_UnevenBrick_Straight', [w, 0, z], [0.7, WY, 1], side);
    if (i % 2 === 0) {
      lights.push({ x: w + 0.06, y: z, z: 1.75 * WY * PX_UP, color: 0xff6a3a, radius: 62, intensity: 0.9, flicker: true });
      lights.push({ x: w + 0.8, y: z, z: 0, color: 0xff5a30, radius: 80, intensity: 0.45 });
    }
  }
  for (let i = 0; i < 4; i++) await put('Wall_UnevenBrick_Straight', [0.75 + i * 1.5, 0, 0], [0.75, WY, 1], Math.PI);
  for (let i = 0; i < 5; i++) await put('Wall_UnevenBrick_Straight', [0, 0, 0.7 + i * 1.4], [0.7, WY, 1], -side);
  for (const [x, z] of [[0, h], [w, h], [w, 0]]) await put('Corner_Exterior_Brick', [x, 0, z], [0.8, WY, 0.8], x ? side : 0);
  const eave = 3 * WY;
  // A plain stone gable: the kit's timbered one would run through the tower
  const peak = 2.55;
  const tri = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, peak)]);
  const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: false }), await brickwork(tint, 0.55));
  gable.position.set(w / 2, eave, h - 0.16);
  g.add(gable);
  await put('Roof_RoundTiles_8x10', [w / 2, eave, h / 2], [0.71, 0.46, 0.63]);

  // Tower, one storey on another
  const [tx, tz, half] = [w / 2, h - 0.95, 1.1];
  const TY = 0.6;
  for (let s = 0; s < 3; s++) {
    const y = s * 3 * TY;
    const front = tz + half;
    if (s === 0) {
      await put('Wall_UnevenBrick_Door_Round', [tx, y, front], [half, TY * 1.02, 1]);
      await put('DoorFrame_Round_Brick', [tx, y, front], [half, TY * 1.02, 1]);
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 64;
      const x = c.getContext('2d');
      const grad = x.createLinearGradient(0, 0, 0, 64);
      grad.addColorStop(0, '#2a0604');
      grad.addColorStop(1, '#ff5a22');
      x.fillStyle = grad;
      x.fillRect(0, 0, 8, 64);
      const inside = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c) }));
      inside.material.map.colorSpace = THREE.SRGBColorSpace;
      inside.position.set(tx, 0.72, front - 0.04);
      g.add(inside);
      const fire = new THREE.PointLight(0xff4a1a, 3, 3);
      fire.position.set(tx, 0.5, front + 0.5);
      g.add(fire);
      lights.push({ x: tx, y: h + 0.5, z: 12, color: 0xff3a1a, radius: 100, intensity: 0.95, flicker: true });
    } else await windowOn(tx, front, 0, half, y, TY);
    if (s === 0) await put('Wall_UnevenBrick_Straight', [tx + half, y, tz], [half, TY, 1], side);
    else await windowOn(tx + half, tz, side, half, y, TY);
    await put('Wall_UnevenBrick_Straight', [tx - half, y, tz], [half, TY, 1], -side);
    await put('Wall_UnevenBrick_Straight', [tx, y, tz - half], [half, TY, 1], Math.PI);
    for (const [x, z] of [[-1, 1], [1, 1], [1, -1]]) await put('Corner_Exterior_Brick', [tx + x * half, y, tz + z * half], [0.75, TY, 0.75], x > 0 ? side : 0);
    if (s > 0) {
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.28, 0.09, half * 2 + 0.28), rough(0x6f7686, { grain: 0.3, snow: { from: 0.7, to: 0.85 } }));
      ledge.position.set(tx, y, tz);
      g.add(ledge);
    }
  }
  for (const [x, y] of [[tx, h + 0.2], [tx + half + 0.05, tz]]) lights.push({ x, y, z: 4.5 * TY * PX_UP + 24, color: 0xff6a3a, radius: 54, intensity: 0.8, flicker: true });
  const top = 9 * TY;
  await put('Roof_Tower_RoundTiles', [tx, top - 0.02, tz], [0.5, 0.5, 0.5]);
  const iron = new THREE.MeshStandardMaterial({ color: 0x1b1e27, roughness: 0.6 });
  for (const [bw, bh, by] of [[0.07, 0.62, 3.5], [0.36, 0.07, 3.62]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.07), iron);
    b.position.set(tx, top + by, tz);
    b.rotation.y = Math.PI / 4;
    g.add(b);
  }
  return { g, lights, up: top + 4.3 };
}

const CHURCH = { w: 6, h: 7, tint: 0xc3cbe0, church: true };
export const house = (plan) => build(plan);
export const church = () => buildChurch(CHURCH);

export async function buildHouses(preview = false) {
  const meta = {};
  for (const [name, plan] of Object.entries({ ...PLANS, church_6x7: CHURCH })) {
    const { g, lights, chimney, up } = plan.church ? await buildChurch(plan) : await build(plan);
    const scene = makeScene();
    scene.add(g);
    const { w, h } = plan;
    const top = Math.round((up ?? (3 + 3.8) * SY) * PX_UP) + 40;
    const W = (w + h) * 32 + PAD * 2;
    const H = (w + h) * 16 + top + PAD;
    const ox = h * 32 + PAD;
    renderer.setPixelRatio(1);
    renderer.setSize(W * 3, H * 3, false);
    renderer.render(scene, makeCamera(W, H, ox, top, Math.PI / 4));

    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const P = (x, y) => [(x - y) * 32 + ox, (x + y) * 16 + top];
    const poly = (pts, fill) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    // It sits in the snow: a soft shadow under it, and drifts against the walls.
    ctx.filter = 'blur(7px)';
    poly([P(-0.2, -0.2), P(w + 0.4, -0.2), P(w + 0.4, h + 0.65), P(-0.2, h + 0.65)], 'rgba(6,8,18,0.5)');
    ctx.filter = 'none';
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(renderer.domElement, 0, 0, W, H);
    ctx.filter = 'blur(2px)';
    ctx.strokeStyle = 'rgba(232,240,250,0.95)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(...P(0, h + 0.08));
    ctx.lineTo(...P(w + 0.08, h + 0.08));
    ctx.lineTo(...P(w + 0.08, 0));
    ctx.stroke();
    await save(`${name}.${preview ? 'png' : 'webp'}`, await toBlob(c, preview ? 'image/png' : 'image/webp', 0.92), preview);
    meta[name] = { originX: ox / W, originY: top / H, lights, chimney };
  }
  if (!preview) await save('houses.json', JSON.stringify(meta));
  return meta;
}
