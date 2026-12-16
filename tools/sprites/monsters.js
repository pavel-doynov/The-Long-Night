import * as THREE from 'three';
import { burning, cloth, Drape, ease, fasten, keepOnly, lerp, slim } from './cast.js';
import { Figure, library } from './figure.js';
import { footfall, reach, strideOf } from './legs.js';
import { image, load, recolour, rough } from './stage.js';

/* The enemies. Poses: idle and move loop over t; wind draws back and strike follows through. */

const DS = THREE.DoubleSide;
const TAU = Math.PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const glow = (color, strength = 1.5) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: strength });
const ice = () => new THREE.MeshStandardMaterial({ color: 0xa9e2ff, emissive: 0x3d8fc4, emissiveIntensity: 0.5, roughness: 0.2, flatShading: true });
function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true;
  return m;
}
/** How far through raising and bringing down the arms a moment is. */
const blow = (anim, t) => ({
  raise: anim === 'wind' ? ease(t) : anim === 'strike' ? 1 - ease(Math.min(1, t * 2.6)) : 0,
  slam: anim === 'strike' ? ease(Math.min(1, t * 2.6)) * (1 - 0.6 * ease(Math.max(0, (t - 0.6) / 0.4))) : 0,
});

// -- Frost Wolf ----------------------------------------------------------------------------------

/** A gallop: how far each paw reaches from under its joint, and how much of the cycle it's planted. */
const GALLOP = { half: 0.19, stance: 0.22 };

