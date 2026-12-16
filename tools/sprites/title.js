import * as THREE from 'three';
import * as cast from './cast.js';
import { church, house, PLANS } from './houses.js';
import { shrineModel, VILLAGE } from './props.js';
import { renderer, rough, save, toBlob } from './stage.js';

/* The picture behind the title: the witch looks down on the village at night. */

const W = 1920;
const H = 1080;

function sky() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H);
  for (const [o, col] of [[0, '#050814'], [0.35, '#0e1832'], [0.56, '#263a66'], [1, '#33497a']]) g.addColorStop(o, col);
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  let seed = 12;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 420; i++) {
    x.fillStyle = `rgba(222,233,255,${(0.12 + r() * 0.65).toFixed(2)})`;
    x.beginPath();
    x.arc(r() * W, r() * H * 0.55, 0.5 + r() * 1.1, 0, 7);
    x.fill();
  }
  const [mx, my] = [330, 200];
  const halo = x.createRadialGradient(mx, my, 0, mx, my, 420);
  halo.addColorStop(0, 'rgba(196,216,255,0.5)');
  halo.addColorStop(0.25, 'rgba(176,202,255,0.18)');
  halo.addColorStop(1, 'rgba(176,202,255,0)');
  x.fillStyle = halo;
  x.fillRect(0, 0, W, H);
  const disc = x.createRadialGradient(mx - 14, my - 14, 4, mx, my, 62);
  disc.addColorStop(0, '#ffffff');
  disc.addColorStop(1, '#cbd8ee');
  x.fillStyle = disc;
  x.beginPath();
  x.arc(mx, my, 56, 0, 7);
  x.fill();
  x.fillStyle = 'rgba(150,168,200,0.28)';
  for (const [dx, dy, q] of [[-18, -10, 12], [16, 14, 15], [8, -24, 8], [-8, 24, 9]]) {
    x.beginPath();
    x.arc(mx + dx, my + dy, q, 0, 7);
    x.fill();
  }
  return c;
}

/** Lie of the land: a bank in front, falling away to the village. */
const land = (x, z) => Math.sin(x * 0.22 + 1) * 0.22 + Math.sin(x * 0.09 - z * 0.13) * 0.35 + (z > 8 ? (z - 8) * 0.17 : 0) + (z < -14 ? (-14 - z) * 0.11 : 0);

