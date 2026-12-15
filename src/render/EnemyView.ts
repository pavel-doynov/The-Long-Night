import Phaser from 'phaser';
import type { Actor } from '../sim/actor';
import { ENEMY_ART, type EnemyAnim, type EnemyArt } from './enemyArt';
import { worldToScreen } from './iso';

/** Directions drawn around the circle. Every frame is kept in graphics memory, so more isn't free. */
const YAW_STEPS = 16;
/** Canvases are drawn larger than shown, to keep edges crisp between pixels. */
const RES = 1.5;
const STRIKE_SECONDS = 0.3;
const FLASH_SECONDS = 0.08;
const CHILL_TINT = 0x9fd0ff;
const FROZEN_TINT = 0x6fb8ff;

/** Draw an enemy frame the first time it's needed and keep it for every enemy of that kind. */
function frameKey(scene: Phaser.Scene, type: string, art: EnemyArt, yaw: number, anim: EnemyAnim, frame: number): string {
  const step = Phaser.Math.Wrap(Math.round((yaw / (Math.PI * 2)) * YAW_STEPS), 0, YAW_STEPS);
  const key = `enemy_${type}_${anim}_${step}_${frame}`;
  if (!scene.textures.exists(key)) {
    const tex = scene.textures.createCanvas(key, art.width * RES, art.height * RES);
    if (!tex) throw new Error(`Could not create texture ${key}`);
    const ctx = tex.getContext();
    ctx.setTransform(RES, 0, 0, RES, art.footX * RES, art.footY * RES);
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
  /** Ground position in screen px, after interpolation. */
  x = 0;
  y = 0;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly ice: Phaser.GameObjects.Image;
  private glow?: Phaser.FX.Glow;
  private yaw: number;
  private phase = Math.random();
  private idleTime = Math.random() * 10;
  private flash = 0;
  private windTotal = 0;
  private windTime = -1;
  private strikeTime = -1;
  private lastX: number;
  private lastY: number;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly actor: Actor,
  ) {
    this.art = ENEMY_ART[actor.type];
    this.yaw = this.targetYaw();
    this.lastX = actor.x;
    this.lastY = actor.y;
    this.shadow = scene.add.image(0, 0, 'shadow').setScale(this.art.shadow);
    this.sprite = scene.add
      .image(0, 0, frameKey(scene, actor.type, this.art, this.yaw, 'idle', 0))
      .setOrigin(this.art.footX / this.art.width, this.art.footY / this.art.height);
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
    if (on && !this.glow) this.glow = this.sprite.preFX?.addGlow(0xff6a4a, 3, 0, false, 0.15, 8);
    else if (!on && this.glow) {
      this.sprite.preFX?.remove(this.glow);
      this.glow = undefined;
    }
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
    const frame = Math.min(art.frames[anim] - 1, Math.floor(t * art.frames[anim]));
    const hop = anim === 'move' && a.type === 'snowman' ? Math.abs(Math.sin(this.phase * Math.PI * 2)) * 3 : 0;
    const depth = depthFor(wx, wy);

    this.sprite
      .setTexture(frameKey(this.scene, a.type, art, this.yaw, anim, frame))
      .setScale(1 / RES)
      .setPosition(p.x + Math.cos(this.yaw) * reach, p.y + Math.sin(this.yaw) * reach * 0.5 - hop)
      .setDepth(depth);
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

  /** How close a screen point is to this enemy's body: 0 at the middle, 1 at the edge. */
  pickDistance(sx: number, sy: number): number {
    const rx = this.art.width * 0.3 + 5;
    const ry = this.art.middle + 8;
    return Math.hypot((sx - this.x) / rx, (sy - (this.y - this.art.middle)) / ry);
  }

  /** Collapse where it stands, then clean up. */
  die(): void {
    this.setHovered(false);
    this.ice.destroy();
    const { scene, sprite, shadow } = this;
    const gone = () => {
      sprite.destroy();
      shadow.destroy();
    };
    sprite.setTint(0xb9d6f2);
    if (this.actor.type === 'snowman') {
      const pile = scene.add.image(this.x, this.y + 2, 'snow_pile').setOrigin(0.5, 0.75).setDepth(sprite.depth - 0.002).setScale(0.5, 0.2).setAlpha(0);
      scene.tweens.add({ targets: pile, scaleX: 1, scaleY: 1, alpha: 1, duration: 260, ease: 'Back.easeOut' });
      scene.tweens.add({ targets: pile, alpha: 0, delay: 14000, duration: 5000, onComplete: () => pile.destroy() });
      scene.tweens.add({ targets: sprite, scaleY: 0.06, scaleX: 0.66, alpha: 0, duration: 280, ease: 'Quad.easeIn', onComplete: gone });
    } else {
      const side = Math.cos(this.yaw) >= 0 ? 1 : -1;
      scene.tweens.add({ targets: sprite, rotation: side * 0.35, scaleY: 0.26, y: sprite.y + 4, duration: 240, ease: 'Quad.easeOut' });
      scene.tweens.add({ targets: [sprite, shadow], alpha: 0, delay: 1600, duration: 1400, onComplete: gone });
    }
  }
}