export async function wolf() {
  const src = await load('FBX/Wolf.fbx');
  const body = src.scene;
  const mixer = new THREE.AnimationMixer(body);
  const clips = Object.fromEntries(src.animations.map((a) => [a.name.split('|')[1], mixer.clipAction(a)]));
  const size = 0.00152;
  const root = new THREE.Group();
  const lift = new THREE.Group();
  const turned = new THREE.Group();
  root.add(lift);
  lift.add(turned);
  turned.add(body);
  turned.scale.setScalar(size);
  // The file has it facing +x; the game's creatures face +z.
  turned.rotation.y = -Math.PI / 2;

  // Colour by height on the body: pale belly and legs, slate back.
  let coat;
  body.traverse((o) => {
    if (!o.isMesh) return;
    coat = o;
    const g = (o.geometry = o.geometry.clone());
    const p = g.attributes.position;
    o.updateMatrixWorld(true);
    const col = new Float32Array(p.count * 3);
    const v = new THREE.Vector3();
    const at = [];
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < p.count; i++) {
      o.getVertexPosition(i, v);
      v.applyMatrix4(o.matrixWorld);
      at.push(v.clone());
      lo = Math.min(lo, v.y);
      hi = Math.max(hi, v.y);
    }
    const pale = new THREE.Color(0x9fb0cf);
    const mid = new THREE.Color(0x65789c);
    const dark = new THREE.Color(0x37466a);
    const c = new THREE.Color();
    at.forEach((q, i) => {
      const k = (q.y - lo) / (hi - lo);
      if (k < 0.5) c.copy(pale).lerp(mid, k / 0.5);
      else c.copy(mid).lerp(dark, Math.min(1, (k - 0.5) / 0.28));
      c.toArray(col, i * 3);
    });
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    o.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });

  // Bones are nameless: the head is the one furthest forward, and the spine runs back from it.
  mixer.stopAllAction();
  clips.Idle.play();
  mixer.setTime(0);
  root.updateMatrixWorld(true);
  const bones = [];
  body.traverse((o) => o.isBone && !/_end|IK/.test(o.name) && bones.push({ o, p: o.getWorldPosition(V(0, 0, 0)) }));
  bones.sort((a, b) => b.p.z - a.p.z);
  const head = bones[0].o;
  const neck = head.parent;
  const ray = new THREE.Raycaster();
  const nose = bones[0].p;
  const spot = (x, y, z, dx, dy) => {
    ray.set(V(x, y, z), V(dx, dy, 0).normalize());
    return ray.intersectObject(coat)[0]?.point;
  };
  const eye = glow(0x7fe4ff, 2);
  for (const s of [-1, 1]) {
    const hit = spot(s * 2, nose.y + 0.05, nose.z + 0.02, -s, 0);
    if (!hit) continue;
    const e = mesh(new THREE.SphereGeometry(0.022, 8, 6), eye, hit.x, hit.y, hit.z);
    root.add(e);
    head.attach(e);
  }
  // A ridge of ice grown through the back
  const shards = ice();
  const back = bones.filter((b) => b.p.y > nose.y * 0.6);
  for (let i = 0; i < 8; i++) {
    const z = lerp(nose.z - 0.3, -0.42, i / 7);
    const hit = spot(0, 3, z, 0, -1);
    if (!hit) continue;
    const len = 0.13 + Math.sin(((i + 0.6) / 8) * Math.PI) * 0.17;
    const c = mesh(new THREE.ConeGeometry(0.045, len, 5), shards, (i % 2 ? 1 : -1) * 0.02, hit.y + len * 0.3, z, -0.45, i, (i % 2 ? 1 : -1) * 0.12);
    root.add(c);
    back.reduce((a, b) => (Math.abs(b.p.z - z) < Math.abs(a.p.z - z) ? b : a)).o.attach(c);
  }

  const nod = (bone, a) => {
    root.updateMatrixWorld(true);
    const w = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion())), a);
    const q = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.premultiply(q.clone().invert().multiply(w).multiply(q));
  };
  const bone = (name) => body.getObjectByName(name);
  const chest = bone('Bone001');
  const tail = ['Bone004', 'Bone005', 'Bone006', 'Bone007'].map(bone);
  /** Upper, lower, paw; which end it's at, and when in the gallop it lands. */
  const legs = [
    { b: ['Bone008', 'Bone009', 'Bone010'].map(bone), hind: true, beat: 0 },
    { b: ['Bone011', 'Bone012', 'Bone013'].map(bone), hind: true, beat: 0.13 },
    { b: ['Bone017', 'Bone018', 'Bone019'].map(bone), hind: false, beat: 0.47 },
    { b: ['Bone014', 'Bone015', 'Bone016'].map(bone), hind: false, beat: 0.6 },
  ];
  root.updateMatrixWorld(true);
  for (const l of legs) l.home = l.b[2].getWorldPosition(V(0, 0, 0));
  const forward = V(0, 0, 1);
  /** Put each paw somewhere, measured from where it stands at rest. */
  const paws = (where) => {
    root.updateMatrixWorld(true);
    const face = root.getWorldQuaternion(new THREE.Quaternion());
    for (const l of legs) {
      const [dz, dy, dx = 0] = where(l);
      const to = root.localToWorld(l.home.clone().add(V(dx, dy, dz)));
      reach(...l.b, to, forward.clone().applyQuaternion(face));
    }
  };
  const wag = (lift, sway) => tail.forEach((b, i) => {
    nod(b, lift * (1 - i * 0.15));
    b.rotateZ(sway * (0.5 + i * 0.3));
  });
  const { half, stance } = GALLOP;

  const pose = (anim, t) => {
    mixer.stopAllAction();
    clips.Idle.play();
    eye.emissiveIntensity = anim === 'death' || anim === 'tumble' ? 2 * (1 - ease(t)) : 2;
    mixer.setTime((anim === 'idle' ? t : 0.1) * clips.Idle.getClip().duration);
    lift.position.set(0, 0, 0);
    lift.rotation.set(0, 0, 0);
    if (anim === 'move') {
      // Gathered as the hind paws land, stretched out as the front ones take over
      const g = (t + 0.02) * TAU;
      lift.position.y = -0.085 + Math.sin(g - 0.7) * 0.045 + Math.sin(g * 2) * 0.012;
      lift.position.z = Math.sin(g) * 0.03;
      lift.rotation.x = Math.sin(g + 0.6) * 0.13;
      nod(chest, Math.cos(g) * 0.13);
      nod(neck, 0.2 - Math.sin(g + 0.6) * 0.2 - Math.cos(g) * 0.1);
      nod(head, -0.12 + Math.sin(g + 1.2) * 0.07);
      wag(0.1 + Math.sin(g - 0.6) * 0.13, Math.sin(g) * 0.05);
      // Sink until every planted paw can reach its spot
      for (let i = 0; i < 4; i++) {
        root.updateMatrixWorld(true);
        let short = 0;
        for (const l of legs) {
          const f = footfall(t - l.beat, stance);
          if (!f.down) continue;
          const [a, b, c] = l.b.map((o) => o.getWorldPosition(V(0, 0, 0)));
          const room = (a.distanceTo(b) + b.distanceTo(c)) * 0.985;
          const spot = root.localToWorld(l.home.clone().add(V(0, 0, f.z * half + (l.hind ? 0.1 : 0))));
          const along = Math.hypot(spot.x - a.x, spot.z - a.z);
          short = Math.max(short, a.y - spot.y - Math.sqrt(Math.max(0, room * room - along * along)));
        }
        if (short < 0.001) break;
        lift.position.y -= short;
      }
      paws((l) => {
        const f = footfall(t - l.beat, stance);
        // Off the ground the paws fling out further than they can when planted
        const fling = f.down ? 0 : Math.sin((((((t - l.beat) % 1) + 1) % 1) - stance) / (1 - stance) * Math.PI * 2) * -0.12;
        return [f.z * half + fling + (l.hind ? 0.1 : 0.0), f.up * (l.hind ? 0.12 : 0.17)];
      });
    } else if (anim === 'wind') {
      // Sinks back onto its haunches, paws where they were
      const k = ease(t);
      lift.position.set(0, -0.11 * k, -0.15 * k);
      lift.rotation.x = 0.13 * k;
      nod(neck, 0.5 * k);
      nod(head, -0.55 * k);
      wag(0.12 * k, 0);
      paws(() => [0, 0]);
    } else if (anim === 'strike') {
      // Leaps with the front paws out, lands, and gathers itself
      const air = Math.sin(Math.min(1, t / 0.62) * Math.PI);
      const land = t > 0.62 ? Math.sin(((t - 0.62) / 0.38) * Math.PI) : 0;
      lift.position.set(0, 0.24 * air - 0.07 * land, 0.14 * Math.sin(Math.min(1, t * 1.3) * Math.PI));
      lift.rotation.x = lerp(-0.55, 0.42, Math.min(1, t / 0.62)) * (0.35 + air * 0.65) * (1 - land);
      nod(neck, -0.3 * air + 0.3 * land);
      nod(head, lerp(-0.35, 0.45, t) * (0.3 + air));
      wag(0.22 * air - 0.1 * land, 0);
      paws((l) => (l.hind ? [-0.3 * air, 0.2 * air] : [0.3 * air + 0.06 * land, 0.27 * air]));
    } else if (anim === 'death' || anim === 'tumble') {
      const from = (start, length) => Math.min(1, Math.max(0, t - start) / length);
      /** Quick to start, then easing off: things fall, they don't glide. */
      const drop = (k) => 1 - (1 - k) ** 2;
      const running = anim === 'tumble';
      // Standing, its front legs buckle and the rest follows. Running, it goes over them nose first
      const buckle = drop(from(0, running ? 0.22 : 0.3));
      const sink = drop(from(running ? 0.12 : 0.1, 0.38));
      const roll = ease(from(running ? 0.16 : 0.18, 0.42));
      const settle = Math.sin(from(0.62, 0.38) * Math.PI) * 0.09;
      const dive = running ? 0.18 * (1 - sink) + 0.36 * Math.sin(from(0, 0.46) * Math.PI) : 0.26 * buckle * (1 - sink);
      lift.rotation.set(dive, 0, 1.32 * roll - settle);
      // Turn about the middle of the body, so it drops where it stood
      const middle = V(0.05, 0.4, 0);
      const rest = V(0.02, lerp(running ? 0.36 : 0.4, 0.14, sink), 0.07 * sink);
      lift.position.copy(rest).sub(middle.applyEuler(lift.rotation));
      nod(chest, (running ? 0.2 : 0.12) * buckle * (1 - 0.6 * roll));
      nod(neck, lerp(running ? 0.15 : 0, 0.55, buckle) - 0.2 * roll);
      nod(head, 0.25 * buckle - 0.3 * roll);
      wag(running ? 0.3 * (1 - sink) - 0.16 * sink : -0.16 * sink, 0.1 * roll);
      // Paws slip out from under it, knees bent, and come to rest beside it
      paws((l) => {
        const limp = [(l.hind ? -0.05 : 0.1) + (l.beat % 0.47 ? 0.06 : -0.04), 0.02, 0.3 + (l.beat > 0.5 || l.beat === 0.13 ? 0.05 : 0)];
        if (!running) {
          const give = l.hind ? sink : buckle;
          return [(l.hind ? -0.05 : 0.1) * give + (l.beat % 0.47 ? 0.06 : -0.04) * roll, 0.02 * roll, limp[2] * roll];
        }
        // Front paws caught under the chest, hind legs still kicking out behind
        const caught = l.hind ? [-0.24, 0.16 + 0.1 * Math.sin(from(0, 0.4) * Math.PI), 0] : [0.06 - 0.24 * buckle, 0.03, 0];
        const k = ease(from(0.2, 0.45));
        return caught.map((v, i) => lerp(v, limp[i], k));
      });
      // Whatever is lowest touches the snow
      root.updateMatrixWorld(true);
      let low = Infinity;
      const v = V(0, 0, 0);
      const { count } = coat.geometry.attributes.position;
      for (let i = 0; i < count; i++) low = Math.min(low, coat.getVertexPosition(i, v).applyMatrix4(coat.matrixWorld).y);
      lift.position.y -= low;
    } else {
      // Breathing, with its weight shifting and its tail never quite still
      const b = Math.sin(t * TAU);
      lift.position.set(b * 0.008, -0.012 + b * 0.01, 0);
      nod(chest, b * 0.03);
      nod(neck, 0.1 - b * 0.06);
      nod(head, Math.sin(t * TAU + 1) * 0.06);
      wag(0.05 * b, Math.sin(t * TAU + 0.5) * 0.12);
      paws(() => [0, 0]);
    }
  };
  return { root, frame: { w: 150, h: 120, footX: 75, footY: 80 }, pose };
}

