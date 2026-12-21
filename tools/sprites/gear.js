import * as THREE from 'three';
import { cloth, Drape, fasten, keepOnly, witchHat } from './cast.js';
import { branch, candyCaneStaff, fluff, GOLD, ICE, icicleRod, knit, painted, woolCap, yuleScepter, gnarledBranch } from './items.js';
import { image, recolour, rough } from './stage.js';

/*
 * What she can wear, fitted to her body. Each piece is photographed on its own, as a layer over
 * her, so the game can show any mix of them without a picture for every mix.
 *
 * Empty slots aren't bare: with no hat she wears her own witch's hat, and with no weapon she
 * carries her crystal staff.
 */

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const meshesOf = (o) => {
  const out = [];
  o.traverse((m) => m.isMesh && out.push(m));
  return out;
};

/** Puff a skinned mesh out along its normals, to dress it over what's under it. */
function puffed(mat, by) {
  const m = mat.clone();
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    before?.call(m, s, r);
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += normalize(objectNormal) * ${by.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => `puff${by}${before ? 'x' : ''}`;
  return m;
}

/** A copy of one of her skinned meshes, cut down to the parts moved by `bones`. */
function copyOf(source, bones) {
  const m = source.clone();
  m.bind(source.skeleton, source.bindMatrix);
  keepOnly(m, bones);
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  source.parent.add(m);
  return m;
}

const dyed = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });

/**
 * Fit everything onto her. `f` is her Figure in its rest pose; `own` is a list of her own meshes.
 * Returns the pieces by name ("helm_woolCap" and so on), and what to do with them each pose.
 */
