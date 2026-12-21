import Phaser from 'phaser';
import { forgetGear, gearSheet, spriteSheet, type SpriteSheet } from './spriteArt';
import { drawWitch, WITCH_FOOT_X, WITCH_FOOT_Y, WITCH_H, WITCH_W, type WitchPose } from './witchArt';

/** World tiles covered by one full walk cycle (two steps). */
const STRIDE = 1.3;
/** The same for her rendered sprite, which has longer legs. */
const SPRITE_STRIDE = 2.3;
/** Seconds one round of breathing takes, and falling down. */
const BREATH = 2.8;
const FALL = 0.8;
/** The canvas is drawn larger than it's shown, to keep edges crisp between pixels. */
const RES = 2;
/**
 * Seconds between redraws while she moves, and while she stands. Drawing her is the most
 * expensive part of a frame, and fast screens would do it far more often than anyone can see.
 * Her position still updates every frame.
 */
const REDRAW_MOVING = 1 / 75;
const REDRAW_IDLE = 1 / 40;

let nextId = 0;

/** What she wears that shows on her, and what she has when a slot is empty. */
export const WORN = ['weapon', 'helm', 'chest', 'gloves', 'boots'] as const;
export type WornSlot = (typeof WORN)[number];
const EMPTY: Record<WornSlot, string | null> = { weapon: 'weapon_crystal', helm: 'helm_witch', chest: 'chest_witch', gloves: null, boots: null };
/** How far above her body each layer is drawn. Weapons and gloves behind her go under the coat. */
const STACK = { boots: 1, back: 2, chest: 3, helm: 4, front: 5 } as const;

interface Layer {
  gear: string;
  sheet: SpriteSheet;
  /** One picture, or one for each hand. `side` goes before the frame's name: "", "l/" or "r/". */
  sprites: { side: string; image: Phaser.GameObjects.Image }[];
}

const drop = (layer: Layer | undefined) => layer?.sprites.forEach(({ image }) => image.destroy());

/** Ease an angle toward a target the short way round. */
function turnToward(angle: number, target: number, k: number): number {
  return angle + Phaser.Math.Angle.Wrap(target - angle) * k;
}

/**
 * Shows the Frost Witch and animates her pose. She's redrawn every frame for the exact angle
 * she faces (see witchArt), so turning is a real rotation: the head leads, the body follows,
 * and the hat and cape trail behind.
 */
export class WitchView {
  private readonly sprite: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly texture: Phaser.Textures.CanvasTexture;
  private readonly pose: WitchPose = {
    bodyYaw: Math.PI / 4,
    headYaw: Math.PI / 4,
    hatYaw: Math.PI / 4,
    capeYaw: Math.PI / 4,
    walk: 0,
    phase: 0,
    time: 0,
    lean: 0,
    hatTilt: 0,
    thrust: 0,
    raise: 0,
  };
  private sinceDrawn = Infinity;
  private crystal = { x: 0, y: 0 };
  /** Set when she's shown with rendered sprites instead of being drawn. */
  private readonly sheet: SpriteSheet | undefined;
  private castKind: 'thrust' | 'raise' = 'thrust';
  private castTime = -1;
  private castWindup = 0.1;
  private castLength = 0.4;
  private hurt = 0;
  private readonly layers = new Map<WornSlot, Layer>();
  /** What each slot should show, which may still be loading. */
  private readonly wanted = new Map<WornSlot, string | null>();
  private frameName = '';
  private fallen = 0;
  private dead = false;

  /** Called on each footfall with the foot side (-1 left, 1 right). */
  onStep?: (side: -1 | 1) => void;

  constructor(
    private readonly scene: Phaser.Scene,
    x: number,
    y: number,
  ) {
    const key = `witch_${nextId++}`;
    const tex = scene.textures.createCanvas(key, WITCH_W * RES, WITCH_H * RES);
    if (!tex) throw new Error('Could not create the witch texture');
    this.texture = tex;
    scene.events.once('shutdown', () => scene.textures.remove(key));

    this.shadow = scene.add.image(x, y, 'shadow');
    this.sheet = spriteSheet('witch');
    if (this.sheet) {
      const { texture, meta } = this.sheet;
      this.sprite = scene.add
        .image(x, y, texture, this.sheet.frame('idle', 0, 0))
        .setOrigin(meta.footX / meta.width, meta.footY / meta.height)
        .setScale(1 / meta.res);
    } else {
      this.sprite = scene.add
        .image(x, y, key)
        .setOrigin(WITCH_FOOT_X / WITCH_W, WITCH_FOOT_Y / WITCH_H)
        .setScale(1 / RES);
    }
    this.glow = scene.add.image(x, y, 'light').setTint(0x3f9dff).setBlendMode(Phaser.BlendModes.ADD).setScale(0.2);
    this.wear({});
  }

