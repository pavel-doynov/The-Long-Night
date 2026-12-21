import Phaser from 'phaser';
import type { WorldLight } from './structures';
import { setAnchor } from './textures';

/*
 * Art rendered from 3D models by tools/sprites, as an alternative to the figures drawn in code.
 * F2 switches between the two. Anything without a sheet, or whose files are missing, keeps
 * being drawn.
 */

const KEY = 'the-long-night.art';
/** Loaded before the title screen: everything the village needs. */
const START_ACTORS = ['witch', 'wolf', 'snowman', ...['helm_witch', 'weapon_crystal', 'chest_witch'].map((g) => `witch@${g}`)];
/** Only found below ground: loaded in the background once the game runs, which halves the first wait. */
const CRYPT_ACTORS = ['imp', 'ghoul', 'caroler', 'bishop'];
const ACTORS = [...START_ACTORS, ...CRYPT_ACTORS];
const BUILDINGS = ['house_4x3', 'house_3x3', 'church_6x7'] as const;
/** Pictures holding many small things, by the names the drawn art uses. The crypt's comes later. */
const PROP_SETS = ['village', 'loot', 'items'] as const;
const CRYPT_PROPS = 'crypt';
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
    /** Gear only: frames where it's further away than her middle, so it goes under her coat. */
    behind?: string[];
    /** Gear only: the colour its tip glows, if it does. */
    glow?: number | null;
    /** Gloves: each hand has its own frames, "l/…" and "r/…", so one can be in front while the other is behind. */
    hands?: boolean;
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
  private readonly back: Set<string>;

  constructor(
    readonly texture: string,
    readonly meta: SheetFile['meta'],
  ) {
    this.back = new Set(meta.behind);
  }

  /** For gear: whether it's behind her in this frame. */
  behind(frame: string): boolean {
    return this.back.has(frame);
  }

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
/** Where each art file is, with its fingerprint. Set once the list of them has loaded. */
let artUrl = (file: string) => `${import.meta.env.BASE_URL}sprites/${file}`;
const pending = new Map<string, Promise<SpriteSheet | undefined>>();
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
  const url = (artUrl = (file: string) => `${import.meta.env.BASE_URL}sprites/${file}?v=${versions[file] ?? '0'}`);
  for (const a of START_ACTORS) queueSheet(scene, a);
  scene.load.image(TITLE, url('title.webp'));
  for (const b of BUILDINGS) scene.load.image(b, url(`${b}.webp`));
  for (const s of PROP_SETS) {
    scene.load.image(`props_${s}`, url(`${s}.webp`));
    scene.load.json(`props_${s}`, url(`${s}.json`));
  }
  scene.load.json('houses', url('houses.json'));
}

/** Ask for a character's sheet: its list of frames, then the pictures it names. */
function queueSheet(scene: Phaser.Scene, name: string): void {
  const key = `sheet_${name}`;
  scene.load.json(key, artUrl(`${name}.json`));
  // The sheet says how many pictures it's spread over.
  scene.load.once(`filecomplete-json-${key}`, (_key: string, _type: string, file: SheetFile) => {
    file.textures.forEach((t, i) => scene.load.image(`${key}_${i}`, artUrl(t.image)));
  });
}

/** Put a sheet loaded at the start together. */
function makeSheet(scene: Phaser.Scene, name: string): SpriteSheet | undefined {
  const { textures, cache } = scene;
  const key = `sheet_${name}`;
  const file = cache.json.get(key) as SheetFile | undefined;
  if (!file || !file.textures.every((_, i) => textures.exists(`${key}_${i}`))) return undefined;
  const pages = file.textures.map((_, i) => textures.get(`${key}_${i}`).getSourceImage() as HTMLImageElement);
  const sheet = buildSheet(scene, name, file, pages);
  // The pictures now belong to the sheet: don't keep a second copy in graphics memory.
  file.textures.forEach((_, i) => textures.remove(`${key}_${i}`));
  return sheet;
}

/**
 * Turns a picture's address into a ready bitmap, away from the game's thread. ImageDecoder is used
 * where there is one: Firefox decodes for createImageBitmap on the page's own thread even when a
 * worker asks, which stalled the game a fifth of a second each time she put something new on.
 */
const DECODER = `
onmessage = async (e) => {
  const { id, url } = e.data;
  try {
    const data = await (await fetch(url)).arrayBuffer();
    let bm;
    if (typeof ImageDecoder === 'function') {
      const d = new ImageDecoder({ data, type: 'image/webp' });
      const { image } = await d.decode();
      bm = await createImageBitmap(image, { premultiplyAlpha: 'premultiply' });
      image.close();
      d.close();
    } else bm = await createImageBitmap(new Blob([data], { type: 'image/webp' }), { premultiplyAlpha: 'premultiply' });
    postMessage({ id, bm }, [bm]);
  } catch (err) {
    postMessage({ id, error: String(err) });
  }
};`;
let decoder: Worker | null | undefined;
const decoding = new Map<number, { resolve: (b: ImageBitmap) => void; reject: (e: Error) => void }>();
let nextDecode = 0;

function decodeAway(url: string): Promise<ImageBitmap> | null {
  if (decoder === undefined) {
    try {
      decoder = new Worker(URL.createObjectURL(new Blob([DECODER], { type: 'text/javascript' })));
      decoder.onmessage = (e: MessageEvent<{ id: number; bm?: ImageBitmap; error?: string }>) => {
        const job = decoding.get(e.data.id);
        decoding.delete(e.data.id);
        if (e.data.bm) job?.resolve(e.data.bm);
        else job?.reject(new Error(e.data.error));
      };
    } catch {
      decoder = null;
    }
  }
  if (!decoder) return null;
  const id = nextDecode++;
  const done = new Promise<ImageBitmap>((resolve, reject) => decoding.set(id, { resolve, reject }));
  decoder.postMessage({ id, url: new URL(url, location.href).href });
  return done;
}