export async function fitGear(f, own) {
  const pieces = {};
  const add = (key, objects, more = {}) => (pieces[key] = { key, slot: key.split('_')[0], objects, ...more });
  const head = f.at('Head');
  const skinned = own.filter((m) => m.isSkinnedMesh);

  // -- Hats: fastened to her head, before it's scaled up -----------------------------------------
  const hatAt = (hat, up = 0.205, back = 0.05, tip = -0.46) => {
    hat.position.set(0, head.y + up, head.z - back);
    hat.rotation.x = tip;
    fasten(f, hat, 'Head');
    hat.traverse((o) => (o.castShadow = false));
    return hat;
  };
  const ownHat = hatAt(witchHat());
  add('helm_witch', [ownHat], { sways: ownHat });
  const pointed = witchHat();
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), ICE());
  gem.position.set(0, 0.045, 0.148);
  pointed.add(gem);
  pointed.scale.set(1.06, 1.18, 1.06);
  add('helm_pointedHat', [hatAt(pointed, 0.215)], { sways: pointed });
  const cap = woolCap();
  cap.scale.setScalar(0.27);
  add('helm_woolCap', [hatAt(cap, 0.03, 0.025, -0.22)]);
  // The hood that came with her outfit, in brown, with antlers
  const hood = own.find((m) => /Hood/.test(m.name));
  hood.material = hood.material.clone();
  hood.material.map = recolour(await image('Outfits/T_Ranger_BaseColor.png'), (h, s, l) => [0.065, 0.42, Math.min(0.85, l * 1.2 + 0.04)]);
  const horn = rough(0xcdb48a, { grain: 0.35, size: 12 });
  const antlers = new THREE.Group();
  for (const s of [-1, 1]) {
    antlers.add(
      branch([[s * 0.05, 0, 0], [s * 0.11, 0.07, -0.01], [s * 0.12, 0.16, 0.01], [s * 0.08, 0.22, 0.02]], 0.017, 0.006, horn),
      branch([[s * 0.11, 0.06, 0], [s * 0.18, 0.1, 0.02], [s * 0.19, 0.15, 0.03]], 0.012, 0.004, horn),
    );
  }
  add('helm_antleredHood', [hood, hatAt(antlers, 0.1, 0.0, -0.2)]);

  // -- Weapons: all held the same way ------------------------------------------------------------
  const hold = new THREE.Group();
  f.root.add(hold);
  const weapon = (key, model, size, lift, glow) => {
    const g = new THREE.Group();
    model.scale.setScalar(size);
    model.position.y = lift;
    g.add(model);
    const tip = new THREE.Object3D();
    tip.position.y = size * 0.82 + lift;
    g.add(tip);
    hold.add(g);
    g.traverse((o) => (o.castShadow = true));
    add(key, [g], { tip, glow });
  };
  const crystal = new THREE.Group();
  {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4c36, roughness: 0.9 });
    const ice = new THREE.MeshStandardMaterial({ color: 0x9fe6ff, emissive: 0x58c8ff, emissiveIntensity: 1.1, roughness: 0.2, flatShading: true });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 1.5, 10), wood);
    shaft.position.y = 0.05;
    crystal.add(shaft);
    for (let i = 0; i < 3; i++) {
      const curve = new THREE.CatmullRomCurve3([[0, 0.78, 0], [0.1, 0.86, 0], [0.11, 0.98, 0], [0.045, 1.08, 0]].map((p) => V(...p)));
      const prong = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.016, 6), wood);
      prong.rotation.y = (i / 3) * Math.PI * 2;
      crystal.add(prong);
    }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.085), ice);
    gem.scale.y = 1.7;
    gem.position.y = 0.99;
    crystal.add(gem);
  }
  weapon('weapon_crystal', crystal, 1, 0, 0x3f9dff);
  weapon('weapon_gnarledBranch', gnarledBranch(), 0.72, 0.1, null);
  weapon('weapon_candyCaneStaff', candyCaneStaff(), 0.64, 0.12, null);
  weapon('weapon_icicleRod', icicleRod(), 0.78, 0.16, 0x3f9dff);
  weapon('weapon_yuleScepter', yuleScepter(), 0.78, 0.12, 0xffb84a);
  // The crystal staff's tip was at its gem; keep it there
  pieces.weapon_crystal.tip.position.y = 0.99;

  // -- Coats: the same cut as her own outfit, so they fit her exactly ----------------------------
  const skirts = [];
  const garment = async (key, file, tint, { skirt, hem, length, trim, keep = /Body|Arms/, extra }) => {
    const g = await f.adopt(file);
    const map = file.includes('Ranger') ? 'Outfits/T_Ranger_BaseColor.png' : 'Outfits/T_Peasant_BaseColor.png';
    const fabric = recolour(await image(map), tint);
    for (const m of meshesOf(g)) {
      m.visible = keep.test(m.name) && !/Bracer|Pauldron|Hood|Belt/.test(m.name) || (extra?.test(m.name) ?? false);
      m.material = m.material.clone();
      m.material.map = fabric;
      // Just outside what she has on, so there's no flicker between the two
      m.material = puffed(m.material, 0.003);
    }
    const objects = meshesOf(g).filter((m) => m.visible);
    const d = new Drape(cloth(skirt), { top: 1, bottom: 1 - length, rTop: 0.175, rBottom: 0.31, open: 0, flat: 0.84, hem });
    f.root.add(d.mesh);
    skirts.push({ key, d, length });
    objects.push(d.mesh);
    if (trim) {
      const neck = f.at('neck_01');
      const collar = fluff(0.12, 0.035, trim, 0.9);
      collar.position.set(0, neck.y - 0.05, neck.z);
      collar.rotation.x = 0.25;
      fasten(f, collar, 'spine_03');
      objects.push(collar);
      for (const s of ['_l', '_r']) {
        const c = fluff(0.045, 0.022, trim);
        c.position.copy(f.at(`lowerarm${s}`).lerp(f.at(`hand${s}`), 0.92));
        c.rotation.z = Math.PI / 2;
        fasten(f, c, `lowerarm${s}`);
        objects.push(c);
      }
      const hemFur = fluff(0.3, 0.03, trim, 0.84);
      f.root.add(hemFur);
      skirts[skirts.length - 1].fur = hemFur;
      objects.push(hemFur);
    }
    // Her own knee-high boots are bulkier than the skirt is wide: left in, they poke holes in it, and
    // whatever boots she wears show through. Her feet still show below the hem, from the boots layer.
    add(key, objects, { replaces: /Female_Ranger_(Body|Arms|Legs|Feet)|Elf_Female|coat/ });
    return objects;
  };
  const robe = await garment('chest_patchedRobe', 'Outfits/Female_Peasant.gltf', (h, s, l) => [0.62, 0.42, l * 0.95], { skirt: 0x47609c, hem: 0x9db6e4, length: 0.82 });
  const patch = (color) => new THREE.MeshStandardMaterial({ roughness: 1, map: painted(48, 48, (x) => {
    x.fillStyle = color;
    x.fillRect(0, 0, 48, 48);
    x.setLineDash([6, 5]);
    x.strokeStyle = '#f2e8d2';
    x.lineWidth = 3;
    x.strokeRect(5, 5, 38, 38);
  }) });
  const chest = f.at('spine_03');
  for (const [x, dy, c] of [[0.06, -0.06, '#a08a4c'], [-0.07, -0.25, '#8e4650']]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.01), patch(c));
    p.position.set(x, chest.y + dy, chest.z + 0.12);
    fasten(f, p, 'spine_02');
    robe.push(p);
  }
  await garment('chest_quiltedCoat', 'Outfits/Female_Ranger.gltf', (h, s, l) => [0.975, 0.5, Math.min(0.8, l * 0.95 + 0.03)], { skirt: 0x8d2c3b, length: 0.72, trim: 0xf2ebdf });
  const sleigh = await garment('chest_sleighCoat', 'Outfits/Female_Ranger.gltf', (h, s, l) => [0.065, 0.45, Math.min(0.9, l * 1.15 + 0.02)], { skirt: 0x6f4a2e, hem: 0xc7a878, length: 0.68, trim: 0xe4d6bb, extra: /Belt/ });
  const bell = GOLD();
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 10), bell);
    b.position.set(0.07 - i * 0.07, chest.y - 0.02 - i * 0.07, chest.z + 0.13);
    fasten(f, b, 'spine_02');
    sleigh.push(b);
  }

  // -- Gloves and boots: her own hands and boots, re-dressed -------------------------------------
  const hands = /^(hand|thumb|index|middle|ring|pinky)/;
  const feet = /^(foot|ball|calf)/;
  const handMeshes = skinned.filter((m) => m.geometry.index && m.skeleton);
  // Each hand on its own: one can be in front of her while the other is behind.
  const glove = (key, mat, puff, cuffColor) => {
    const sides = { l: [], r: [] };
    for (const s of ['l', 'r']) {
      for (const src of handMeshes) {
        const c = copyOf(src, (b) => hands.test(b) && b.endsWith(`_${s}`));
        if (!c.geometry.index.count) {
          c.removeFromParent();
          continue;
        }
        c.material = puffed(mat, puff);
        sides[s].push(c);
      }
      const ring = fluff(0.04, 0.017, cuffColor);
      ring.position.copy(f.at(`hand_${s}`).lerp(f.at(`lowerarm_${s}`), 0.12));
      ring.rotation.z = Math.PI / 2;
      fasten(f, ring, `lowerarm_${s}`);
      sides[s].push(ring);
    }
    add(key, [...sides.l, ...sides.r], { sides });
  };
  const mitten = knit('#3f8a68', [[0.3, 0.05, '#f4ece0'], [0.42, 0.1, '#f4ece0'], [0.45, 0.04, '#b3303f']]);
  mitten.repeat.set(2, 2);
  glove('gloves_knittedMittens', new THREE.MeshStandardMaterial({ map: mitten, roughness: 1 }), 0.012, 0xf1e9dc);
  glove('gloves_leatherGloves', rough(0x8d6240, { grain: 0.35, size: 24, roughness: 0.7 }), 0.004, 0x63422b);

  const bootSource = own.find((m) => /Feet\.001|Feet_Boots|Feet$/.test(m.name) && m.isSkinnedMesh) ?? handMeshes[0];
  const shoe = (key, color, top, height) => {
    const c = copyOf(bootSource, (b) => feet.test(b));
    c.material = puffed(dyed(color, { map: bootSource.material.map }), 0.006);
    const objects = [c];
    for (const s of ['_l', '_r']) {
      const a = f.at(`calf${s}`);
      const b = f.at(`foot${s}`);
      const ring = top();
      ring.position.copy(b.clone().lerp(a, height));
      fasten(f, ring, `calf${s}`);
      objects.push(ring);
    }
    add(key, objects, { replaces: /Feet/ });
  };
  shoe('boots_feltBoots', 0xb3a08c, () => new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.055, 18), cloth(0xb03344)), 0.62);
  shoe('boots_furBoots', 0x8a5e3a, () => fluff(0.07, 0.03, 0xf0e7d6), 0.66);

  for (const p of Object.values(pieces)) for (const o of p.objects) o.visible = false;
  return {
    pieces,
    /** Shape what moves on its own: skirts, held weapons, swaying hats. */
    dress({ walk, phase, raise, thrust, down, step, legs, hips, sway }) {
      for (const { d, fur } of skirts) {
        d.shape({ at: V(hips.x, hips.y + 0.14, hips.z), blow: walk * (0.24 + step * 0.07) + raise * 0.05, wave: walk ? phase * 2 + 0.4 : phase, ripple: 0.016, wrap: legs });
        if (fur) {
          // The fur follows the hem as the stride pushes it out.
          const h = d.hem();
          fur.position.set(h.x, h.y + 0.01, h.z);
          fur.scale.set(h.w / 0.3, 1, h.d / (0.3 * 0.84));
          fur.rotation.x = -walk * 0.12;
        }
      }
      for (const p of Object.values(pieces)) if (p.sways) p.sways.quaternion.copy(p.rest ??= p.sways.quaternion.clone()).multiply(sway);
      const hand = f.at('hand_r');
      hold.position.lerpVectors(hand, f.at('middle_01_r'), 0.8);
      hold.rotation.set(walk * 0.3 + thrust * 0.95 - raise * 0.12 - Math.cos((phase - 0.1) * Math.PI * 2) * 0.13 * walk, 0, Math.sin(phase * Math.PI * 2) * 0.05 * walk);
      if (down > 0) {
        const k = Math.min(1, down * 1.4);
        const e = k * k * (3 - 2 * k);
        hold.position.lerp(V(-0.55, 0.04, 0.1), e);
        hold.rotation.x = e * 1.5;
      }
    },
  };
}

/** Every layer to photograph, besides her body. */
export const GEAR_LAYERS = [
  'helm_witch', 'helm_pointedHat', 'helm_woolCap', 'helm_antleredHood',
  'weapon_crystal', 'weapon_gnarledBranch', 'weapon_candyCaneStaff', 'weapon_icicleRod', 'weapon_yuleScepter',
  'chest_witch', 'chest_patchedRobe', 'chest_quiltedCoat', 'chest_sleighCoat',
  'gloves_knittedMittens', 'gloves_leatherGloves',
  'boots_feltBoots', 'boots_furBoots',
];
