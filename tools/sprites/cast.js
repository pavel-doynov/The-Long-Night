import * as THREE from 'three';
import { Figure, library } from './figure.js';
import { fitGear, GEAR_LAYERS } from './gear.js';
import { MONSTER_SHEETS } from './monsters.js';
import { image, recolour } from './stage.js';

export { bishop, caroler, ghoul, snowman, wolf } from './monsters.js';

/* The characters: which models they're made of, what they wear, and how they move. */

export const ease = (t) => t * t * (3 - 2 * t);
export const lerp = (a, b, t) => a + (b - a) * t;
const upper = (b) => !/^(root|pelvis|thigh|calf|foot|ball)/.test(b);
const rightArm = (b) => /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_.*r$/.test(b) || /_r$/.test(b) && !/^(thigh|calf|foot|ball)/.test(b);

/** Keep only the triangles moved by the given bones: the head of a full body, say. */
export function keepOnly(mesh, test) {
  const g = mesh.geometry.clone();
  const { skinIndex, skinWeight } = g.attributes;
  const names = mesh.skeleton.bones.map((b) => b.name);
  const ok = (v) => {
    let best = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(v, k) > skinWeight.getComponent(v, best)) best = k;
    return test(names[skinIndex.getComponent(v, best)]);
  };
  const idx = g.index.array;
  const keep = [];
  for (let i = 0; i < idx.length; i += 3) if (ok(idx[i]) && ok(idx[i + 1]) && ok(idx[i + 2])) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  g.setIndex(keep);
  mesh.geometry = g;
}

