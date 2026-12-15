import Phaser from 'phaser';
import type { Rarity } from '../sim/items';
import type { Projectile } from '../sim/world';
import { TILE_H, TILE_W, worldToScreen } from './iso';
import { SCRAP_TINTS } from './itemArt';
import type { Light, LightLayer } from './LightLayer';

/** Height above the ground (px) that shards fly at. */
const SHARD_HEIGHT = 30;
/** A circle one tile in radius on the ground is this wide and tall on screen (half sizes, px). */
const CIRCLE_X = (TILE_W / 2) * Math.SQRT2;
const CIRCLE_Y = (TILE_H / 2) * Math.SQRT2;

interface Depths {
  groundFx: number;
  text: number;
}

interface ShardView {
  img: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  light: Light;
}

/** Spell effects, hit sparks, floating numbers and screen shake. Reads the sim, never changes it. */
export class CombatFx {
  private readonly shards = new Map<number, ShardView>();
  private readonly chips: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly sparkle: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly chunks: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly embers: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly scraps: Record<Rarity, Phaser.GameObjects.Particles.ParticleEmitter>;
  private trauma = 0;
  private shakeTime = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly lights: LightLayer,
    private readonly depthFor: (x: number, y: number) => number,
    private readonly depths: Depths,
    airDepth: number,
  ) {
    this.chips = scene.add
      .particles(0, 0, 'chip', {
        emitting: false,
        lifespan: { min: 260, max: 620 },
        speed: { min: 50, max: 190 },
        gravityY: 320,
        rotate: { start: 0, end: 360 },
        scale: { start: 1, end: 0.2 },
        alpha: { start: 1, end: 0 },
      })
      .setDepth(airDepth);
    this.sparkle = scene.add
      .particles(0, 0, 'dot', {
        emitting: false,
        lifespan: { min: 180, max: 420 },
        speed: { min: 4, max: 26 },
        scale: { start: 1.1, end: 0.1 },
        alpha: { start: 0.9, end: 0 },
        tint: [0xbfeaff, 0x7fcfff, 0xffffff],
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(airDepth);
    this.chunks = scene.add
      .particles(0, 0, 'snow_chunk', {
        emitting: false,
        lifespan: { min: 420, max: 900 },
        speed: { min: 50, max: 170 },
        angle: { min: 200, max: 340 },
        gravityY: 430,
        scale: { start: 1.15, end: 0.35 },
        alpha: { start: 1, end: 0.1 },
      })
      .setDepth(airDepth);
    this.embers = scene.add
      .particles(0, 0, 'dot', {
        emitting: false,
        lifespan: { min: 700, max: 1700 },
        speed: { min: 30, max: 150 },
        gravityY: -40,
        scale: { start: 1.5, end: 0.2 },
        alpha: { start: 1, end: 0 },
        tint: [0xffe08a, 0xffb050, 0xff8a3a],
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(airDepth);
    const paper = (rarity: Rarity) =>
      scene.add
        .particles(0, 0, 'scrap', {
          emitting: false,
          lifespan: { min: 600, max: 1200 },
          speed: { min: 50, max: 170 },
          angle: { min: 205, max: 335 },
          gravityY: 260,
          rotate: { min: 0, max: 360 },
          scale: { start: 1.1, end: 0.6 },
          alpha: { start: 1, end: 0 },
          tint: SCRAP_TINTS[rarity],
        })
        .setDepth(airDepth);
    this.scraps = { common: paper('common'), magic: paper('magic'), rare: paper('rare'), legendary: paper('legendary') };
  }

  /** A lantern catches: warm light rolls outward and pushes the dark back. */
  ignite(x: number, y: number, z: number, reach: number): void {
    const { scene } = this;
    const s = worldToScreen(x, y);
    const sx = (reach * CIRCLE_X * 2) / 320;
    const sy = (reach * CIRCLE_Y * 2) / 160;
    for (let i = 0; i < 2; i++) {
      const wave = scene.add.image(s.x, s.y, 'nova_wave').setTint(0xffb050).setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depths.groundFx).setScale(sx * 0.08, sy * 0.08).setAlpha(0);
      scene.tweens.add({ targets: wave, scaleX: sx, scaleY: sy, delay: i * 180, duration: 1100, ease: 'Cubic.easeOut', onStart: () => wave.setAlpha(0.8) });
      scene.tweens.add({ targets: wave, alpha: 0, delay: i * 180 + 420, duration: 700, onComplete: () => wave.destroy() });
    }
    this.embers.explode(46, s.x, s.y - z);
    this.flash(x, y, z, 0xffe2b0, 620, 1, 1500);
    this.shake(0.3);
  }

  /** Wrapping paper flies off. Better finds make more of a show. */
  unwrap(x: number, y: number, rarity: Rarity): void {
    const s = worldToScreen(x, y);
    const great = rarity === 'rare' || rarity === 'legendary';
    this.scraps[rarity].explode(great ? 34 : 18, s.x, s.y - 14);
    this.sparkle.explode(great ? 26 : 8, s.x, s.y - 16);
    if (!great) return;
    this.flash(x, y, 16, rarity === 'rare' ? 0xffe9a8 : 0xffb868, 260, 1, 700);
    this.shake(0.25);
  }

  // -- Ice Shard --------------------------------------------------------------------------------

  updateShards(projectiles: ReadonlyMap<number, Projectile>, alpha: number): void {
    for (const p of projectiles.values()) {
      let v = this.shards.get(p.id);
      const x = p.prevX + (p.x - p.prevX) * alpha;
      const y = p.prevY + (p.y - p.prevY) * alpha;
      const s = worldToScreen(x, y);
      const sy = s.y - SHARD_HEIGHT;
      if (!v) {
        const angle = Math.atan2((p.dirX + p.dirY) * TILE_H, (p.dirX - p.dirY) * TILE_W);
        v = {
          img: this.scene.add.image(s.x, sy, 'shard').setRotation(angle),
          glow: this.scene.add.image(s.x, sy, 'light').setTint(0x4fb2ff).setBlendMode(Phaser.BlendModes.ADD).setScale(0.42).setAlpha(0.8),
          light: this.lights.add({ x, y, z: SHARD_HEIGHT, color: 0xbfe6ff, radius: 100, intensity: 0.75 }),
        };
        this.shards.set(p.id, v);
      }
      const depth = this.depthFor(x, y) + 0.004;
      v.img.setPosition(s.x, sy).setDepth(depth);
      v.glow.setPosition(s.x, sy).setDepth(depth - 0.001);
      v.light.x = x;
      v.light.y = y;
      this.sparkle.emitParticleAt(s.x - p.dirX * 4, sy, 1);
    }
    for (const [id, v] of this.shards) {
      if (projectiles.has(id)) continue;
      v.img.destroy();
      v.glow.destroy();
      this.lights.remove(v.light);
      this.shards.delete(id);
    }
  }

  shardHit(x: number, y: number): void {
    const s = worldToScreen(x, y);
    this.chips.explode(9, s.x, s.y - SHARD_HEIGHT + 4);
    this.sparkle.explode(8, s.x, s.y - SHARD_HEIGHT + 4);
    this.flash(x, y, SHARD_HEIGHT, 0xcdeeff, 90, 0.8, 160);
  }

  // -- Frost Nova -------------------------------------------------------------------------------

  nova(x: number, y: number, range: number, speed: number): void {
    const { scene } = this;
    const s = worldToScreen(x, y);
    const ms = (range / speed) * 1000;
    const sx = (range * CIRCLE_X * 2) / 320;
    const sy = (range * CIRCLE_Y * 2) / 160;

    const decal = scene.add.image(s.x, s.y, 'frost_decal').setDepth(this.depths.groundFx - 0.5).setScale(sx * 0.2, sy * 0.2).setAlpha(0.95);
    scene.tweens.add({ targets: decal, scaleX: sx, scaleY: sy, duration: ms, ease: 'Sine.easeOut' });
    scene.tweens.add({ targets: decal, alpha: 0, delay: 1300, duration: 1700, onComplete: () => decal.destroy() });

    for (const add of [false, true]) {
      const wave = scene.add.image(s.x, s.y, 'nova_wave').setDepth(this.depths.groundFx).setScale(sx * 0.12, sy * 0.12);
      if (add) wave.setBlendMode(Phaser.BlendModes.ADD);
      scene.tweens.add({ targets: wave, scaleX: sx * 1.04, scaleY: sy * 1.04, duration: ms, ease: 'Sine.easeOut' });
      scene.tweens.add({ targets: wave, alpha: 0, delay: ms * 0.55, duration: ms * 1.1, onComplete: () => wave.destroy() });
    }

    // Spikes of ice burst up as the wave passes.
    const count = 20;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Phaser.Math.FloatBetween(-0.12, 0.12);
      const r = range * (i % 2 ? Phaser.Math.FloatBetween(0.78, 0.95) : Phaser.Math.FloatBetween(0.42, 0.62));
      const wx = x + Math.cos(a) * r;
      const wy = y + Math.sin(a) * r;
      const p = worldToScreen(wx, wy);
      const size = Phaser.Math.FloatBetween(0.55, 1.05);
      const spike = scene.add
        .image(p.x, p.y + 3, 'ice_spike')
        .setOrigin(0.5, 0.95)
        .setScale(size * 0.8, 0)
        .setRotation((p.x - s.x) * 0.0035)
        .setDepth(this.depthFor(wx, wy));
      const at = (r / speed) * 1000;
      scene.tweens.add({ targets: spike, scaleY: size, delay: at, duration: 110, ease: 'Back.easeOut' });
      scene.tweens.add({ targets: spike, scaleY: 0, alpha: 0.4, delay: at + 420 + i * 9, duration: 240, ease: 'Quad.easeIn', onComplete: () => spike.destroy() });
    }
    this.chips.explode(16, s.x, s.y - 12);
    this.flash(x, y, 20, 0xc8ecff, range * 75, 1, 420);
    this.shake(0.4);
  }

  // -- Enemies ----------------------------------------------------------------------------------

  freeze(x: number, y: number, height: number): void {
    const s = worldToScreen(x, y);
    this.sparkle.explode(18, s.x, s.y - height);
    this.label(s.x, s.y - height * 2 - 12, 'Frozen', '#9fe2ff', 15);
  }

  burst(x: number, y: number, height: number, snow: boolean): void {
    const s = worldToScreen(x, y);
    if (snow) this.chunks.explode(26, s.x, s.y - height);
    this.chips.explode(snow ? 6 : 16, s.x, s.y - height);
    this.shake(snow ? 0.28 : 0.16);
  }

  // -- Text, light, shake -----------------------------------------------------------------------

  number(x: number, y: number, amount: number, hurtPlayer: boolean): void {
    const jitter = Phaser.Math.Between(-9, 9);
    this.label(x + jitter, y, String(amount), hurtPlayer ? '#ff6a5c' : '#ffffff', hurtPlayer ? 21 : 18);
  }

  label(x: number, y: number, text: string, color: string, size: number): void {
    const t = this.scene.add
      .text(x, y, text, { fontFamily: 'Georgia, serif', fontSize: `${size}px`, fontStyle: 'bold', color, stroke: '#0a0f1e', strokeThickness: 4 })
      .setOrigin(0.5)
      .setDepth(this.depths.text)
      .setScale(0.6);
    this.scene.tweens.add({ targets: t, scale: 1, duration: 110, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: t, y: y - 34, duration: 820, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({ targets: t, alpha: 0, delay: 480, duration: 340, onComplete: () => t.destroy() });
  }

  private flash(x: number, y: number, z: number, color: number, radius: number, intensity: number, ms: number): void {
    const light = this.lights.add({ x, y, z, color, radius, intensity });
    this.scene.tweens.add({ targets: light, intensity: 0, duration: ms, ease: 'Quad.easeOut', onComplete: () => this.lights.remove(light) });
  }

  /** Add shake, 0..1. It builds up with repeated knocks and fades quickly. */
  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Camera offset for this frame. */
  shakeOffset(dt: number): { x: number; y: number } {
    this.shakeTime += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const k = this.trauma * this.trauma * 11;
    const t = this.shakeTime;
    return { x: k * Math.sin(t * 71) * Math.cos(t * 23), y: k * Math.sin(t * 59 + 1) * Math.cos(t * 31) };
  }
}