// -- Feral Snowman -------------------------------------------------------------------------------

export async function snowman() {
  const root = new THREE.Group();
  const snow = rough(0xf1f5fb, { grain: 0.1, size: 5 });
  /** A snowball that was rolled by hand. */
  const ball = (r, seed) => {
    const g = new THREE.SphereGeometry(r, 40, 28);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const n = Math.sin(v.x * 5 + seed) * Math.sin(v.y * 6 + seed * 2) * Math.sin(v.z * 5.5 + seed * 3) + 0.4 * Math.sin(v.x * 13 + seed) * Math.sin(v.z * 12);
      v.multiplyScalar(r * (1 + n * 0.055));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return mesh(g, snow);
  };
  const coal = rough(0x17171e, { grain: 0.4 });
  const ember = glow(0xff8a2a, 2.2);
  const twig = rough(0x54392a, { grain: 0.5, size: 14 });
  const red = cloth(0xa92233);
  const low = ball(0.4, 1);
  const mid = new THREE.Group();
  const top = new THREE.Group();
  mid.add(ball(0.3, 4));
  top.add(ball(0.235, 9));
  root.add(low, mid, top);
  const on = (part, r, a, b, obj) => {
    // `a` round from the front, `b` up from the middle
    obj.position.set(Math.sin(a) * Math.cos(b) * r, Math.sin(b) * r, Math.cos(a) * Math.cos(b) * r);
    part.add(obj);
    return obj;
  };
  for (const b of [0.55, 0.05, -0.45]) on(mid, 0.295, 0.05, b, mesh(new THREE.IcosahedronGeometry(0.038, 0), coal));
  for (const s of [-1, 1]) {
    on(top, 0.205, s * 0.42, 0.25, mesh(new THREE.SphereGeometry(0.06, 10, 8), coal));
    on(top, 0.248, s * 0.4, 0.23, mesh(new THREE.SphereGeometry(0.029, 8, 6), ember));
    // Angry brows
    const brow = on(top, 0.245, s * 0.42, 0.56, mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.16, 5), twig));
    brow.rotation.set(0.2, s * 0.4, Math.PI / 2 + s * 0.45);
  }
  // A jagged grin with a glow behind it
  const grin = on(top, 0.185, 0, -0.26, mesh(new THREE.SphereGeometry(0.09, 12, 8), ember));
  grin.scale.set(1.4, 0.5, 0.65);
  for (let i = -3; i <= 3; i++) {
    const tooth = on(top, 0.25, i * 0.17, -0.22 + (i % 2 ? -0.12 : 0.03) + i * i * 0.025, mesh(new THREE.ConeGeometry(0.028, 0.08, 4), coal));
    tooth.rotation.x = i % 2 ? 0 : Math.PI;
  }
  const nose = mesh(new THREE.ConeGeometry(0.04, 0.24, 9), rough(0xe07a2a, { grain: 0.2, size: 20 }), 0.01, 0.0, 0.32, Math.PI / 2 + 0.12);
  top.add(nose);
  const scarf = mesh(new THREE.TorusGeometry(0.2, 0.055, 8, 24), red, 0, 0.2, 0.02, Math.PI / 2 - 0.1);
  const tail = new THREE.Group();
  tail.position.set(0.15, 0.22, 0.16);
  tail.add(mesh(new THREE.BoxGeometry(0.1, 0.36, 0.03), red, 0, -0.18, 0, -0.1));
  mid.add(scarf, tail);
  const hat = new THREE.Group();
  const felt = rough(0x1e2230, { grain: 0.3 });
  hat.add(mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.025, 24), felt), mesh(new THREE.CylinderGeometry(0.17, 0.155, 0.26, 20), felt, 0, 0.14, 0), mesh(new THREE.CylinderGeometry(0.163, 0.162, 0.06, 20), red, 0, 0.05, 0));
  hat.position.set(-0.03, 0.2, -0.03);
  hat.rotation.set(-0.14, 0, 0.2);
  top.add(hat);

  /** An arm of dead branches, pointing along +y, with claws at the end. */
  const arm = () => {
    const g = new THREE.Group();
    const fore = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(0.026, 0.036, 0.34, 6), twig, 0, 0.17, 0), fore);
    fore.position.y = 0.33;
    fore.add(mesh(new THREE.CylinderGeometry(0.02, 0.027, 0.34, 6), twig, 0, 0.16, 0));
    fore.add(mesh(new THREE.CylinderGeometry(0.008, 0.014, 0.16, 5), twig, 0.04, 0.14, 0, 0, 0, -0.8));
    for (const k of [-1, 0, 1]) fore.add(mesh(new THREE.ConeGeometry(0.016, 0.22, 5), twig, k * 0.055, 0.42 - Math.abs(k) * 0.03, 0.03, 0.35, 0, -k * 0.45));
    return { g, fore };
  };
  const [L, R] = [arm(), arm()];
  L.g.position.set(0.24, 0.08, 0.02);
  R.g.position.set(-0.24, 0.08, 0.02);
  mid.add(L.g, R.g);

  const pose = (anim, t) => {
    const walk = anim === 'move' ? 1 : 0;
    const { raise, slam } = blow(anim, t);
    const sway = Math.sin(t * TAU) * (walk ? 1 : 0.35);
    const squash = walk * Math.cos(t * TAU * 2) * 0.05 + slam * 0.1 - raise * 0.05;
    const bend = slam * 0.5 - raise * 0.28 + walk * 0.1;
    low.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);
    low.position.set(0, 0.36 * (1 - squash), 0);
    low.rotation.z = sway * 0.08;
    mid.position.set(sway * 0.03, 0.84 - squash * 0.45, Math.sin(bend) * 0.26);
    mid.rotation.set(bend * 0.8, sway * 0.12, sway * 0.06);
    top.position.set(sway * 0.05, 1.26 - squash * 0.6 - Math.abs(bend) * 0.08, Math.sin(bend) * 0.52);
    top.rotation.set(bend * 0.6 - slam * 0.2, -sway * 0.12, -sway * 0.1);
    for (const [a, s] of [[L, 1], [R, -1]]) {
      const swing = Math.sin(t * TAU + (s > 0 ? 0 : Math.PI)) * 0.3 * walk;
      a.g.rotation.set(0.5 + swing - raise * 0.9 + slam * 0.9, 0, -s * (1.35 - raise * 1.0 - slam * 0.55));
      a.fore.rotation.set(0.5 + slam * 0.3 - raise * 0.2, 0, s * (0.5 - raise * 0.2 + slam * 0.2));
    }
    tail.rotation.x = -walk * 0.4 + Math.sin(t * TAU + 1) * 0.15;
  };
  root.scale.setScalar(1.06);
  return { root, frame: { w: 130, h: 140, footX: 65, footY: 105 }, pose };
}

