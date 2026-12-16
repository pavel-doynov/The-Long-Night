import * as THREE from 'three';

/*
 * Legs that know where the ground is. A planted foot moves back at exactly the speed the body
 * moves forward, so on screen it stays put, and the knee is worked out from there.
 */

const TAU = Math.PI * 2;
const at = (o) => o.getWorldPosition(new THREE.Vector3());

/** Turn a bone in the world without moving where it's attached. */
function swing(bone, q) {
  const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent));
  bone.updateMatrixWorld(true);
}
const aim = (bone, tip, to) => {
  const a = at(bone);
  swing(bone, new THREE.Quaternion().setFromUnitVectors(at(tip).sub(a).normalize(), to.clone().sub(a).normalize()));
};

function bend(upper, lower, end, target, pole) {
  const hip = at(upper);
  const l1 = at(lower).distanceTo(hip);
  const l2 = at(end).distanceTo(at(lower));
  const line = target.clone().sub(hip);
  const d = Math.min(line.length(), (l1 + l2) * 0.999);
  line.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const side = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
  aim(upper, lower, hip.clone().addScaledVector(line, along).addScaledVector(side, out));
  aim(lower, end, hip.clone().addScaledVector(line, d));
}

/**
 * Bend a two-part limb so its end lands on `target`, with the joint pushed toward `pole`. All in
 * world space. Bones that were stretched to change a body's build put it slightly off, so it
 * looks where the end went and corrects for that. Returns how far off it ended up.
 */
export function reach(upper, lower, end, target, pole) {
  upper.updateWorldMatrix(true, true);
  const goal = target.clone();
  for (let i = 0; i < 6; i++) {
    bend(upper, lower, end, goal, pole);
    const miss = target.clone().sub(at(end));
    if (miss.length() < 0.001) break;
    // Out of reach: straight toward it is as good as it gets
    if (target.distanceTo(at(upper)) > at(upper).distanceTo(at(lower)) + at(lower).distanceTo(at(end))) break;
    goal.add(miss);
  }
  const off = target.distanceTo(at(end));
  misses.worst = Math.max(misses.worst, off);
  return off;
}

/**
 * Where a foot is in its step. `u` is its own phase: planted from 0 to `stance`, then swinging
 * through. Gives z from 1 (front) to -1 (back), how high it's lifted 0..1, and how far it tips.
 */
export function footfall(u, stance) {
  const p = ((u % 1) + 1) % 1;
  if (p < stance) return { z: 1 - (2 * p) / stance, up: 0, tip: p > stance * 0.75 ? ((p / stance - 0.75) / 0.25) * 0.5 : 0, down: true };
  const s = (p - stance) / (1 - stance);
  // Leaves the ground at the speed it was already moving, so there's no jerk
  const z = -1 + 2 * (s * s * (3 - 2 * s)) - Math.sin(s * TAU) * 0.09;
  return { z, up: Math.sin(Math.pow(s, 0.8) * Math.PI), tip: 0.5 + Math.sin(s * Math.PI) * 0.7 - s * 0.8, down: false };
}

/** Distance covered in one cycle, when feet reach `half` either side of the hip. */
export const strideOf = (half, stance) => (2 * half) / stance;

/** The most any foot has missed its mark by, in tiles: for checking. */
export const misses = { worst: 0 };