  /**
   * Show what she has on: for each slot, the item's base name (e.g. "woolCap"), or nothing.
   * Pieces load the first time they're worn; until then she keeps what she had.
   */
  wear(equipped: Partial<Record<WornSlot, string>>): void {
    if (!this.sheet) return;
    for (const slot of WORN) {
      const gear = equipped[slot] ? `${slot}_${equipped[slot]}` : EMPTY[slot];
      if (this.wanted.has(slot) && this.wanted.get(slot) === gear) continue;
      this.wanted.set(slot, gear);
      if (!gear) {
        drop(this.layers.get(slot));
        this.layers.delete(slot);
        continue;
      }
      void gearSheet(this.scene, gear).then((sheet) => {
        // Gone, or changed again while it loaded
        if (!this.sprite.active || this.wanted.get(slot) !== gear) return;
        const fallback = EMPTY[slot];
        if (!sheet) {
          if (fallback && fallback !== gear) this.wear({ ...this.wornNow(), [slot]: undefined });
          return;
        }
        drop(this.layers.get(slot));
        const frame = this.frameName || sheet.frame('idle', 0, 0);
        const sprites = (sheet.meta.hands ? ['l/', 'r/'] : ['']).map((side) => ({
          side,
          image: this.scene.add
            .image(this.sprite.x, this.sprite.y, sheet.texture, side + frame)
            .setOrigin(this.sprite.originX, this.sprite.originY)
            .setScale(this.sprite.scaleX)
            .setAlpha(this.sprite.alpha),
        }));
        this.layers.set(slot, { gear, sheet, sprites });
        // Keep what she's about to wear and what's still on her while the rest loads
        const keep = new Set([...this.wanted.values(), ...[...this.layers.values()].map((l) => l.gear)]);
        forgetGear(this.scene, new Set([...keep].filter((g): g is string => !!g)));
      });
    }
  }

  /** What's worn now, by base name, for asking again. */
  private wornNow(): Partial<Record<WornSlot, string>> {
    const out: Partial<Record<WornSlot, string>> = {};
    for (const [slot, gear] of this.wanted) if (gear && gear !== EMPTY[slot]) out[slot] = gear.slice(slot.length + 1);
    return out;
  }

  /** Play a casting motion. The effect leaves the staff after `windup` seconds. */
  cast(kind: 'thrust' | 'raise', windup: number, length: number): void {
    this.castKind = kind;
    this.castTime = 0;
    this.castWindup = windup;
    this.castLength = length;
  }

  flinch(): void {
    this.hurt = 0.16;
  }

  setDead(dead: boolean): void {
    this.dead = dead;
    if (!dead) this.fallen = 0;
  }

  /** Blink while she can't be hurt. */
  setGuarded(guarded: boolean): void {
    const alpha = guarded ? 0.6 + 0.3 * Math.sin(this.pose.time * 18) : 1;
    this.sprite.setAlpha(alpha);
    for (const layer of this.layers.values()) for (const { image } of layer.sprites) image.setAlpha(alpha);
  }