/** Make a limb thinner by drawing its skin in toward the bone. `bones` are [from, to] pairs. */
export function slim(mesh, bones, k) {
  const { skeleton } = mesh;
  const g = mesh.geometry.clone();
  const { position, skinIndex, skinWeight } = g.attributes;
  const where = (name) => {
    const i = skeleton.bones.findIndex((b) => b.name === name);
    return { i, p: new THREE.Vector3().setFromMatrixPosition(skeleton.boneInverses[i].clone().invert()) };
  };
  const parts = bones.map(([a, b]) => ({ a: where(a), b: where(b) }));
  const v = new THREE.Vector3();
  const near = new THREE.Vector3();
  for (let n = 0; n < position.count; n++) {
    for (const { a, b } of parts) {
      let w = 0;
      for (let j = 0; j < 4; j++) if (skinIndex.getComponent(n, j) === a.i) w += skinWeight.getComponent(n, j);
      if (w < 0.01) continue;
      v.fromBufferAttribute(position, n);
      new THREE.Line3(a.p, b.p).closestPointToPoint(v, true, near);
      v.lerp(near, (1 - k) * w);
      position.setXYZ(n, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  mesh.geometry = g;
}

/** Fasten something to a bone, placed in the model's own space while it stands in its rest pose. */
export function fasten(fig, obj, bone) {
  fig.root.updateMatrixWorld(true);
  fig.root.add(obj);
  obj.traverse((o) => o.isMesh && (o.castShadow = o.receiveShadow = true));
  fig.bones[bone][0].attach(obj);
}

export const cloth = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide, ...extra });

/** A hanging sheet of cloth around the body, open at the front. Its shape is worked out for every pose. */
/** How far a leg reaches the cloth round it: up and down, to the side, and how thick it is in its boot. */
const WRAP = { height: 0.2, width: 0.15, leg: 0.1 };

export class Drape {
  constructor(mat, { top, bottom, rTop, rBottom, open, flat = 0.75, cols = 36, rows = 18, hem, rag = 0 }) {
    Object.assign(this, { top, bottom, rTop, rBottom, open, flat, cols, rows, rag });
    this.geo = new THREE.PlaneGeometry(1, 1, cols, rows);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    if (hem) {
      // A pale, frosted hem.
      const col = new Float32Array(this.geo.attributes.position.count * 3);
      for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
        const k = Math.max(0, (r / rows - 0.7) / 0.3) ** 1.6;
        const edge = c === 0 || c === cols ? 1 : 0;
        const b = new THREE.Color(mat.color).lerp(new THREE.Color(hem), Math.min(1, k + edge * 0.6));
        b.toArray(col, (r * (cols + 1) + c) * 3);
      }
      this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.mesh.material = Object.assign(mat.clone(), { vertexColors: true });
      this.mesh.material.color.set(0xffffff);
    }
  }

  /** Where its hem is now: middle, half its width and half its depth. */
  hem() {
    const pos = this.geo.attributes.position;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y = 0;
    for (let c = 0; c <= this.cols; c++) {
      const i = this.rows * (this.cols + 1) + c;
      x0 = Math.min(x0, pos.getX(i)); x1 = Math.max(x1, pos.getX(i));
      z0 = Math.min(z0, pos.getZ(i)); z1 = Math.max(z1, pos.getZ(i));
      y += pos.getY(i) / (this.cols + 1);
    }
    return { x: (x0 + x1) / 2, y, z: (z0 + z1) / 2, w: (x1 - x0) / 2, d: (z1 - z0) / 2 };
  }

  /**
   * @param blow how far it trails behind @param wave 0..1 phase of the ripple @param at centre of the top edge
   * @param clear points the back of it is swept behind (an open cape over her legs)
   * @param wrap points it must go round, all the way round (a closed skirt round her striding legs)
   */
  shape({ at, blow = 0, wave = 0, ripple = 0.02, lean = 0, clear = [], wrap = [] }) {
    const pos = this.geo.attributes.position;
    const len = this.top - this.bottom;
    for (let r = 0; r <= this.rows; r++) {
      const v = r / this.rows;
      for (let c = 0; c <= this.cols; c++) {
        // Angle around her: 0 = straight behind.
        const a = lerp(-1, 1, c / this.cols) * (Math.PI - this.open * (1 + v * 0.35));
        const fold = Math.sin(a * 7 + wave * Math.PI * 2) * ripple * v + Math.sin(v * 6 - wave * Math.PI * 2) * blow * 0.12 * v;
        const rad = lerp(this.rTop, this.rBottom, Math.pow(v, 0.8)) + fold;
        const behind = Math.max(0, Math.cos(a));
        const x = at.x + Math.sin(a) * rad;
        let z = at.z - Math.cos(a) * rad * this.flat - blow * v * v * (0.45 + behind * 0.55) + lean * v;
        const torn = this.rag * v ** 6 * (0.5 + 0.5 * Math.sin(c * 2.7) * Math.cos(c * 1.3));
        const y = at.y - v * len + blow * blow * v * v * 0.35 + Math.abs(fold) * 0.3 + torn;
        const base = z;
        // Swept back over the legs instead of through them.
        if (behind > 0) for (const p of clear) {
          const near = Math.max(0, 1 - Math.hypot((x - p.x) / 0.3, (y - p.y) / 0.34));
          const want = p.z - 0.13;
          if (near > 0 && z > want) z = Math.max(lerp(z, want, Math.min(1, near * 1.6)), base - 0.34);
        }
        // Pushed out wherever a leg would poke through, so a stride swings the cloth instead.
        let out = 1;
        const ox = x - at.x;
        const oz = z - at.z;
        const from = Math.hypot(ox, oz);
        if (from > 1e-6) for (const p of wrap) {
          const ux = ox / from;
          const uz = oz / from;
          const dx = p.x - at.x;
          const dz = p.z - at.z;
          const side = Math.abs(dx * -uz + dz * ux);
          const near = Math.max(0, 1 - Math.abs(y - p.y) / WRAP.height) * Math.max(0, 1 - side / WRAP.width);
          const want = dx * ux + dz * uz + WRAP.leg;
          if (near > 0 && want > from * out) out = Math.max(out, lerp(1, want / from, Math.min(1, near * 1.8)));
        }
        pos.setXYZ(r * (this.cols + 1) + c, at.x + ox * out, y, at.z + oz * out);
      }
    }
    pos.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

export function witchHat() {
  const felt = cloth(0x3a548f);
  const band = cloth(0x9fdcff, { emissive: 0x2a6fae, emissiveIntensity: 0.5 });
  const hat = new THREE.Group();
  // Brim: a wide disc that dips and lifts as it goes round.
  const brim = new THREE.CylinderGeometry(0.285, 0.295, 0.022, 40, 1);
  const cone = new THREE.CylinderGeometry(0.012, 0.142, 0.52, 28, 14, true);
  const bp = brim.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const a = Math.atan2(bp.getZ(i), bp.getX(i));
    const r = Math.hypot(bp.getX(i), bp.getZ(i)) / 0.285;
    bp.setY(i, bp.getY(i) + (Math.sin(a * 2 + 0.6) * 0.028 - 0.035) * r * r);
  }
  brim.computeVertexNormals();
  const cp = cone.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const k = (cp.getY(i) + 0.26) / 0.52;
    const crease = 1 + Math.sin(k * 17) * 0.06 * k;
    cp.setXYZ(i, cp.getX(i) * crease + k * k * 0.05, cp.getY(i) - k * k * k * 0.07, cp.getZ(i) * crease - k * k * 0.17);
  }
  cone.computeVertexNormals();
  const c = new THREE.Mesh(cone, felt);
  c.position.y = 0.26;
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.139, 0.147, 0.055, 28, 1, true), band);
  b.position.y = 0.04;
  hat.add(new THREE.Mesh(brim, felt), c, b);
  return hat;
}

