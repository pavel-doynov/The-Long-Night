import Phaser from 'phaser';
import type { WorldLight } from './structures';
import { setAnchor } from './textures';

/*
 * Art rendered from 3D models by tools/sprites, as an alternative to the figures drawn in code.
 * F2 switches between the two. Anything without a sheet, or whose files are missing, keeps
 * being drawn.
 */

const KEY = 'the-long-night.art';
const ACTORS = ['witch', 'wolf', 'snowman', 'imp', 'ghoul', 'caroler', 'bishop'] as const;
const BUILDINGS = ['house_4x3', 'house_3x3', 'church_6x7'] as const;
/** Pictures holding many small things, by the names the drawn art uses. */
const PROP_SETS = ['village', 'crypt', 'loot', 'items'] as const;
const TITLE = 'title_rendered';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What tools/sprites writes: each frame cut down to what can be seen, and where it was cut from. */
interface SheetFile {
  textures: { image: string; size: { w: number; h: number }; frames: { filename: string; frame: Box; spriteSourceSize: Box; sourceSize: { w: number; h: number } }[] }[];
  meta: {
    res: number;
    /** World tiles covered by one movement cycle, and the height of the body's middle in px. Enemies only. */
    stride?: number;
    middle?: number;
    width: number;
    height: number;
    footX: number;
    footY: number;
    anims: Record<string, { frames: number; yaws: number }>;
    /** Where the staff's crystal is in each frame, px from her feet. */
    tips?: Record<string, [number, number]>;
  };
}

export interface BuildingArt {
  key: string;
  originX: number;
  originY: number;
  lights: WorldLight[];
  chimney?: { x: number; y: number; z: number };
}

/** Where a prop is in its picture, and the point of it that stands on the ground. */
interface PropFrame extends Box {
  foot: [number, number];
}

/** All the frames of one character. */
export class SpriteSheet {
  constructor(
    readonly texture: string,
    readonly meta: SheetFile['meta'],
  ) {}

  /** Name of the frame for an action facing `yaw` (0 = right, PI/2 = toward the viewer). */
  frame(anim: string, yaw: number, index: number): string {
    const a = this.meta.anims[anim];
    const step = Phaser.Math.Wrap(Math.round((yaw / (Math.PI * 2)) * a.yaws), 0, a.yaws);
    return `${anim}_${step}_${Phaser.Math.Clamp(Math.floor(index), 0, a.frames - 1)}`;
  }

  /** The frame `t` (0..1) of the way through an action. */
  at(anim: string, yaw: number, t: number): string {
    return this.frame(anim, yaw, t * this.meta.anims[anim].frames);
  }

  tip(frame: string): [number, number] {
    return this.meta.tips?.[frame] ?? [0, -60];
  }
}

const sheets = new Map<string, SpriteSheet>();
let buildings: Record<string, Omit<BuildingArt, 'key'>> = {};
const props = new Map<string, { texture: string; frame: PropFrame }>();
let on = true;
try {
  on = localStorage.getItem(KEY) !== 'drawn';
} catch {
  // No storage: start with the new art every time.
}

/**
 * Call from a scene's preload. Every file is asked for by a fingerprint of what's in it: without
 * that, a browser may keep an old list of frames and use it to cut up a new picture.
 */
export function loadSpriteArt(scene: Phaser.Scene): void {
  scene.load.json('art_versions', `${import.meta.env.BASE_URL}sprites/versions.json?t=${Date.now()}`);
  scene.load.once('filecomplete-json-art_versions', (_key: string, _type: string, versions: Record<string, string>) => queueArt(scene, versions));
}

function queueArt(scene: Phaser.Scene, versions: Record<string, string>): void {
  const url = (file: string) => `${import.meta.env.BASE_URL}sprites/${file}?v=${versions[file] ?? '0'}`;
  for (const a of ACTORS) {
    const key = `sheet_${a}`;
    scene.load.json(key, url(`${a}.json`));
    // The sheet says how many pictures it's spread over.
    scene.load.once(`filecomplete-json-${key}`, (_key: string, _type: string, file: SheetFile) => {
      file.textures.forEach((t, i) => scene.load.image(`${key}_${i}`, url(t.image)));
    });
  }
  scene.load.image(TITLE, url('title.webp'));
  for (const b of BUILDINGS) scene.load.image(b, url(`${b}.webp`));
  for (const s of PROP_SETS) {
    scene.load.image(`props_${s}`, url(`${s}.webp`));
    scene.load.json(`props_${s}`, url(`${s}.json`));
  }
  scene.load.json('houses', url('houses.json'));
}