// -- People who used to be -----------------------------------------------------------------------

/** Take an image of skin and give it a dead colour. */
const skinOf = async (h0, s0, gain, lift) => recolour(await image('Base Characters/Textures/T_Superhero_Male_Ligh.png'), (h, s, l) => [h0, s0, Math.min(1, l * gain + lift)]);

/** A heavy lope: how far the feet reach, in tiles, and how much of the cycle each is planted. */
const LOPE = { half: 0.36, stance: 0.5 };

export async function ghoul() {
  const clips = await library();
  const f = await Figure.from('Godot - UE/Superhero_Male_FullBody.gltf');
  f.root.scale.setScalar(0.98);
  const skin = recolour(await image('Base Characters/Textures/T_Superhero_Male_Ligh.png'), (h, s, l) => (l < 0.2 ? [0.62, 0.15, l * 1.4] : [0.56, 0.2, Math.min(0.95, l * 1.25 + 0.1)]));
  f.root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    if (/Eye$|Eyes/.test(o.material.name)) o.material = glow(0x9dffe2, 1.8);
    else if (/Hair/.test(o.material.name)) o.visible = false;
    else {
      o.material.map = skin;
      // The legs are slimmed in the skin, not by squeezing bones: the footwork needs those true
      slim(o, ['_l', '_r'].flatMap((s) => [[`thigh${s}`, `calf${s}`], [`calf${s}`, `foot${s}`]]), 0.68);
    }
  });
  // Starved: thin limbs, long arms, big hands and head
  for (const side of ['_l', '_r']) {
    for (const b of f.bones[`upperarm${side}`]) b.scale.set(0.68, 1.12, 0.68);
    for (const b of f.bones[`hand${side}`]) b.scale.set(1.9, 1.5, 1.9);
    for (const b of f.bones[`foot${side}`]) b.scale.setScalar(0.98);
  }
  for (const b of f.bones.spine_01) b.scale.set(0.82, 1, 0.8);
  f.scaleBone('neck_01', 1.12);
  f.scaleBone('Head', 1.25);
  const shards = ice();
  for (const [bone, n] of [['spine_01', 1], ['spine_02', 2], ['spine_03', 3]]) {
    const at = f.at(bone);
    for (let i = 0; i < n; i++) {
      const len = 0.16 + i * 0.05 + (bone === 'spine_03' ? 0.08 : 0);
      const c = mesh(new THREE.ConeGeometry(0.035, len, 5), shards, (i - (n - 1) / 2) * 0.12, at.y + 0.06 + (i % 2) * 0.04, at.z - 0.16, -1.9, 0, (i - (n - 1) / 2) * -0.5);
      fasten(f, c, bone);
    }
  }
  const skull = f.at('Head');
  const eyes = new THREE.Group();
  const [hollow, gleam] = [new THREE.MeshBasicMaterial({ color: 0x0a1320 }), glow(0x9dffe2, 2.4)];
  for (const s of [-1, 1]) {
    const socket = mesh(new THREE.SphereGeometry(0.027, 10, 8), hollow, s * 0.034, 0.083, 0.088);
    socket.scale.z = 0.6;
    eyes.add(socket, mesh(new THREE.SphereGeometry(0.014, 8, 6), gleam, s * 0.034, 0.083, 0.106));
  }
  const maw = mesh(new THREE.SphereGeometry(0.03, 10, 8), hollow, 0, 0.0, 0.092);
  maw.scale.set(1, 1.3, 0.6);
  eyes.add(maw);
  // `f.at` already includes the head's own scale-up, so place the face before it shrinks back
  eyes.position.set(0, skull.y, skull.z);
  for (const b of f.bones.Head) b.scale.setScalar(1);
  for (const b of f.bones.neck_01) b.scale.setScalar(1);
  eyes.position.copy(f.at('Head')).setX(0);
  fasten(f, eyes, 'Head');
  f.scaleBone('neck_01', 1.12);
  f.scaleBone('Head', 1.25);
  // How the feet stand when they're flat on the floor, and how high the ankle is then
  f.root.updateMatrixWorld(true);
  const flatFoot = Object.fromEntries(['_l', '_r'].map((s) => [s, f.bones[`foot${s}`][0].getWorldQuaternion(new THREE.Quaternion())]));
  const sole = f.bones.foot_l[0].getWorldPosition(V(0, 0, 0)).y;
  const rags = new Drape(cloth(0x525f78), { top: 1, bottom: 0.52, rTop: 0.15, rBottom: 0.2, open: 0, flat: 0.8, rag: 0.34 });
  f.root.add(rags.mesh);

  const pose = (anim, t) => {
    f.reset();
    const run = anim === 'move' ? 1 : 0;
    const { raise, slam } = blow(anim, t);
    if (anim === 'death') {
      f.apply(clips.Death01, t);
    } else {
      if (run) {
        // Only the borrowed sway of the body: the legs are placed below
        f.apply(clips.Walk_Loop, t);
        const step = t * TAU;
        // Low, and dropping onto each foot as it lands
        f.shiftHips(Math.cos(step - 0.5) * 0.05, -0.14 - Math.cos(step * 2 - 0.7) * 0.045, 0);
        f.turn('pelvis', 0, -Math.cos(step) * 0.2, Math.sin(step) * 0.06);
        f.turn('spine_02', 0, Math.cos(step) * 0.34, Math.cos(step) * 0.1);
      } else {
        f.apply(clips.Idle_Loop, anim === 'idle' ? t : 0);
        f.apply(clips.Crouch_Idle_Loop, 0, { weight: 0.35 + slam * 0.25 });
      }
      // Bent double, with the head craned up
      f.turn('spine_01', 0.42 + slam * 0.25 - raise * 0.2);
      f.turn('spine_03', 0.34 + slam * 0.2 - raise * 0.25);
      f.turn('neck_01', -0.35);
      f.turn('Head', -0.5 + Math.sin(t * TAU) * 0.05);
      for (const [s, k] of [['_l', 1], ['_r', -1]]) {
        // Arms hang and swing hard against the legs
        const swing = Math.cos(t * TAU) * k * 0.5 * run;
        f.turn(`upperarm${s}`, -0.32 + swing - raise * 2.2 - slam * 1.0, 0, k * (0.12 + raise * 0.35 - slam * 0.15));
        f.turn(`lowerarm${s}`, 0.1 - raise * 0.7 + slam * 0.2, 0, 0);
        f.turn(`hand${s}`, -0.3 + slam * 0.6, 0, 0);
      }
      if (run) {
        f.root.updateMatrixWorld(true);
        const face = f.root.getWorldQuaternion(new THREE.Quaternion());
        for (const [s, k, beat] of [['_l', 1, 0], ['_r', -1, 0.5]]) {
          const step = footfall(t - beat, LOPE.stance);
          const ankle = V(k * 0.12, sole + step.up * 0.2 + Math.max(0, step.tip) * 0.1, step.z * LOPE.half - 0.06 - Math.max(0, step.tip) * 0.05);
          const [thigh, calf, foot] = ['thigh', 'calf', 'foot'].map((b) => f.bones[b + s][0]);
          // Knees point out a little, like something used to crawling
          reach(thigh, calf, foot, ankle.applyQuaternion(face), V(k * 0.35, 0, 1).applyQuaternion(face));
          // The sole stays flat until the heel comes up
          const flat = face.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.max(-0.35, step.tip))).multiply(flatFoot[s]);
          foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(flat));
        }
      }
    }
    const hips = f.at('pelvis');
    rags.mesh.visible = anim !== 'death' || t < 0.4;
    rags.shape({ at: V(hips.x, hips.y + 0.07, hips.z), blow: run * 0.14, wave: t, ripple: 0.02 });
  };
  return { root: f.root, frame: { w: 150, h: 130, footX: 75, footY: 95 }, pose };
}