export function staff() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4c36, roughness: 0.9 });
  const ice = new THREE.MeshStandardMaterial({ color: 0x9fe6ff, emissive: 0x58c8ff, emissiveIntensity: 1.1, roughness: 0.2, flatShading: true });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 1.5, 10), wood);
  shaft.position.y = 0.05;
  g.add(shaft);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3([[0, 0.78, 0], [0.1, 0.86, 0], [0.11, 0.98, 0], [0.045, 1.08, 0]].map((p) => new THREE.Vector3(...p)));
    const prong = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.016, 6), wood);
    prong.rotation.y = a;
    g.add(prong);
  }
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.085), ice);
  gem.scale.y = 1.7;
  gem.position.y = 0.99;
  g.add(gem);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

/**
 * Where in the jog to be, `u` of the way through a cycle. The clip whips each foot back and then
 * hangs in the air, which looks like a stutter at walking pace: linger on the steps instead, and
 * hurry through the hang.
 */
function evenStep(u) {
  const half = Math.floor(u * 2);
  const h = u * 2 - half;
  const a = 0.45;
  const w = h - (a / (2 * Math.PI)) * (Math.sin(2 * Math.PI * (h - 0.3)) + Math.sin(2 * Math.PI * 0.3));
  return (half + w) / 2;
}