/** Call once everything has loaded. */
export function prepareSpriteArt(scene: Phaser.Scene): void {
  const { textures, cache } = scene;
  for (const a of ACTORS) {
    const key = `sheet_${a}`;
    const file = cache.json.get(key) as SheetFile | undefined;
    if (!file || !file.textures.every((_, i) => textures.exists(`${key}_${i}`))) continue;
    const pages = file.textures.map((_, i) => textures.get(`${key}_${i}`).getSourceImage() as HTMLImageElement);
    if (!file.textures.every((t, i) => t.size.w === pages[i].width && t.size.h === pages[i].height)) {
      console.warn(`The picture and the list of frames for "${a}" don't belong together: drawing it instead`);
      continue;
    }
    // No size given: each page has its own.
    const texture = textures.create(key, pages);
    if (!texture) continue;
    file.textures.forEach((page, i) => {
      for (const { filename, frame: f, spriteSourceSize: at, sourceSize } of page.frames) {
        texture.add(filename, i, f.x, f.y, f.w, f.h)?.setTrim(sourceSize.w, sourceSize.h, at.x, at.y, at.w, at.h);
      }
    });
    // The pictures now belong to the sheet: don't keep a second copy in graphics memory.
    file.textures.forEach((_, i) => textures.remove(`${key}_${i}`));
    sheets.set(a, new SpriteSheet(key, file.meta));
  }
  for (const s of PROP_SETS) {
    const texture = `props_${s}`;
    const frames = cache.json.get(texture) as Record<string, PropFrame> | undefined;
    if (!frames || !textures.exists(texture)) continue;
    for (const [name, frame] of Object.entries(frames)) {
      textures.get(texture).add(name, 0, frame.x, frame.y, frame.w, frame.h);
      props.set(name, { texture, frame });
    }
  }
  buildings = {};
  const meta = (cache.json.get('houses') ?? {}) as typeof buildings;
  for (const b of BUILDINGS) if (meta[b] && textures.exists(b)) buildings[b] = meta[b];
}

/** Switch between rendered and drawn art. Scenes pick it up when they're built. */
export function toggleSpriteArt(): void {
  on = !on;
  try {
    localStorage.setItem(KEY, on ? 'rendered' : 'drawn');
  } catch {
    // Fine: it just won't be remembered.
  }
}

export function spriteSheet(type: string): SpriteSheet | undefined {
  return on ? sheets.get(type) : undefined;
}

export function buildingArt(kind: string, w: number, h: number): BuildingArt | undefined {
  const key = `${kind}_${w}x${h}`;
  return on && buildings[key] ? { key, ...buildings[key] } : undefined;
}

/** The picture behind the title screen, if there's a rendered one. */
export function titleArt(scene: Phaser.Scene): string | undefined {
  return on && scene.textures.exists(TITLE) ? TITLE : undefined;
}

/** Where to find a rendered prop, for painting it into something larger. */
export function propStamp(key: string): { texture: string; frame: string; originX: number; originY: number } | undefined {
  const p = on ? props.get(key) : undefined;
  return p && { texture: p.texture, frame: key, originX: p.frame.foot[0] / p.frame.w, originY: p.frame.foot[1] / p.frame.h };
}

/** Show an image as a prop, standing on its position: rendered if there is one, or else drawn. */
export function showProp(img: Phaser.GameObjects.Image, key: string, anchor: string): Phaser.GameObjects.Image {
  const p = on ? props.get(key) : undefined;
  if (!p) return setAnchor(img.setTexture(key), anchor);
  const { frame } = p;
  return img.setTexture(p.texture, key).setOrigin(frame.foot[0] / frame.w, frame.foot[1] / frame.h);
}

/** Put a prop in the world. `anchor` names its entry in PROP_ORIGIN, for when it's drawn. */
export function addProp(scene: Phaser.Scene, x: number, y: number, key: string, anchor = key): Phaser.GameObjects.Image {
  return showProp(scene.add.image(x, y, '__DEFAULT'), key, anchor);
}