/**
 * Load a sheet while the game runs, without a hitch: the pictures are made ready away from the
 * game's thread, and go to the graphics card once, straight into the sheet.
 */
async function fetchSheet(scene: Phaser.Scene, name: string): Promise<SpriteSheet | undefined> {
  try {
    const file = (await (await fetch(artUrl(`${name}.json`))).json()) as SheetFile;
    const pages = await Promise.all(
      file.textures.map(async (t): Promise<Page> => {
        const away = decodeAway(artUrl(t.image));
        if (away) return away;
        if (typeof createImageBitmap === 'function') {
          const blob = await (await fetch(artUrl(t.image))).blob();
          // Phaser draws with premultiplied alpha, as it uploads images.
          return createImageBitmap(blob, { premultiplyAlpha: 'premultiply' });
        }
        const img = new Image();
        img.src = artUrl(t.image);
        await img.decode();
        return img;
      }),
    );
    return sheets.get(name) ?? buildSheet(scene, name, file, pages);
  } catch (e) {
    console.warn(`Could not load "${name}"`, e);
    return undefined;
  }
}

/** A picture a sheet is cut from. */
type Page = HTMLImageElement | ImageBitmap;

function buildSheet(scene: Phaser.Scene, name: string, file: SheetFile, pages: Page[]): SpriteSheet | undefined {
  const { textures } = scene;
  const key = `sheet_${name}`;
  if (!file.textures.every((t, i) => t.size.w === pages[i].width && t.size.h === pages[i].height)) {
    console.warn(`The picture and the list of frames for "${name}" don't belong together: drawing it instead`);
    return undefined;
  }
  // No size given: each page has its own.
  // Phaser takes bitmaps as it does images, though its types don't say so.
  const texture = textures.create(key, pages as HTMLImageElement[]);
  if (!texture) return undefined;
  file.textures.forEach((page, i) => {
    for (const { filename, frame: f, spriteSourceSize: at, sourceSize } of page.frames) {
      texture.add(filename, i, f.x, f.y, f.w, f.h)?.setTrim(sourceSize.w, sourceSize.h, at.x, at.y, at.w, at.h);
    }
  });
  const sheet = new SpriteSheet(key, file.meta);
  sheets.set(name, sheet);
  return sheet;
}

/**
 * The sheet for a piece of the witch's gear, such as "helm_woolCap", loading it the first time.
 * Resolves to nothing if there isn't one.
 */
export function gearSheet(scene: Phaser.Scene, gear: string): Promise<SpriteSheet | undefined> {
  const name = `witch@${gear}`;
  const ready = sheets.get(name);
  if (ready || !on) return Promise.resolve(on ? ready : undefined);
  let wait = pending.get(name);
  if (!wait) {
    wait = fetchSheet(scene, name).finally(() => pending.delete(name));
    pending.set(name, wait);
  }
  return wait;
}

/** Free the gear she isn't wearing. Her own hat, staff and coat stay: everyone starts with them. */
export function forgetGear(scene: Phaser.Scene, wearing: Set<string>): void {
  for (const name of [...sheets.keys()]) {
    const gear = name.split('@')[1];
    if (!gear || wearing.has(gear) || (ACTORS as readonly string[]).includes(name)) continue;
    scene.textures.remove(`sheet_${name}`);
    scene.cache.json.remove(`sheet_${name}`);
    sheets.delete(name);
  }
}

/** Call once everything has loaded. */
export function prepareSpriteArt(scene: Phaser.Scene): void {
  const { textures, cache } = scene;
  for (const a of START_ACTORS) makeSheet(scene, a);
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

let cryptArt: Promise<void> | null = null;

/**
 * Start loading what's only found below ground, one picture at a time so no single moment of the
 * game pays for all of it. Call once everything for the village is in.
 */
export function loadCryptArt(scene: Phaser.Scene): Promise<void> {
  cryptArt ??= (async () => {
    for (const name of CRYPT_ACTORS) await (pending.get(name) ?? fetchSheet(scene, name));
    await fetchProps(scene, CRYPT_PROPS);
  })();
  return cryptArt;
}

/** Resolves once the art for this kind of level is in (at once for the village, or when drawing in code). */
export function artFor(kind: 'village' | 'crypt'): Promise<void> {
  return kind === 'village' || !on || !cryptArt ? Promise.resolve() : cryptArt;
}

/** A picture of small things, loaded the same hitch-free way as gear. */
async function fetchProps(scene: Phaser.Scene, set: string): Promise<void> {
  const texture = `props_${set}`;
  try {
    const frames = (await (await fetch(artUrl(`${set}.json`))).json()) as Record<string, PropFrame>;
    const page = await (decodeAway(artUrl(`${set}.webp`)) ?? createImageBitmap(await (await fetch(artUrl(`${set}.webp`))).blob(), { premultiplyAlpha: 'premultiply' }));
    if (scene.textures.exists(texture)) return;
    const t = scene.textures.create(texture, [page as unknown as HTMLImageElement]);
    if (!t) return;
    for (const [name, frame] of Object.entries(frames)) {
      t.add(name, 0, frame.x, frame.y, frame.w, frame.h);
      props.set(name, { texture, frame });
    }
  } catch (e) {
    console.warn(`Could not load the ${set} props`, e);
  }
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