export async function buildTitle(preview = false) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x2a3f6c, 18, 62);
  scene.add(new THREE.HemisphereLight(0x6f8fd0, 0x1c2644, 1.15));
  const moon = new THREE.DirectionalLight(0xb4ccff, 1.9);
  moon.position.set(-16, 17, -5);
  moon.castShadow = true;
  moon.shadow.mapSize.set(4096, 4096);
  Object.assign(moon.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 80 });
  moon.shadow.bias = -0.0008;
  moon.shadow.normalBias = 0.03;
  scene.add(moon);

  const geo = new THREE.PlaneGeometry(140, 110, 280, 220);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -28);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, land(p.getX(i), p.getZ(i)) + Math.sin(p.getX(i) * 2.1) * Math.sin(p.getZ(i) * 1.7) * 0.03);
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, rough(0xdbe6f7, { grain: 0.06, size: 0.8 }));
  ground.receiveShadow = true;
  scene.add(ground);

  const put = (obj, x, z, turn = 0, size = 1, sink = 0) => {
    const g = new THREE.Group();
    g.add(obj);
    g.position.set(x, land(x, z) - sink, z);
    g.rotation.y = turn;
    g.scale.setScalar(size);
    g.traverse((o) => o.isMesh && (o.castShadow = o.receiveShadow = true));
    scene.add(g);
    return g;
  };
  const shine = (x, z, color, power, reach = 7, up = 0.8) => {
    const l = new THREE.PointLight(color, power, reach, 1.6);
    l.position.set(x, land(x, z) + up, z);
    scene.add(l);
  };
  for (const [plan, x, z, turn] of [['house_4x3', -12.5, -5, 0.25], ['house_3x3', -8, -10, 0.12], ['house_4x3', -14.5, -14, 0.1], ['house_3x3', -3.4, -14.5, 0], ['house_4x3', 2.4, -18.5, -0.05], ['house_3x3', 17.2, -9, -0.5]]) {
    const { g } = await house(PLANS[plan]);
    put(g, x, z, turn, 1.05, 0.06);
    shine(x + 1.8, z + 4, 0xffa245, 14);
  }
  const { g: big } = await church();
  put(big, 8.6, -17.5, -0.3, 1.12, 0.08);
  shine(10.2, -8.6, 0xff6a20, 16, 8, 0.9);

  // Pines: a wall of them behind, a few up close to frame it
  const trees = [];
  for (const k of ['tree_0', 'tree_1', 'tree_2', 'tree_3']) trees.push(await VILLAGE[k][0]());
  let seed = 5;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) {
    const x = (r() - 0.5) * 84;
    const z = -20 - r() * 24;
    put(trees[i % 4].clone(), x, z, r() * 6, 1 + r() * 0.5, 0.05);
  }
  for (const [x, z, s] of [[-7.2, 7.4, 1.35], [-9.4, 5.2, 1.5], [-11.5, 2.6, 1.4], [8.4, 6.2, 1.45], [10.4, 3.2, 1.6], [12.6, 0.6, 1.4], [-17, -1, 1.5], [17, -3, 1.5], [6.9, 8.4, 1.1]]) put(trees[Math.abs(Math.round(x * 3)) % 4].clone(), x, z, x * 2, s, 0.05);
  put(await VILLAGE.tree_4[0](), 12.5, 2.2, 1, 1.3);

  const lampAt = async (x, z) => {
    put(await VILLAGE.lamp[0](), x, z);
    shine(x, z + 0.2, 0xffbe66, 9, 6, 2.3);
  };
  await lampAt(-2.4, -3.6);
  await lampAt(5.4, -8.4);
  await lampAt(-5.6, -8);
  put(shrineModel(true), 4.5, 0.6, 0.3, 1.1);
  shine(4.5, 1.0, 0xffc060, 10, 7, 1.9);
  for (const [x, z] of [[13.4, -4.6], [12.2, -2.9], [14.6, -2.8], [11.2, -5]]) put(await VILLAGE.tomb[0](), x, z, 0.2 + x);

  // She stands on the bank with her back to us
  const she = await cast.witch();
  she.pose('idle', 0.2);
  put(she.root, -3.6, 5.4, Math.PI - 0.45, 1.0);
  shine(-3.0, 4.9, 0x58c0ff, 2.2, 3, 2.2);

  const cam = new THREE.PerspectiveCamera(38, W / H, 0.1, 200);
  cam.position.set(0, land(0, 15) + 3.2, 17.5);
  cam.lookAt(0, 4.7, -6);
  renderer.setPixelRatio(1);
  renderer.setSize(W * 2, H * 2, false);
  renderer.render(scene, cam);

  const c = sky();
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  const shot = await createImageBitmap(renderer.domElement);
  x.drawImage(shot, 0, 0, W, H);
  // Light spills a little from everything that's lit
  const bloom = document.createElement('canvas');
  bloom.width = W / 4;
  bloom.height = H / 4;
  const b = bloom.getContext('2d');
  b.filter = 'brightness(0.62) contrast(3.4) saturate(1.5) blur(5px)';
  b.drawImage(shot, 0, 0, W / 4, H / 4);
  x.globalCompositeOperation = 'screen';
  x.globalAlpha = 0.5;
  x.drawImage(bloom, 0, 0, W, H);
  x.globalCompositeOperation = 'source-over';
  x.globalAlpha = 1;
  // Darker at the top and the sides, where words go
  const v = x.createRadialGradient(W / 2, H * 0.6, 200, W / 2, H * 0.6, 1180);
  v.addColorStop(0, 'rgba(4,6,14,0)');
  v.addColorStop(0.6, 'rgba(4,6,14,0.12)');
  v.addColorStop(1, 'rgba(4,6,14,0.78)');
  x.fillStyle = v;
  x.fillRect(0, 0, W, H);
  await save(`title.${preview ? 'png' : 'webp'}`, await toBlob(c, preview ? 'image/png' : 'image/webp', 0.9), preview);
  return 'title';
}