export async function witch() {
  const clips = await library();
  const f = await Figure.from('Outfits/Female_Ranger.gltf', 'Godot - UE/Superhero_Female_FullBody.gltf', 'Rigged to Head Bone/glTF (Godot -Unreal)/Hair_Long.gltf');
  f.root.scale.setScalar(0.95);

  // Forest greens and browns become frost blue, navy and grey leather.
  const outfit = recolour(await image('Outfits/T_Ranger_BaseColor.png'), (h, s, l) => {
    if (h > 0.19 && h < 0.5) return [0.59, Math.min(0.45, s * 0.6), Math.min(0.92, l * 2.3 + 0.2)];
    return [0.6, s * 0.3, Math.min(0.9, l * 1.25 + 0.07)];
  });
  const skin = recolour(await image('Base Characters/Textures/T_Superhero_Female_Light_BaseColor.png'), (h, s, l) => [h, s * 0.6, Math.min(1, l * 1.08 + 0.04)]);
  const hair = recolour(await image('Origin at 0/glTF (Godot)/T_Hair_2_BaseColor.png'), (h, s, l) => [0.07, 0.55, Math.min(0.6, 0.16 + l * 0.75)]);
  f.root.traverse((o) => {
    if (!o.isMesh) return;
    if (/Hood|Pauldron/.test(o.name)) o.visible = false;
    o.material = o.material.clone();
    const n = o.material.name;
    if (n === 'MI_Ranger') o.material.map = outfit;
    else if (/Superhero_Female/.test(n)) {
      o.material.map = skin;
      // Her face is in the shade of the brim: lift it a little so it can be read.
      o.material.emissive.set(0xffffff);
      o.material.emissiveMap = skin;
      o.material.emissiveIntensity = 0.6;
      if (o.isSkinnedMesh) keepOnly(o, (b) => /^(Head|neck)/.test(b));
    } else if (/Hair/.test(n)) o.material.map = hair;
    else if (/Eye/.test(n)) o.material.color.set(0x9fd8ff);
  });

  // What she can wear goes on before her head is scaled up, so hats grow with it.
  const own = [];
  f.root.traverse((o) => o.isMesh && own.push(o));
  const gear = await fitGear(f, own);
  const hatTip = new THREE.Quaternion();

  f.scaleBone('Head', 1.2);

  const cape = new Drape(cloth(0x46639c), { top: 1.46, bottom: 0.26, rTop: 0.17, rBottom: 0.43, open: 1.05, hem: 0xcfe2f6 });
  const coat = new Drape(cloth(0x5d7099), { top: 1.02, bottom: 0.46, rTop: 0.15, rBottom: 0.25, open: 0.5, flat: 0.85 });
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.042, 10, 26), cloth(0x2f4a86, { roughness: 1 }));
  collar.rotation.x = Math.PI / 2 - 0.25;
  collar.scale.set(1.15, 0.95, 1.1);
  const neck = f.at('neck_01');
  collar.position.set(0, neck.y - 0.055, neck.z - 0.015);
  fasten(f, collar, 'spine_03');
  coat.mesh.name = 'coat';
  cape.mesh.name = 'cape';
  collar.name = 'collar';
  f.root.add(cape.mesh, coat.mesh);
  // Her cape, coat and collar are a layer of their own, worn when nothing else is: a new coat
  // must cover them, not have them poke out from under it.
  const overcoat = [cape.mesh, coat.mesh, collar];
  gear.pieces.chest_witch = { key: 'chest_witch', slot: 'chest', objects: overcoat };
  let wearsOvercoat = false;

  // Her body is everything showing now: the gear is all put away.
  const body = [];
  // (Only what can be seen: the parts inside a put-away hat count as put away too.)
  f.root.traverseVisible((o) => o.isMesh && !overcoat.includes(o) && body.push(o));
  const holdout = new THREE.MeshBasicMaterial({ colorWrite: false });
  let showing = null;
  /**
   * Photograph her body (`null`), or one piece of gear on its own. Then her body still hides what
   * it's in front of, without showing itself.
   */
  const show = (key) => {
    showing = key;
    const piece = key && gear.pieces[key];
    for (const m of body) {
      m.userData.own ??= m.material;
      m.material = piece ? holdout : m.userData.own;
      // She must be drawn before the piece: once a pixel is painted she can't take it back.
      m.renderOrder = piece ? -1 : 0;
      m.userData.hidden = !!piece?.replaces?.test(m.name);
    }
    for (const p of Object.values(gear.pieces)) for (const o of p.objects) o.visible = p === piece;
    // Behind a hat or a staff, her overcoat still hides what it's in front of.
    wearsOvercoat = !!piece && (piece.key === 'chest_witch' || piece.slot !== 'chest');
    for (const o of overcoat) {
      o.userData.own ??= o.material;
      o.material = piece && piece.key !== 'chest_witch' ? holdout : o.userData.own;
      o.renderOrder = piece && piece.key !== 'chest_witch' ? -1 : 0;
    }
  };
  show(null);
  /**
   * Whether the piece shown (or one hand of it, `side`) is further from the eye than her middle: it's
   * drawn under her coat then.
   */
  const behind = (cam, side = null) => {
    const piece = showing && gear.pieces[showing];
    if (!piece) return false;
    const box = new THREE.Box3();
    for (const o of side ? piece.sides[side] : piece.objects) box.expandByObject(o);
    const mid = f.bones.spine_02[0].getWorldPosition(new THREE.Vector3());
    const at = box.getCenter(new THREE.Vector3());
    const toEye = cam.getWorldDirection(new THREE.Vector3()).negate();
    return at.sub(mid).dot(toEye) < -0.03;
  };

  /** Lift the staff arm: `raise` overhead, `thrust` toward the target. */
  const arms = (raise, thrust, walk, phase = 0) => {
    // The staff arm still swings as she walks, only less than the free one.
    const swing = -Math.cos((phase - 0.04) * Math.PI * 2) * walk * (1 - raise);
    f.apply(clips.Idle_Loop, 0, { only: rightArm, weight: 1 - 0.3 * walk });
    f.turn('upperarm_r', -0.5 - swing * 0.24 - raise * 1.75 - thrust * 0.85, 0, -0.42 + raise * 0.5);
    f.turn('lowerarm_r', -0.75 - swing * 0.2 + raise * 0.55 + thrust * 0.65, 0, 0);
    if (raise > 0) {
      f.turn('upperarm_l', -0.35 * raise, 0, 0.75 * raise);
      f.turn('Head', -0.22 * raise);
    }
    if (thrust > 0) {
      f.turn('spine_02', 0.12 * thrust, 0.35 * thrust, 0);
      f.turn('Head', 0, -0.3 * thrust, 0);
      f.turn('upperarm_l', 0.35 * thrust, 0, 0.25 * thrust);
    }
  };

  const dress = ({ walk = 0, phase = 0, raise = 0, thrust = 0, down = 0 }) => {
    const legs = [];
    for (const s of ['l', 'r']) {
      const j = ['thigh', 'calf', 'foot', 'ball'].map((b) => f.at(`${b}_${s}`));
      for (let i = 0; i < 3; i++) for (const k of [0, 0.5]) legs.push(j[i].clone().lerp(j[i + 1], k));
      legs.push(j[3]);
    }
    const hips = f.at('pelvis');
    const nk = f.at('neck_01');
    cape.mesh.visible = coat.mesh.visible = wearsOvercoat && down < 0.35;
    collar.visible = wearsOvercoat;
    for (const m of body) if (m.userData.hidden) m.visible = false;
    // Two beats a cycle: cloth and hat follow the body a little late.
    const step = Math.sin((phase - 0.08) * Math.PI * 4);
    hatTip.setFromAxisAngle(new THREE.Vector3(1, 0, 0), step * 0.07 * walk);
    gear.dress({ walk, phase, raise, thrust, down, step, legs, hips, sway: hatTip });
    cape.shape({ at: new THREE.Vector3(nk.x, nk.y - 0.03, nk.z), blow: 0.08 + walk * (0.5 + step * 0.1) + raise * 0.1, wave: walk ? phase * 2 : phase, ripple: 0.022 + walk * 0.016, clear: legs });
    coat.shape({ at: new THREE.Vector3(hips.x, hips.y + 0.1, hips.z), blow: walk * (0.2 + step * 0.07), wave: walk ? phase * 2 + 0.4 : phase, ripple: 0.012, clear: legs });
  };

  const pose = (anim, t, amount = 0) => {
    f.reset();
    if (anim === 'idle') {
      f.apply(clips.Idle_Loop, t);
      f.apply(clips.Walk_Loop, 0, { only: (b) => /^(thigh|calf)/.test(b), weight: 0.35 });
      arms(0, 0, 0);
      dress({ phase: t });
    } else if (anim === 'move' || anim === 'moveraise' || anim === 'ease') {
      // `ease` is half way between standing and moving, for setting off and stopping.
      const walk = anim === 'ease' ? 0.5 : 1;
      if (walk < 1) f.apply(clips.Idle_Loop, 0);
      f.apply(clips.Walk_Loop, t, { weight: walk });
      // Somewhere between a walk and a run, or she'd take giant strides.
      f.apply(clips.Jog_Fwd_Loop, evenStep(t), { weight: 0.45 * walk });
      const twist = Math.cos(t * Math.PI * 2) * walk;
      f.turn('spine_01', -0.08 * walk);
      f.turn('spine_03', 0, twist * 0.12, 0);
      f.turn('Head', 0, -twist * 0.1, 0);
      arms(amount, 0, walk, t);
      dress({ walk, phase: t, raise: amount });
    } else if (anim === 'thrust' || anim === 'raise') {
      f.apply(clips.Idle_Loop, 0);
      f.apply(clips.Walk_Loop, 0, { only: (b) => /^(thigh|calf)/.test(b), weight: 0.35 });
      arms(anim === 'raise' ? t : 0, anim === 'thrust' ? t : 0, 0);
      dress({ raise: anim === 'raise' ? t : 0, thrust: anim === 'thrust' ? t : 0 });
    } else {
      f.apply(clips.Death01, t);
      dress({ down: t });
    }
  };
  return {
    root: f.root,
    frame: { w: 190, h: 170, footX: 95, footY: 120 },
    pose,
    show,
    behind,
    /** Only this hand of the gloves shown, or both (`null`). */
    hand(side) {
      const sides = showing && gear.pieces[showing]?.sides;
      if (sides) for (const [s, objects] of Object.entries(sides)) for (const o of objects) o.visible = !side || s === side;
      return !!sides;
    },
    layers: GEAR_LAYERS,
    /** Where the shown weapon's tip is, if it has one, and the colour it glows. */
    get tip() {
      return (showing && gear.pieces[showing]?.tip) || null;
    },
    get glow() {
      return (showing && gear.pieces[showing]?.glow) ?? null;
    },
  };
}

