import * as THREE from 'three';
import { group, model } from './props.js';
import { recolour } from './stage.js';

/* What enemies leave behind. Drawn at twice the size it's shown, as it swells up when opened. */

const gift = (paper, ribbon, glow) => async () => {
  let skin;
  return model('gltf/present_A_white.gltf', 1.36, (m) => {
    // One small picture colours everything: the pale part is paper, the rest is ribbon
    if (m.map) m.map = skin ??= recolour(m.map.image, (h, s, l) => ((h > 0.04 && h < 0.2) || s * (1 - Math.abs(2 * l - 1)) < 0.1 ? [paper[0], paper[1], Math.min(0.97, l * paper[2])] : [ribbon[0], ribbon[1], Math.min(0.95, l * ribbon[2])]), 512);
    if (glow) {
      m.emissive = new THREE.Color(glow);
      m.emissiveIntensity = 0.55;
      m.emissiveMap = m.map;
    }
    return m;
  }, 0.25);
};

async function coins() {
  const gold = (m) => {
    m.map = null;
    m.color.set(0xf4d05a);
    m.emissive = new THREE.Color(0x55480c);
    m.emissiveIntensity = 0.7;
    m.metalness = Math.min(m.metalness, 0.35);
    return m;
  };
  return group(await model('/Coin_Pile.gltf', 6, gold));
}

export const LOOT = {
  present_common: [gift([0.075, 0.45, 0.4], [0.1, 0.3, 1.1]), [42, 19]],
  present_magic: [gift([0.6, 0.12, 0.92], [0.98, 0.8, 0.8]), [42, 19]],
  present_rare: [gift([0.115, 0.85, 0.48], [0.98, 0.7, 0.6], 0x5a4210), [42, 19]],
  present_legendary: [gift([0.69, 0.55, 0.36], [0.1, 0.95, 1.15], 0x9a8cff), [42, 19]],
  coins: [coins, [36, 16]],
};