export async function caroler() {
  const clips = await library();
  const f = await Figure.from('Outfits/Male_Peasant.gltf', 'Godot - UE/Superhero_Male_FullBody.gltf');
  f.root.scale.setScalar(0.95);
  const skin = await skinOf(0.42, 0.1, 1.05, 0.12);
  const wine = recolour(await image('Outfits/T_Peasant_BaseColor.png'), (h, s, l) => [0.97, 0.5, l * 0.62]);
  const pit = new THREE.MeshBasicMaterial({ color: 0x05070c });
  f.root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    const n = o.material.name;
    if (/Peasant/.test(n)) o.material.map = wine;
    else if (/Eyes/.test(n)) o.material = pit;
    else if (/Hair/.test(n)) o.visible = false;
    else {
      o.material.map = skin;
      if (o.isSkinnedMesh) keepOnly(o, (b) => /^(Head|neck|lowerarm|hand|thumb|index|middle|ring|pinky)/.test(b));
    }
    if (/Feet|Legs/.test(o.name)) o.visible = false;
  });
  const head = f.at('Head');
  const face = new THREE.Group();
  for (const s of [-1, 1]) {
    const socket = mesh(new THREE.SphereGeometry(0.03, 10, 8), pit, s * 0.034, 0.085, 0.085);
    socket.scale.set(1, 1.25, 0.6);
    face.add(socket, mesh(new THREE.SphereGeometry(0.011, 8, 6), glow(0x8ff0ff, 2.4), s * 0.034, 0.085, 0.106));
  }
  const mouth = new THREE.Group();
  mouth.position.set(0, 0.005, 0.088);
  const gape = mesh(new THREE.SphereGeometry(0.034, 12, 10), pit);
  const song = mesh(new THREE.SphereGeometry(0.022, 10, 8), glow(0x7fe8ff, 2), 0, 0, 0.018);
  mouth.add(gape, song);
  face.add(mouth);
  face.position.set(0, head.y, head.z);
  fasten(f, face, 'Head');
  const felt = rough(0x1d2231, { grain: 0.3 });
  const hat = new THREE.Group();
  hat.add(mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 28), felt), mesh(new THREE.CylinderGeometry(0.135, 0.12, 0.27, 24), felt, 0, 0.14, 0), mesh(new THREE.CylinderGeometry(0.128, 0.126, 0.05, 24), cloth(0x9a2233), 0, 0.04, 0));
  hat.add(mesh(new THREE.IcosahedronGeometry(0.035, 0), rough(0x2f7a45), 0.1, 0.06, 0.09), mesh(new THREE.SphereGeometry(0.018, 8, 6), rough(0xd5303f), 0.08, 0.05, 0.115));
  hat.position.set(0, head.y + 0.185, head.z - 0.01);
  hat.rotation.set(-0.1, 0, 0.08);
  fasten(f, hat, 'Head');
  const neck = f.at('neck_01');
  const scarf = new THREE.Group();
  scarf.add(mesh(new THREE.TorusGeometry(0.11, 0.045, 10, 24), cloth(0x3f7a55), 0, 0, 0, Math.PI / 2 - 0.2), mesh(new THREE.BoxGeometry(0.09, 0.34, 0.025), cloth(0x35694a), -0.09, -0.2, 0.15, -0.16));
  scarf.position.set(0, neck.y + 0.01, neck.z + 0.01);
  fasten(f, scarf, 'spine_03');
  f.scaleBone('Head', 1.28);

  const coat = new Drape(cloth(0x7a2536), { top: 1.1, bottom: 0.12, rTop: 0.165, rBottom: 0.36, open: 0, flat: 0.85, rag: 0.5, hem: 0x2a1020 });
  const cape = new Drape(cloth(0x64202f), { top: 1.45, bottom: 1.02, rTop: 0.14, rBottom: 0.34, open: 0.35, flat: 0.8 });
  const book = new THREE.Group();
  const paper = new THREE.MeshStandardMaterial({ color: 0xf2e8cc, roughness: 0.9, emissive: 0x6b6040, emissiveIntensity: 0.25, side: DS });
  for (const s of [-1, 1]) book.add(mesh(new THREE.BoxGeometry(0.17, 0.02, 0.23), paper, s * 0.083, 0.02, 0, 0, 0, s * 0.22), mesh(new THREE.BoxGeometry(0.18, 0.015, 0.245), rough(0x4a1c22), s * 0.085, 0.003, 0, 0, 0, s * 0.22));
  f.root.add(coat.mesh, cape.mesh, book);

  const pose = (anim, t) => {
    f.reset();
    const { raise, slam } = blow(anim, t);
    const sing = Math.max(raise, slam);
    const go = anim === 'move' ? 1 : 0;
    f.apply(clips.Idle_Loop, anim === 'idle' || go ? t : 0);
    f.turn('spine_01', go * 0.2 - raise * 0.22 + slam * 0.25);
    f.turn('Head', -0.12 - raise * 0.35 - slam * 0.1, 0, Math.sin(t * TAU) * 0.08);
    for (const [s, k] of [['_l', 1], ['_r', -1]]) {
      f.turn(`upperarm${s}`, -0.55 - sing * 0.5, 0, k * (-0.12 + sing * 0.5));
      f.turn(`lowerarm${s}`, -1.15 + sing * 0.35, k * 0.35 * (1 - sing), 0);
    }
    // It drifts: nothing touches the ground
    const float = 0.14 + Math.sin(t * TAU) * 0.035;
    f.shiftHips(0, float, 0);
    mouth.scale.set(1 + sing * 0.35, 1.25 + sing * 1.5 + Math.sin(t * TAU) * 0.12, 1);
    song.visible = sing > 0.1;
    const hips = f.at('pelvis');
    const nk = f.at('neck_01');
    coat.shape({ at: V(hips.x, hips.y + 0.17, hips.z), blow: 0.05 + go * 0.34 + sing * 0.06, wave: t, ripple: 0.03 });
    cape.shape({ at: V(nk.x, nk.y - 0.02, nk.z), blow: go * 0.1 + sing * 0.05, wave: t, ripple: 0.012 });
    const [l, r] = [f.at('hand_l'), f.at('hand_r')];
    book.position.copy(l).lerp(r, 0.5 + sing * 0.5).add(V(0, 0.05, 0.1));
    book.rotation.set(0.75, 0, 0);
  };
  return { root: f.root, frame: { w: 130, h: 150, footX: 65, footY: 112 }, pose };
}

