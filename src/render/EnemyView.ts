import Phaser from 'phaser';
import { COMBAT_DEFS } from '../data';
import type { Actor } from '../sim/actor';
import { ENEMY_ART, type EnemyAnim, type EnemyArt } from './enemyArt';
import { worldToScreen } from './iso';
import type { Light, LightLayer } from './LightLayer';
import { spriteSheet, type SpriteSheet } from './spriteArt';

/** Directions drawn around the circle. Every frame is kept in graphics memory, so more isn't free. */
const YAW_STEPS = 16;
/** Canvases are drawn larger than shown, to keep edges crisp between pixels. */
const RES = 1.5;
const STRIKE_SECONDS = 0.3;
const FLASH_SECONDS = 0.08;
const ELITE_SCALE = 1.22;
/** Seconds it takes a rendered enemy to fall, and how long it then lies there. */
const FALL = 0.6;
const LIE = 2.4;
/** Killed on the run it skids on for this many seconds' worth of its speed. */
const SKID = 0.2;
const HOVER_GLOW = 0xff6a4a;
const CHILL_TINT = 0x9fd0ff;
const FROZEN_TINT = 0x6fb8ff;

/** Draw an enemy frame the first time it's needed and keep it for every enemy of that kind. */
function frameKey(scene: Phaser.Scene, type: string, art: EnemyArt, yaw: number, anim: EnemyAnim, frame: number): string {
  const step = Phaser.Math.Wrap(Math.round((yaw / (Math.PI * 2)) * YAW_STEPS), 0, YAW_STEPS);
  const key = `enemy_${type}_${anim}_${step}_${frame}`;
  if (!scene.textures.exists(key)) {
    const res = art.res ?? RES;
    const tex = scene.textures.createCanvas(key, art.width * res, art.height * res);
    if (!tex) throw new Error(`Could not create texture ${key}`);
    const ctx = tex.getContext();
    ctx.setTransform(res, 0, 0, res, art.footX * res, art.footY * res);
    const n = art.frames[anim];
    // Loops divide the circle evenly; one-off actions run from start to finish.
    const t = anim === 'idle' || anim === 'move' ? frame / n : n > 1 ? frame / (n - 1) : 1;
    art.draw(ctx, (step / YAW_STEPS) * Math.PI * 2, anim, t);
    tex.refresh();
  }
  return key;
}

/**
 * Draws every frame of the given enemies ahead of time, a few per call, so meeting a new pack
 * doesn't stall the game. Call it each frame until it returns true.
 */
export function createFrameWarmer(scene: Phaser.Scene, types: string[]): (budgetMs: number) => boolean {
  const todo = (function* () {
    for (const anim of ['move', 'idle', 'wind', 'strike'] as const) {
      for (const type of types) {
        if (spriteSheet(type)) continue;
        const art = ENEMY_ART[type];
        for (let f = 0; f < art.frames[anim]; f++) {
          for (let y = 0; y < YAW_STEPS; y++) yield frameKey(scene, type, art, (y / YAW_STEPS) * Math.PI * 2, anim, f);
        }
      }
    }
  })();
  return (budgetMs) => {
    const start = performance.now();
    while (performance.now() - start < budgetMs) if (todo.next().done) return true;
    return false;
  };
}

