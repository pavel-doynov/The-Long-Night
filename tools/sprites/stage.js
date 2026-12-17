import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/*
 * The stage every sprite is photographed on: the game's 2:1 isometric camera, and one set of
 * lights so everything matches. One world unit is one tile.
 */

/** Screen px per tile along the ground, for a tile 64 px wide. */
export const PX = 64 / Math.SQRT2;
/** The camera looks down at 30 degrees, which makes a tile twice as wide as it is tall. */
const ELEV = Math.PI / 6;
/** Screen px per tile of height. */
export const PX_UP = PX * Math.cos(ELEV);

export const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

export function makeScene() {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x5a5f80, 1.9));
  // Moon, from the upper right like the rest of the game's art.
  const moon = new THREE.DirectionalLight(0xfff6ea, 2.6);
  moon.position.set(8, 14.4, 6.4);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 0.1, far: 40 });
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.02;
  scene.add(moon);
  // A cold edge from behind, so dark clothes don't melt into the night.
  const rim = new THREE.DirectionalLight(0x9cc4ff, 1.8);
  rim.position.set(-4, 5, -6);
  scene.add(rim);
  return scene;
}

/** A camera showing w x h game px, with the ground point (0,0,0) at (footX, footY). `yaw` turns it for tile axes. */
export function makeCamera(w, h, footX, footY, yaw = 0) {
  const cam = new THREE.OrthographicCamera(-footX / PX, (w - footX) / PX, footY / PX, -(h - footY) / PX, 0.1, 100);
  const d = 40;
  cam.position.set(Math.sin(yaw) * Math.cos(ELEV) * d, Math.sin(ELEV) * d, Math.cos(yaw) * Math.cos(ELEV) * d);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}

let listing;
/** Find a pack file by the end of its path. */
export async function find(suffix) {
  listing ??= await (await fetch('/files')).json();
  const hit = listing.find((f) => f.endsWith(suffix));
  if (!hit) throw new Error(`No model file ends with ${suffix}`);
  return '/packs/' + hit.split('/').map(encodeURIComponent).join('/');
}

const loader = new GLTFLoader();
const fbx = new FBXLoader();
const cache = new Map();
export async function load(suffix) {
  const url = await find(suffix);
  // FBX files give the model itself: wrap it to look like the others.
  if (!cache.has(url)) cache.set(url, url.endsWith('.fbx') ? fbx.loadAsync(url).then((scene) => ({ scene, animations: scene.animations })) : loader.loadAsync(url));
  return cache.get(url);
}

export async function image(suffix) {
  const img = new Image();
  img.src = await find(suffix);
  await img.decode();
  return img;
}

/** A texture recoloured pixel by pixel. `fn` gets and returns [h 0..1, s, l]. */
export function recolour(img, fn, size = 1024) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size);
  const col = new THREE.Color();
  const hsl = {};
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    col.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.LinearSRGBColorSpace);
    col.getHSL(hsl, THREE.LinearSRGBColorSpace);
    const [h, s, l] = fn(hsl.h, hsl.s, hsl.l);
    col.setHSL(h, s, l, THREE.LinearSRGBColorSpace);
    d[i] = col.r * 255;
    d[i + 1] = col.g * 255;
    d[i + 2] = col.b * 255;
  }
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Make snow settle on whatever faces the sky, and roughen the colour below it by `grain`. */
export function snowy(mat, { from = 0.55, to = 0.8, color = 0xe9f1fb, grain = 0, size = 4 } = {}) {
  const m = mat.clone();
  m.onBeforeCompile = (s) => {
    s.uniforms.snowColor = { value: new THREE.Color(color) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnowN; varying vec3 vSnowP;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvSnowN = normalize(transpose(inverse(mat3(modelMatrix))) * objectNormal); vSnowP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSnowN; varying vec3 vSnowP; uniform vec3 snowColor;
        float sh(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5); }
        float sn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(sh(i), sh(i + vec3(1,0,0)), f.x), mix(sh(i + vec3(0,1,0)), sh(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(sh(i + vec3(0,0,1)), sh(i + vec3(1,0,1)), f.x), mix(sh(i + vec3(0,1,1)), sh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        diffuseColor.rgb *= 1.0 + (sn(vSnowP * ${size.toFixed(1)}) * 0.6 + sn(vSnowP * ${(size * 3.1).toFixed(1)}) * 0.4 - 0.5) * ${(grain * 2).toFixed(2)};
        float snowN = sn(vSnowP * 3.0) * 0.6 + sn(vSnowP * 9.0) * 0.4;
        float snow = smoothstep(${from.toFixed(2)}, ${to.toFixed(2)}, normalize(vSnowN).y + (snowN - 0.5) * 0.35);
        diffuseColor.rgb = mix(diffuseColor.rgb, snowColor * (0.9 + snowN * 0.14), snow);
        roughnessFactor = mix(roughnessFactor, 1.0, snow);`);
  };
  m.customProgramCacheKey = () => `snow${from}${to}${color}${grain}${size}`;
  return m;
}

/** Plain stone, wood and the like: a colour with some life in it. Bare unless `snow` says otherwise. */
export function rough(color, { grain = 0.25, size = 5, snow = false, ...extra } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.95, ...extra });
  return snowy(m, { grain, size, ...(snow ? (snow === true ? {} : snow) : { from: 2, to: 3 }) });
}

export async function save(name, blob, preview = false) {
  const r = await fetch(`/save?name=${encodeURIComponent(name)}${preview ? '&preview=1' : ''}`, { method: 'POST', body: blob });
  // Never lose work quietly
  if (!r.ok) throw new Error(`Could not save ${name}: ${r.status}`);
}
export const toBlob = (canvas, type = 'image/png', q) => new Promise((r) => canvas.toBlob(r, type, q));
