import Phaser from 'phaser';
import { drawWitch, WITCH_FOOT_X, WITCH_FOOT_Y, WITCH_H, WITCH_W, type WitchPose } from './witchArt';

/** World tiles covered by one full walk cycle (two steps). */
const STRIDE = 1.3;
/** The canvas is drawn larger than it's shown, to keep edges crisp between pixels. */
const RES = 2;

let nextId = 0;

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
  };

  /** Called on each footfall with the foot side (-1 left, 1 right). */
  onStep?: (side: -1 | 1) => void;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    const key = `witch_${nextId++}`;
    const tex = scene.textures.createCanvas(key, WITCH_W * RES, WITCH_H * RES);
    if (!tex) throw new Error('Could not create the witch texture');
    this.texture = tex;
    scene.events.once('shutdown', () => scene.textures.remove(key));

    this.shadow = scene.add.image(x, y, 'shadow');
    this.sprite = scene.add
      .image(x, y, key)
      .setOrigin(WITCH_FOOT_X / WITCH_W, WITCH_FOOT_Y / WITCH_H)
      .setScale(1 / RES);
    this.glow = scene.add.image(x, y, 'light').setTint(0x3f9dff).setBlendMode(Phaser.BlendModes.ADD).setScale(0.2);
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
    const target = Math.atan2(dirX + dirY, dirX - dirY);
    p.headYaw = turnToward(p.headYaw, target, k(17));
    p.bodyYaw = turnToward(p.bodyYaw, target, k(11));
    p.hatYaw = turnToward(p.hatYaw, p.headYaw, k(12));
    p.capeYaw = turnToward(p.capeYaw, p.bodyYaw, k(8));

    // A foot lands each time the legs are furthest apart.
    const landing = () => Math.floor((p.phase - Math.PI / 2) / Math.PI);
    const before = landing();
    p.phase += (distance / STRIDE) * Math.PI * 2;
    const after = landing();
    if (after !== before && p.walk > 0.1) this.onStep?.(after % 2 === 0 ? 1 : -1);
    // Bring the feet back together once she has stopped.
    if (speedFrac < 0.05) p.phase += (Math.round(p.phase / Math.PI) * Math.PI - p.phase) * k(12);

    // Lean where she's heading; the hat tips the other way, a little late.
    p.lean += (Math.cos(p.bodyYaw) * 0.07 * p.walk - p.lean) * k(9);
    p.hatTilt += (-p.lean * 0.9 + Math.sin(p.phase * 2) * 0.03 * p.walk - p.hatTilt) * k(7);

    const ctx = this.texture.getContext();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.texture.width, this.texture.height);
    ctx.setTransform(RES, 0, 0, RES, WITCH_FOOT_X * RES, WITCH_FOOT_Y * RES);
    const crystal = drawWitch(ctx, p);
    this.texture.refresh();

    this.sprite.setPosition(x, y).setDepth(depth);
    this.shadow.setPosition(x, y).setDepth(depth - 0.003);
    this.glow
      .setPosition(x + crystal.x, y + crystal.y)
      .setDepth(depth + 0.003)
      .setAlpha(0.75 + Math.sin(p.time * 3.1) * 0.15);
  }
}