/** One enemy on screen. */
export class EnemyView {
  readonly art: EnemyArt;
  readonly sprite: Phaser.GameObjects.Image;
  /** Set when it's shown with rendered sprites instead of being drawn. */
  private readonly sheet: SpriteSheet | undefined;
  /** Ground position in screen px, after interpolation. */
  x = 0;
  y = 0;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly ice: Phaser.GameObjects.Image;
  private glow?: Phaser.FX.Glow;
  private glowColor: number | null = null;
  /** Colour of an elite's outline. */
  private readonly eliteColor: number | null;
  private readonly size: number;
  private readonly aura?: Phaser.GameObjects.Image;
  private readonly light?: Light;
  private yaw: number;
  private phase = Math.random();
  private idleTime = Math.random() * 10;
  private flash = 0;
  private windTotal = 0;
  private windTime = -1;
  private strikeTime = -1;
  private lastX: number;
  private lastY: number;
  /** Tiles per second, smoothed a little. */
  private velX = 0;
  private velY = 0;
  private depthFor: (x: number, y: number) => number = () => 0;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly actor: Actor,
    private readonly lights: LightLayer,
  ) {
    this.sheet = spriteSheet(actor.type);
    const drawn = ENEMY_ART[actor.type];
    const meta = this.sheet?.meta;
    this.art = meta ? { ...drawn, stride: meta.stride ?? drawn.stride, middle: meta.middle ?? drawn.middle } : drawn;
    this.yaw = this.targetYaw();
    const elite = actor.elite.length > 0;
    this.size = elite ? ELITE_SCALE : 1;
    this.eliteColor = elite ? Phaser.Display.Color.HexStringToColor(COMBAT_DEFS.elites.mods[actor.elite[0]].color).color : null;
    if (this.art.light) this.light = lights.add({ x: actor.x, y: actor.y, z: this.art.middle * 0.6, flicker: true, ...this.art.light });
    if (actor.elite.includes('frostbound')) {
      const r = COMBAT_DEFS.elites.aura.radius * 45.25;
      this.aura = scene.add.image(0, 0, 'nova_wave').setTint(0x7fd0ff).setDepth(2).setScale((r * 2) / 320, r / 160);
    }
    this.lastX = actor.x;
    this.lastY = actor.y;
    this.shadow = scene.add.image(0, 0, 'shadow').setScale(this.art.shadow * this.size);
    if (this.sheet) {
      const { texture, meta } = this.sheet;
      this.sprite = scene.add.image(0, 0, texture, this.sheet.frame('idle', 0, 0)).setOrigin(meta.footX / meta.width, meta.footY / meta.height);
    } else {
      this.sprite = scene.add
        .image(0, 0, frameKey(scene, actor.type, this.art, this.yaw, 'idle', 0))
        .setOrigin(this.art.footX / this.art.width, this.art.footY / this.art.height);
    }
    this.sprite.preFX?.setPadding(10);
    this.ice = scene.add.image(0, 0, 'ice_block').setOrigin(0.5, 0.88).setVisible(false);
  }

  /** The direction it faces in the world, as an angle on screen. */
  private targetYaw(): number {
    const a = this.actor;
    return Math.atan2(a.dirX + a.dirY, a.dirX - a.dirY);
  }

  onHit(): void {
    this.flash = FLASH_SECONDS;
  }

  onWindup(seconds: number): void {
    this.windTotal = seconds;
    this.windTime = 0;
    this.strikeTime = -1;
  }

  onStrike(): void {
    this.windTime = -1;
    this.strikeTime = 0;
  }

  setHovered(on: boolean): void {
    const want = on ? HOVER_GLOW : this.eliteColor;
    if (want === this.glowColor) return;
    this.glowColor = want;
    if (this.glow) this.sprite.preFX?.remove(this.glow);
    this.glow = want === null ? undefined : this.sprite.preFX?.addGlow(want, on ? 3 : 2.2, 0, false, 0.15, 8);
  }

  /** Height of the top of its head, px. */
  get top(): number {
    return (this.art.middle * 2 + 10) * this.size;
  }

  update(dt: number, alpha: number, depthFor: (x: number, y: number) => number): void {
    const a = this.actor;
    const art = this.art;
    const wx = a.prevX + (a.x - a.prevX) * alpha;
    const wy = a.prevY + (a.y - a.prevY) * alpha;
    const p = worldToScreen(wx, wy);
    this.x = p.x;
    this.y = p.y;
    const frozen = a.frozen > 0;
    this.flash = Math.max(0, this.flash - dt);
    if (this.light) {
      this.light.x = wx;
      this.light.y = wy;
    }

    if (!frozen) {
      this.yaw += Phaser.Math.Angle.Wrap(this.targetYaw() - this.yaw) * (1 - Math.exp(-art.turnRate * dt));
      this.idleTime += dt;
      if (a.moving) this.phase += Math.hypot(wx - this.lastX, wy - this.lastY) / art.stride;
      if (this.windTime >= 0) this.windTime += dt;
      if (this.strikeTime >= 0) {
        this.strikeTime += dt;
        if (this.strikeTime > STRIKE_SECONDS) this.strikeTime = -1;
      }
    } else {
      this.windTime = -1;
    }
    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 25);
      this.velX += ((wx - this.lastX) / dt - this.velX) * k;
      this.velY += ((wy - this.lastY) / dt - this.velY) * k;
    }
    this.depthFor = depthFor;
    this.lastX = wx;
    this.lastY = wy;

    let anim: EnemyAnim = a.moving ? 'move' : 'idle';
    let t = a.moving ? this.phase % 1 : (this.idleTime * 0.6) % 1;
    let reach = 0;
    if (this.strikeTime >= 0) {
      anim = 'strike';
      t = this.strikeTime / STRIKE_SECONDS;
      reach = Math.sin(Math.min(1, t * 1.2) * Math.PI) * art.lunge;
    } else if (this.windTime >= 0) {
      anim = 'wind';
      t = Math.min(1, this.windTime / this.windTotal);
      reach = -t * art.lunge * 0.3;
    }
    const hop = anim === 'move' && a.type === 'snowman' ? Math.abs(Math.sin(this.phase * Math.PI * 2)) * 3 : 0;
    const depth = depthFor(wx, wy);

    if (this.sheet) {
      const name = this.sheet.at(anim, this.yaw, t);
      if (this.sprite.frame.name !== name) this.sprite.setFrame(name, false, false);
    } else {
      const frame = Math.min(art.frames[anim] - 1, Math.floor(t * art.frames[anim]));
      this.sprite.setTexture(frameKey(this.scene, a.type, art, this.yaw, anim, frame));
    }
    this.sprite
      .setScale(this.size / (this.sheet?.meta.res ?? art.res ?? RES))
      .setPosition(p.x + Math.cos(this.yaw) * reach, p.y + Math.sin(this.yaw) * reach * 0.5 - hop)
      .setDepth(depth);
    this.aura?.setPosition(p.x, p.y).setAlpha(0.42 + Math.sin(this.idleTime * 2.6) * 0.1);
    this.shadow.setPosition(p.x, p.y).setDepth(depth - 0.003);
    this.ice
      .setVisible(frozen)
      .setPosition(p.x, p.y + 3)
      .setScale(art.width / 80, art.middle / 24 + 0.25)
      .setDepth(depth + 0.003)
      .setAlpha(Math.min(0.85, a.frozen * 3));

    if (this.flash > 0) this.sprite.setTintFill(0xffffff);
    else if (frozen) this.sprite.setTint(FROZEN_TINT);
    else if (a.chill > 0) this.sprite.setTint(CHILL_TINT);
    else this.sprite.clearTint();
  }

  /** Slide on the way it was going, slowing down, as far as there's room. */
  private skid(open: (x: number, y: number) => boolean): void {
    const { scene, sprite, shadow, lastX, lastY, velX, velY, depthFor } = this;
    let room = 0;
    while (room < 1 && open(lastX + velX * SKID * (room + 0.1), lastY + velY * SKID * (room + 0.1))) room += 0.1;
    scene.tweens.addCounter({
      from: 0,
      to: Math.min(1, room),
      duration: FALL * 1100,
      ease: 'Cubic.easeOut',
      onUpdate: (tw) => {
        if (!sprite.active) return;
        const k = (tw.getValue() ?? 0) * SKID;
        const [x, y] = [lastX + velX * k, lastY + velY * k];
        const p = worldToScreen(x, y);
        const depth = depthFor(x, y);
        sprite.setPosition(p.x, p.y).setDepth(depth);
        shadow.setPosition(p.x, p.y).setDepth(depth - 0.003);
      },
    });
  }

  /**
   * How close a screen point is to this enemy's body: 0 at the middle, 1 at the edge.
   * `reach` widens it by some px, so a click doesn't have to be perfect.
   */
  pickDistance(sx: number, sy: number, reach: number): number {
    const rx = this.art.width * 0.3 * this.size + reach;
    const ry = (this.art.middle + 3) * this.size + reach;
    return Math.hypot((sx - this.x) / rx, (sy - (this.y - this.art.middle * this.size)) / ry);
  }

  /** Collapse, then clean up. `open` tells where there's room to skid to. */
  die(open: (x: number, y: number) => boolean = () => true): void {
    if (this.glow) this.sprite.preFX?.remove(this.glow);
    this.glow = undefined;
    this.aura?.destroy();
    if (this.light) this.lights.remove(this.light);
    this.ice.destroy();
    const { scene, sprite, shadow } = this;
    const gone = () => {
      sprite.destroy();
      shadow.destroy();
    };
    const { type } = this.actor;
    if (type === 'bishop') {
      // He burns out from within, and falls in on himself.
      sprite.setTint(0x8a6a60);
      scene.tweens.add({ targets: sprite, scaleY: 0.12, scaleX: sprite.scaleX * 1.25, alpha: 0, duration: 1900, ease: 'Quad.easeIn', onComplete: gone });
      return;
    }
    if (type === 'imp') {
      // Curls up and glows, about to go off.
      sprite.setTint(0xffa050);
      scene.tweens.add({ targets: sprite, scaleX: sprite.scaleX * 1.3, scaleY: sprite.scaleY * 0.7, alpha: 0.2, duration: 500, ease: 'Quad.easeIn', onComplete: gone });
      return;
    }
    if (type === 'caroler') {
      // The coat drops; what was wearing it goes up like breath.
      sprite.setTint(0xa8e8f4);
      scene.tweens.add({ targets: sprite, y: sprite.y - 46, scaleX: sprite.scaleX * 0.5, alpha: 0, duration: 620, ease: 'Quad.easeOut', onComplete: gone });
      return;
    }
    sprite.setTint(0xb9d6f2);
    const { sheet, yaw } = this;
    if (sheet?.meta.anims.death) {
      const running = sheet.meta.anims.tumble && this.strikeTime < 0 && this.windTime < 0 && Math.hypot(this.velX, this.velY) > 1.2;
      const fall = running ? 'tumble' : 'death';
      scene.tweens.addCounter({ from: 0, to: 1, duration: FALL * 1000, onUpdate: (tw) => sprite.active && sprite.setFrame(sheet.at(fall, yaw, tw.getValue() ?? 1), false, false) });
      if (running) this.skid(open);
      scene.tweens.add({ targets: [sprite, shadow], alpha: 0, delay: LIE * 1000, duration: 1400, onComplete: gone });
      return;
    }
    if (this.actor.type === 'snowman') {
      const pile = scene.add.image(this.x, this.y + 2, 'snow_pile').setOrigin(0.5, 0.75).setDepth(sprite.depth - 0.002).setScale(0.5, 0.2).setAlpha(0);
      scene.tweens.add({ targets: pile, scaleX: 1, scaleY: 1, alpha: 1, duration: 260, ease: 'Back.easeOut' });
      scene.tweens.add({ targets: pile, alpha: 0, delay: 14000, duration: 5000, onComplete: () => pile.destroy() });
      scene.tweens.add({ targets: sprite, scaleY: 0.06, scaleX: 0.66, alpha: 0, duration: 280, ease: 'Quad.easeIn', onComplete: gone });
    } else {
      const side = Math.cos(this.yaw) >= 0 ? 1 : -1;
      scene.tweens.add({ targets: sprite, rotation: side * 0.35, scaleY: sprite.scaleY * 0.4, y: sprite.y + 4, duration: 240, ease: 'Quad.easeOut' });
      scene.tweens.add({ targets: [sprite, shadow], alpha: 0, delay: 1600, duration: 1400, onComplete: gone });
    }
  }
}
