import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { load } from './stage.js';

/** A rigged model that can be put in a pose from the animation library. */
export class Figure {
  constructor(root) {
    this.root = root;
    this.bones = {};
    this.rest = {};
    // Outfits are exported with one skeleton per file: pose every copy of a bone together.
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.receiveShadow = true;
        o.frustumCulled = false;
      }
      if (o.isBone) {
        (this.bones[o.name] ??= []).push(o);
        this.rest[o.name] ??= { q: o.quaternion.clone(), p: o.position.clone() };
      }
    });
  }

  static async from(...files) {
    const g = new THREE.Group();
    for (const f of files) g.add(cloneSkinned((await load(f)).scene));
    return new Figure(g);
  }

  /** Load another rigged model onto the same skeleton: it's posed along with the rest. */
  async adopt(file) {
    const g = cloneSkinned((await load(file)).scene);
    this.root.add(g);
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.receiveShadow = true;
        o.frustumCulled = false;
      }
      if (o.isBone) {
        (this.bones[o.name] ??= []).push(o);
        this.rest[o.name] ??= { q: o.quaternion.clone(), p: o.position.clone() };
      }
    });
    return g;
  }

  reset() {
    for (const [name, list] of Object.entries(this.bones)) for (const b of list) {
      b.quaternion.copy(this.rest[name].q);
      b.position.copy(this.rest[name].p);
    }
  }

  /** Lay a clip over the current pose. `only` picks bones; `weight` blends. t runs 0..1. */
  apply(clip, t, { only, weight = 1 } = {}) {
    const time = t * clip.duration;
    for (const track of clip.tracks) {
      const [bone, prop] = track.name.split('.');
      const list = this.bones[bone];
      if (!list || (only && !only(bone))) continue;
      track.sampler ??= track.createInterpolant();
      const v = track.sampler.evaluate(time);
      if (prop === 'quaternion') {
        const q = new THREE.Quaternion(v[0], v[1], v[2], v[3]);
        for (const b of list) b.quaternion.slerp(q, weight);
      } else if (prop === 'position' && bone === 'pelvis') {
        // Bodies differ in size: scale how far the hips move by hip height.
        const k = this.rest.pelvis.p.length() / clip.hip;
        for (const b of list) b.position.lerp(new THREE.Vector3(v[0] * k, v[1] * k, v[2] * k), weight);
      }
    }
  }

  /** Turn a bone by some angles (radians) about the model's own axes: x = side, y = up, z = forward. */
  turn(bone, x, y = 0, z = 0) {
    for (const b of this.bones[bone] ?? []) {
      this.root.updateMatrixWorld(true);
      const parent = b.parent.getWorldQuaternion(new THREE.Quaternion());
      const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
      const world = rootQ.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z))).multiply(rootQ.clone().invert());
      b.quaternion.premultiply(parent.clone().invert().multiply(world).multiply(parent));
    }
  }

  /** Move the hips, and everything with them, in the model's own space: x = side, y = up, z = forward. */
  shiftHips(x, y, z) {
    this.root.updateMatrixWorld(true);
    for (const b of this.bones.pelvis) {
      const to = this.root.worldToLocal(b.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(x, y, z));
      b.position.copy(b.parent.worldToLocal(this.root.localToWorld(to)));
    }
  }

  /** Where a bone is, in the model's own space. */
  at(bone) {
    this.root.updateMatrixWorld(true);
    return this.root.worldToLocal(this.bones[bone][0].getWorldPosition(new THREE.Vector3()));
  }

  scaleBone(bone, s) {
    for (const b of this.bones[bone] ?? []) b.scale.setScalar(s);
  }
}

let clips;
export async function library() {
  if (clips) return clips;
  const gltf = await load('UAL1_Standard.glb');
  const hip = gltf.scene.getObjectByName('pelvis').position.length();
  clips = Object.fromEntries(gltf.animations.map((a) => [a.name, Object.assign(a, { hip })]));
  return clips;
}