// -- The Coal Bishop -----------------------------------------------------------------------------

export async function bishop() {
  const clips = await library();
  const f = await Figure.from('Godot - UE/Superhero_Male_FullBody.gltf');
  f.root.scale.setScalar(1.62);
  const skin = recolour(await image('Base Characters/Textures/T_Superhero_Male_Ligh.png'), (h, s, l) => [0.62, 0.08, l * 0.22 + 0.02]);
  f.root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    if (/Eyes/.test(o.material.name)) o.material = glow(0xffc24a, 2.6);
    else if (/Hair/.test(o.material.name)) o.visible = false;
    else {
      o.material.map = skin;
      burning(o.material, 1.5);
    }
  });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.35, metalness: 0.35, emissive: 0x4a2a08, emissiveIntensity: 0.5 });
  const hot = glow(0xff9a35, 2);
  const crimson = cloth(0x8a1f29);
  const head = f.at('Head');

  // The mitre: two stiff peaks, front and back, with a burning cross
  const mitre = new THREE.Group();
  const leaf = new THREE.Shape();
  leaf.moveTo(-0.125, 0);
  leaf.quadraticCurveTo(-0.175, 0.2, 0, 0.44);
  leaf.quadraticCurveTo(0.175, 0.2, 0.125, 0);
  for (const s of [1, -1]) {
    const m = mesh(new THREE.ExtrudeGeometry(leaf, { depth: 0.02, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }), crimson, 0, 0, s * 0.075 - 0.01, -s * 0.12);
    mitre.add(m);
  }
  mitre.add(mesh(new THREE.CylinderGeometry(0.13, 0.135, 0.06, 28), gold, 0, 0.02, 0));
  mitre.children[2].scale.z = 0.9;
  mitre.add(mesh(new THREE.BoxGeometry(0.028, 0.25, 0.02), hot, 0, 0.2, 0.092, -0.12), mesh(new THREE.BoxGeometry(0.13, 0.028, 0.02), hot, 0, 0.235, 0.09, -0.12));
  mitre.position.set(0, head.y + 0.155, head.z - 0.02);
  mitre.rotation.x = -0.24;
  mitre.scale.setScalar(1.12);
  fasten(f, mitre, 'Head');
  for (const s of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(0.02, 10, 8), glow(0xffd060, 3), s * 0.036, head.y + 0.083, head.z + 0.1);
    fasten(f, e, 'Head');
  }
  const grin = mesh(new THREE.BoxGeometry(0.075, 0.014, 0.02), hot, 0, head.y + 0.012, head.z + 0.1);
  fasten(f, grin, 'Head');
  f.scaleBone('Head', 1.3);

  const robe = new Drape(cloth(0x4a141b), { top: 1.1, bottom: 0.05, rTop: 0.2, rBottom: 0.5, open: 0, flat: 0.9, rag: 0.12, hem: 0xd07a22, cols: 44 });
  const cope = new Drape(cloth(0x97242f), { top: 1.52, bottom: 0.48, rTop: 0.25, rBottom: 0.54, open: 0.72, flat: 0.88, hem: 0xe0a03a, cols: 44 });
  const stole = [-1, 1].map((s) => {
    const m = mesh(new THREE.BoxGeometry(0.09, 0.95, 0.02, 1, 10), gold);
    m.userData.side = s;
    return m;
  });
  const collar = mesh(new THREE.TorusGeometry(0.15, 0.045, 10, 28), gold, 0, 0, 0, Math.PI / 2 - 0.2);
  const neck = f.at('neck_01');
  collar.position.set(0, neck.y - 0.03, neck.z);
  fasten(f, collar, 'spine_03');

  // Crozier, its crook alight
  const rod = new THREE.Group();
  const crook = new THREE.CatmullRomCurve3([[0, 0.95, 0], [0, 1.15, 0.02], [0, 1.32, 0.12], [0, 1.28, 0.28], [0, 1.12, 0.28], [0, 1.1, 0.16], [0, 1.18, 0.15]].map((p) => V(...p)));
  rod.add(mesh(new THREE.CylinderGeometry(0.024, 0.03, 2.0, 10), gold), mesh(new THREE.TubeGeometry(crook, 40, 0.032, 8), gold), mesh(new THREE.IcosahedronGeometry(0.07, 0), hot, 0, 1.2, 0.18), mesh(new THREE.SphereGeometry(0.05, 10, 8), gold, 0, 0.95, 0));

  /** Tongues of fire that lick round as the pose moves. */
  const fire = new THREE.Group();
  const tongue = (r) => {
    const g = new THREE.ConeGeometry(r, r * 4.2, 9, 6);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const k = p.getY(i) / (r * 4.2) + 0.5;
      // Fat at the foot, drawn out at the tip; white-hot below, red above
      const swell = 0.55 + Math.sin(Math.min(1, k * 1.5) * Math.PI) * 0.75;
      p.setXYZ(i, p.getX(i) * swell, p.getY(i), p.getZ(i) * swell);
      if (k < 0.4) c.set(0xfff0b0).lerp(new THREE.Color(0xffa528), k / 0.4);
      else c.set(0xffa528).lerp(new THREE.Color(0xe23a0c), Math.min(1, (k - 0.4) / 0.45));
      c.toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true }));
  };
  for (let k = 0; k < 8; k++) {
    const r = [0.075, 0.06, 0.05][k % 3];
    const m = tongue(r);
    m.userData = { k, i: k ? 0 : 2, r };
    fire.add(m);
  }
  f.root.add(robe.mesh, cope.mesh, ...stole, rod, fire);

  const pose = (anim, t) => {
    f.reset();
    const { raise, slam } = blow(anim, t);
    const go = anim === 'move' ? 1 : 0;
    const beat = Math.sin(t * TAU);
    if (go) f.apply(clips.Walk_Formal_Loop, t);
    else f.apply(clips.Idle_Loop, anim === 'idle' ? t : 0);
    f.turn('spine_01', 0.06 - raise * 0.2 + slam * 0.34);
    f.turn('Head', 0.06 - raise * 0.25 + slam * 0.05);
    // Right hand on the staff, left hand full of fire
    f.turn('upperarm_r', -0.55 - raise * 0.5 - slam * 0.15, 0, -0.45);
    f.turn('lowerarm_r', -0.85 + raise * 0.2, 0, 0);
    f.turn('upperarm_l', -0.6 + beat * 0.05 - raise * 1.75 - slam * 0.85, 0, 0.3 + raise * 0.25);
    f.turn('lowerarm_l', -1.0 + raise * 0.75 + slam * 0.8, 0, 0);
    const hips = f.at('pelvis');
    const nk = f.at('neck_01');
    robe.shape({ at: V(hips.x, hips.y + 0.16, hips.z), blow: 0.05 + go * 0.14, wave: t, ripple: 0.022 });
    cope.shape({ at: V(nk.x, nk.y + 0.03, nk.z), blow: 0.12 + go * 0.2 + raise * 0.12 + slam * 0.34, wave: t, ripple: 0.02 });
    for (const m of stole) {
      const s = m.userData.side;
      m.position.set(nk.x + s * 0.1, nk.y - 0.55, lerp(nk.z, hips.z, 0.5) + 0.235 + slam * 0.06);
      m.rotation.set(-0.1 + slam * 0.2, 0, s * 0.03);
    }
    const grip = f.at('hand_r').lerp(f.at('middle_01_r'), 0.8);
    rod.position.copy(grip).add(V(0, 0.02, 0));
    rod.rotation.set(0.04 + slam * 0.25 - raise * 0.15 + beat * 0.03 * go, 0, 0.05);
    const palm = f.at('middle_01_l');
    const big = 1 + raise * 0.9 - slam * 0.2;
    fire.position.copy(palm);
    for (const m of fire.children) {
      const { k, i, r } = m.userData;
      const a = k * 2.4 + t * TAU;
      const h = (1 + 0.28 * Math.sin(t * TAU * 2 + k * 1.9 + i)) * big;
      m.scale.set(big, h, big);
      m.position.set(Math.cos(a) * r * (2 - i) * 0.5 * big, r * 2.1 * h + 0.02, Math.sin(a) * r * (2 - i) * 0.5 * big);
    }
  };
  return { root: f.root, frame: { w: 220, h: 280, footX: 110, footY: 222 }, pose };
}