/** Cracks with fire in them, over whatever the material already looks like. `scale` is 1 for someone human-sized. */
export function burning(m, heat = 1) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest;
        vec3 ch(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5); }
        float cracks(vec3 p) { vec3 i = floor(p), f = fract(p); float a = 9.0, b = 9.0;
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
            vec3 g = vec3(float(x), float(y), float(z)); vec3 r = g + ch(i + g) - f; float d = dot(r, r);
            if (d < a) { b = a; a = d; } else if (d < b) b = d; }
          return sqrt(b) - sqrt(a); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float crack = 1.0 - smoothstep(0.02, 0.12, cracks(vRest * vec3(5.0, 4.2, 5.0) + 3.7));
        float core = 1.0 - smoothstep(0.1, 0.42, length(vRest - vec3(0.0, 1.12, 0.05)));
        float ends = smoothstep(0.42, 0.75, abs(vRest.x)) + smoothstep(0.4, 0.1, vRest.y);
        totalEmissiveRadiance += vec3(1.0, 0.25, 0.03) * (crack * (0.3 + core * 2.2) + ends * 0.04) * ${heat.toFixed(2)};`);
  };
  m.customProgramCacheKey = () => `coal${heat}`;
}

export async function imp() {
  const clips = await library();
  const f = await Figure.from('Imp.glb');
  f.root.scale.setScalar(0.56);
  // Red skin burns down to coal; the cracks between stay hot.
  const coal = recolour(await image('Bestiary - Dungeon Monsters Kit[Standard]/Textures/T_Imp_BaseColor_1.png'), (h, s, l) => {
    const red = h < 0.06 || h > 0.93;
    if (red && s > 0.25) return [0.62, 0.12, l * 0.75 + 0.07];
    return [h, s * 0.6, l * 0.75];
  });
  f.root.traverse((o) => {
    if (!o.isMesh) return;
    if (/Mace/.test(o.name)) o.visible = false;
    const m = (o.material = o.material.clone());
    m.map = coal;
    m.roughness = 0.8;
    m.emissiveIntensity = 2.2;
    burning(m);
  });
  f.scaleBone('Head', 1.6);
  for (const b of ['hand_l', 'hand_r']) f.scaleBone(b, 1.35);

  const pose = (anim, t) => {
    f.reset();
    if (anim === 'idle') {
      f.apply(clips.Idle_Loop, t);
      f.turn('spine_01', 0.35);
      f.turn('Head', -0.3);
    } else if (anim === 'move') {
      f.apply(clips.Sprint_Loop, t);
      f.turn('Head', -0.35);
    } else if (anim === 'wind') {
      const k = ease(t);
      f.apply(clips.Idle_Loop, 0);
      f.apply(clips.Crouch_Idle_Loop, 0, { weight: 0.6 * k });
      f.turn('spine_02', -0.25 * k + 0.2);
      f.turn('upperarm_r', -2.5 * k, 0, -0.3 * k);
      f.turn('upperarm_l', -2.3 * k, 0, 0.3 * k);
    } else {
      const k = 1 - Math.pow(1 - t, 3);
      f.apply(clips.Jog_Fwd_Loop, 0.15);
      f.turn('spine_02', lerp(-0.1, 0.6, k));
      f.turn('Head', -0.4 * k);
      f.turn('upperarm_r', lerp(-2.5, -0.7, k), 0, -0.1);
      f.turn('upperarm_l', lerp(-2.3, -0.9, k), 0, 0.1);
    }
  };
  return { root: f.root, frame: { w: 120, h: 110, footX: 60, footY: 84 }, pose };
}

/** Every action to draw: how many moments of it, and from how many sides. */
export const SHEETS = {
  ...MONSTER_SHEETS,
  witch: {
    res: 1.5,
    yaws: 24,
    anims: {
      idle: { n: 12, at: (i) => ['idle', i / 12] },
      move: { n: 24, yaws: 32, at: (i) => ['move', i / 24] },
      ease: { n: 12, at: (i) => ['ease', i / 12] },
      thrust: { n: 6, at: (i) => ['thrust', (i + 1) / 6] },
      raise: { n: 6, at: (i) => ['raise', (i + 1) / 6] },
      moveraise: { n: 12, at: (i) => ['moveraise', i / 12, 1] },
      death: { n: 9, yaws: 12, at: (i) => ['death', i / 8] },
    },
  },
  imp: {
    res: 1.5,
    yaws: 16,
    stride: 1.1,
    middle: 18,
    anims: {
      idle: { n: 6, at: (i) => ['idle', i / 6] },
      move: { n: 10, at: (i) => ['move', i / 10] },
      wind: { n: 4, at: (i) => ['wind', (i + 1) / 4] },
      strike: { n: 5, at: (i) => ['strike', i / 4] },
    },
  },
};