  /**
   * @param speedFrac current speed / top speed, 0..1
   * @param dirX, dirY direction of travel in world tiles
   * @param distance tiles travelled since last frame
   */
  update(dt: number, x: number, y: number, depth: number, speedFrac: number, dirX: number, dirY: number, distance: number): void {
    const p = this.pose;
    p.time += dt;
    const k = (rate: number) => 1 - Math.exp(-rate * dt);

    p.walk += (Math.min(1, speedFrac * 1.3) - p.walk) * k(11);

    // World direction to on-screen ground angle (undoing the isometric squash).
    this.animateCast(dt);
    const casting = this.castTime >= 0;
    const target = Math.atan2(dirX + dirY, dirX - dirY);
    p.headYaw = turnToward(p.headYaw, target, k(casting ? 30 : 17));
    p.bodyYaw = turnToward(p.bodyYaw, target, k(casting ? 26 : 11));
    p.hatYaw = turnToward(p.hatYaw, p.headYaw, k(12));
    p.capeYaw = turnToward(p.capeYaw, p.bodyYaw, k(8));

    // A foot lands each time the legs are furthest apart.
    const landing = () => Math.floor((p.phase - Math.PI / 2) / Math.PI);
    const before = landing();
    p.phase += (distance / (this.sheet ? SPRITE_STRIDE : STRIDE)) * Math.PI * 2;
    const after = landing();
    if (after !== before && p.walk > 0.1) this.onStep?.(after % 2 === 0 ? 1 : -1);
    // Bring the feet back together once she has stopped.
    if (speedFrac < 0.05) p.phase += (Math.round(p.phase / Math.PI) * Math.PI - p.phase) * k(12);

    // Lean where she's heading; the hat tips the other way, a little late.
    p.lean += (Math.cos(p.bodyYaw) * 0.07 * p.walk - p.lean) * k(9);
    p.hatTilt += (-p.lean * 0.9 + Math.sin(p.phase * 2) * 0.03 * p.walk - p.hatTilt) * k(7);

    this.sinceDrawn += dt;
    const busy = p.walk > 0.02 || casting;
    if (this.sheet) this.showSprite(this.sheet);
    else if (this.sinceDrawn >= (busy ? REDRAW_MOVING : REDRAW_IDLE)) {
      this.sinceDrawn = 0;
      this.redraw();
    }
    const { crystal } = this;

    // Dead, she topples sideways into the snow.
    this.fallen = this.dead ? Math.min(1, this.fallen + dt * (this.sheet ? 1 / FALL : 2.6)) : 0;
    const drop = this.sheet ? 0 : this.fallen * this.fallen;
    const side = Math.cos(p.bodyYaw) >= 0 ? 1 : -1;
    this.sprite.setPosition(x - side * drop * 26, y).setRotation(side * drop * 1.45).setDepth(depth);
    this.hurt = Math.max(0, this.hurt - dt);
    if (this.hurt > 0) this.sprite.setTint(0xff7a7a);
    else this.sprite.clearTint();
    for (const [slot, { sheet, sprites }] of this.layers) {
      for (const { side, image } of sprites) {
        const frame = side + this.frameName;
        const place = slot === 'weapon' || slot === 'gloves' ? (sheet.behind(frame) ? 'back' : 'front') : slot;
        if (image.frame.name !== frame) image.setFrame(frame, false, false);
        image.setPosition(this.sprite.x, y).setRotation(this.sprite.rotation).setDepth(depth + STACK[place] * 1e-4);
        if (this.hurt > 0) image.setTint(0xff7a7a);
        else image.clearTint();
      }
    }
    const staff = this.layers.get('weapon')?.sheet;
    const glows = !this.sheet || !!staff?.meta.glow;
    if (staff?.meta.glow) this.glow.setTint(staff.meta.glow);
    this.shadow.setPosition(x, y).setDepth(depth - 0.003);
    this.glow
      .setPosition(x + crystal.x, y + crystal.y)
      .setDepth(depth + 0.003)
      .setScale(0.2 + (p.thrust + p.raise) * 0.25)
      .setAlpha(this.dead || !glows ? 0 : 0.75 + Math.sin(p.time * 3.1) * 0.15);
  }

  /** Pick the sprite that fits what she's doing. */
  private showSprite(sheet: SpriteSheet): void {
    const p = this.pose;
    const stride = Phaser.Math.Wrap((p.phase - Math.PI / 2) / (Math.PI * 2) + 0.5, 0, 1);
    const cast = Math.max(p.thrust, p.raise);
    let frame: string;
    if (this.dead) frame = sheet.at('death', p.bodyYaw, this.fallen);
    else if (p.walk > 0.5 && cast > 0.3) frame = sheet.at('moveraise', p.bodyYaw, stride);
    else if (p.walk > 0.7) frame = sheet.at('move', p.bodyYaw, stride);
    else if (cast > 0.08) frame = sheet.at(p.raise > p.thrust ? 'raise' : 'thrust', p.bodyYaw, cast);
    // Setting off and stopping pass through a smaller stride.
    else if (p.walk > 0.15) frame = sheet.at('ease', p.bodyYaw, stride);
    else frame = sheet.at('idle', p.bodyYaw, (p.time / BREATH) % 1);
    if (this.sprite.frame.name !== frame) this.sprite.setFrame(frame, false, false);
    this.frameName = frame;
    // The glow sits on the tip of whatever she carries.
    const [x, y] = (this.layers.get('weapon')?.sheet ?? sheet).tip(frame);
    this.crystal = { x, y };
  }

  private redraw(): void {
    const ctx = this.texture.getContext();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.texture.width, this.texture.height);
    ctx.setTransform(RES, 0, 0, RES, WITCH_FOOT_X * RES, WITCH_FOOT_Y * RES);
    this.crystal = drawWitch(ctx, this.pose);
    this.texture.refresh();
  }

  private animateCast(dt: number): void {
    const p = this.pose;
    let amount = 0;
    if (this.castTime >= 0) {
      this.castTime += dt;
      const t = this.castTime;
      amount = t < this.castWindup ? t / this.castWindup : 1 - (t - this.castWindup) / (this.castLength - this.castWindup);
      if (t >= this.castLength || this.dead) {
        this.castTime = -1;
        amount = 0;
      }
    }
    const eased = amount * amount * (3 - 2 * amount);
    p.thrust = this.castKind === 'thrust' ? eased : 0;
    p.raise = this.castKind === 'raise' ? eased : 0;
  }
}