const loop = (name, n) => ({ n, at: (i) => [name, i / n] });
const once = (name, n, yaws) => ({ n, yaws, at: (i) => [name, i / (n - 1)] });
const wind = (n) => ({ n, at: (i) => ['wind', (i + 1) / n] });

export const MONSTER_SHEETS = {
  wolf: { res: 1.5, yaws: 16, stride: strideOf(GALLOP.half, GALLOP.stance), middle: 20, anims: { idle: loop('idle', 12), move: loop('move', 18), wind: wind(6), strike: once('strike', 10), death: once('death', 14, 16), tumble: once('tumble', 16, 16) } },
  snowman: { res: 1.5, yaws: 16, stride: 1.1, middle: 34, anims: { idle: loop('idle', 8), move: loop('move', 14), wind: wind(6), strike: once('strike', 8) } },
  ghoul: { res: 1.5, yaws: 16, stride: strideOf(LOPE.half, LOPE.stance), middle: 26, anims: { idle: loop('idle', 10), move: loop('move', 20), wind: wind(5), strike: once('strike', 7), death: once('death', 8, 8) } },
  caroler: { res: 1.5, yaws: 16, stride: 1.6, middle: 36, anims: { idle: loop('idle', 10), move: loop('move', 10), wind: wind(6), strike: once('strike', 7) } },
  bishop: { res: 1, yaws: 16, stride: 1.9, middle: 66, anims: { idle: loop('idle', 8), move: loop('move', 14), wind: wind(6), strike: once('strike', 8) } },
};
