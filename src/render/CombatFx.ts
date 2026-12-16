import Phaser from 'phaser';
import type { Rarity } from '../sim/items';
import type { Actor } from '../sim/actor';
import type { BishopDefs } from '../sim/bishop';
import type { Projectile, ProjectileKind } from '../sim/world';
import { TILE_H, TILE_W, worldToScreen } from './iso';
import { SCRAP_TINTS } from './itemArt';
import type { Light, LightLayer } from './LightLayer';

/** How each kind of shot looks. Height is above the ground, px. */
const SHOTS: Record<ProjectileKind, { texture: string; height: number; scale: number; originY: number; turns: boolean; glow: number; light: number; reach: number }> = {
  shard: { texture: 'shard', height: 30, scale: 1, originY: 0.5, turns: true, glow: 0x4fb2ff, light: 0xbfe6ff, reach: 100 },
  note: { texture: 'note', height: 40, scale: 0.9, originY: 0.5, turns: true, glow: 0x66e6ff, light: 0xa8f2ff, reach: 95 },
  coal: { texture: 'coal_shot', height: 34, scale: 0.9, originY: 0.5, turns: false, glow: 0xff7a2a, light: 0xffb070, reach: 130 },
  wave: { texture: 'flame', height: 2, scale: 1.25, originY: 0.95, turns: false, glow: 0xff6a20, light: 0xffa050, reach: 150 },
};
/** A circle one tile in radius on the ground is this wide and tall on screen (half sizes, px). */
const CIRCLE_X = (TILE_W / 2) * Math.SQRT2;
const CIRCLE_Y = (TILE_H / 2) * Math.SQRT2;

interface Depths {
  groundFx: number;
  text: number;
}

/** Puffs of trail each shot leaves per second. */
const TRAIL_PER_SECOND = 45;

interface ShotView {
  img: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  light: Light;
  /** Seconds it has been flying, and puffs of trail left so far. */
  time: number;
  puffs: number;
}

/** Spell effects, hit sparks, floating numbers and screen shake. Reads the sim, never changes it. */
export class CombatFx {
  private readonly shots = new Map<number, ShotView>();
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

  // -- Shots ------------------------------------------------------------------------------------

  updateShots(projectiles: ReadonlyMap<number, Projectile>, alpha: number, dt: number): void {
    for (const p of projectiles.values()) {
      let v = this.shots.get(p.id);
      const x = p.prevX + (p.x - p.prevX) * alpha;
      const y = p.prevY + (p.y - p.prevY) * alpha;
      const s = worldToScreen(x, y);
      const look = SHOTS[p.kind];
      const sy = s.y - look.height;
      if (!v) {
        const angle = look.turns ? Math.atan2((p.dirX + p.dirY) * TILE_H, (p.dirX - p.dirY) * TILE_W) : 0;
        const size = p.power < 1 ? 0.75 : 1;
        v = {
          img: this.scene.add.image(s.x, sy, look.texture).setRotation(angle).setScale(look.scale * size).setOrigin(0.5, look.originY),
          glow: this.scene.add.image(s.x, sy, 'light').setTint(look.glow).setBlendMode(Phaser.BlendModes.ADD).setScale(0.42).setAlpha(0.8),
          light: this.lights.add({ x, y, z: look.height, color: look.light, radius: look.reach, intensity: 0.75 }),
          time: 0,
          puffs: 0,
        };
        this.shots.set(p.id, v);
      }
      const depth = this.depthFor(x, y) + 0.004;
      v.img.setPosition(s.x, sy).setDepth(depth);
      v.glow.setPosition(s.x, sy).setDepth(depth - 0.001);
      v.light.x = x;
      v.light.y = y;
      v.time += dt;
      if (p.kind === 'note') v.img.setScale(look.scale * (1 + Math.sin(v.time * 22) * 0.12));
      if (p.kind === 'wave') v.img.setScale(look.scale * (1 + Math.sin(v.time * 48) * 0.1), look.scale * (1 + Math.sin(v.time * 36) * 0.18));
      // By time, not by frame, or fast screens would be buried in sparks.
      while (v.puffs < v.time * TRAIL_PER_SECOND) {
        v.puffs++;
        if (p.kind === 'shard') this.sparkle.emitParticleAt(s.x - p.dirX * 4, sy, 1);
        else if (p.kind !== 'note') this.embers.emitParticleAt(s.x, sy, 1);
        if (p.kind === 'wave' && v.puffs % 5 === 0) this.groundFlame(s.x, s.y, depth - 0.01);
      }
    }
    for (const [id, v] of this.shots) {
      if (projectiles.has(id)) continue;
      v.img.destroy();
      v.glow.destroy();
      this.lights.remove(v.light);
      this.shots.delete(id);
    }
  }

  /** A little fire left burning where a wave has passed. */
  private groundFlame(x: number, y: number, depth: number): void {
    const f = this.scene.add.image(x, y + 3, 'flame').setOrigin(0.5, 0.95).setScale(0.55).setDepth(depth);
    this.scene.tweens.add({ targets: f, scaleX: 0.2, scaleY: 0.1, alpha: 0, duration: 520, onComplete: () => f.destroy() });
  }

  impact(kind: ProjectileKind, x: number, y: number): void {
    const s = worldToScreen(x, y);
    const look = SHOTS[kind];
    if (kind === 'shard') {
      this.chips.explode(9, s.x, s.y - look.height + 4);
      this.sparkle.explode(8, s.x, s.y - look.height + 4);
    } else if (kind === 'note') this.sparkle.explode(12, s.x, s.y - look.height);
    else this.embers.explode(kind === 'coal' ? 12 : 8, s.x, s.y - look.height);
    this.flash(x, y, look.height, look.light, 90, 0.8, 160);
  }

  // -- Fire -------------------------------------------------------------------------------------

  /** Warn that something is about to go off: a ring on the floor that fills as time runs out. */
  fuse(x: number, y: number, radius: number, seconds: number): void {
    const { scene } = this;
    const s = worldToScreen(x, y);
    const sx = (radius * CIRCLE_X * 2) / 320;
    const sy = (radius * CIRCLE_Y * 2) / 160;
    const ring = scene.add.image(s.x, s.y, 'nova_wave').setTint(0xff6a2a).setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depths.groundFx).setScale(sx, sy).setAlpha(0.35);
    const fill = scene.add.image(s.x, s.y, 'nova_wave').setTint(0xffa040).setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depths.groundFx).setScale(sx * 0.1, sy * 0.1).setAlpha(0.8);
    const ms = seconds * 1000;
    scene.tweens.add({ targets: fill, scaleX: sx, scaleY: sy, duration: ms, ease: 'Quad.easeIn' });
    scene.time.delayedCall(ms, () => {
      ring.destroy();
      fill.destroy();
    });
    const light = this.lights.add({ x, y, z: 10, color: 0xff9a50, radius: 60, intensity: 0.5 });
    scene.tweens.add({ targets: light, radius: radius * 60, intensity: 1, duration: ms, onComplete: () => this.lights.remove(light) });
  }

  blast(x: number, y: number, radius: number): void {
    const { scene } = this;
    const s = worldToScreen(x, y);
    const scorch = scene.add.image(s.x, s.y, 'brush_blob').setTint(0x08060a).setDepth(this.depths.groundFx - 0.6).setScale((radius * CIRCLE_X * 2) / 64, (radius * CIRCLE_Y * 2) / 64).setAlpha(0.6);
    scene.tweens.add({ targets: scorch, alpha: 0, delay: 5000, duration: 4000, onComplete: () => scorch.destroy() });
    for (const [tint, size, ms] of [[0xff7a2a, 1, 330], [0xffe09a, 0.6, 210]] as const) {
      const k = (radius * CIRCLE_X * 2 * size) / 256;
      const ball = scene.add.image(s.x, s.y - 14, 'light').setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depths.text - 60_000).setScale(k * 0.4);
      scene.tweens.add({ targets: ball, scale: k * 1.25, alpha: 0, duration: ms, ease: 'Quad.easeOut', onComplete: () => ball.destroy() });
    }
    this.embers.explode(Math.round(14 + radius * 8), s.x, s.y - 12);
    this.flash(x, y, 16, 0xffc080, radius * 130, 1, 380);
    this.shake(0.22 + radius * 0.09);
  }

  /** Something claws its way up through the floor. */
  eruption(x: number, y: number): void {
    const s = worldToScreen(x, y);
    this.embers.explode(18, s.x, s.y - 4);
    this.groundFlame(s.x, s.y, this.depthFor(x, y));
    this.flash(x, y, 8, 0xff9a50, 130, 0.9, 420);
  }

  /** The Bishop's staff comes down. */
  slam(x: number, y: number): void {
    const s = worldToScreen(x, y);
    this.embers.explode(20, s.x, s.y - 4);
    this.flash(x, y, 10, 0xffb070, 170, 1, 260);
    this.shake(0.45);
  }

  /** Show what a boss is about to do, while there's still time to get clear. */
  telegraph(move: string, a: Actor, seconds: number, defs: BishopDefs, isOpen: (x: number, y: number) => boolean): void {
    const { scene } = this;
    const s = worldToScreen(a.x, a.y);
    const ms = seconds * 1000;
    const glow = this.lights.add({ x: a.x, y: a.y, z: 90, color: 0xffa050, radius: 120, intensity: 0.4 });
    scene.tweens.add({ targets: glow, radius: 330, intensity: 1, duration: ms, onComplete: () => this.lights.remove(glow) });
    if (move === 'wave') {
      // Lines on the floor where the fire will run.
      const g = scene.add.graphics().setDepth(this.depths.groundFx).setBlendMode(Phaser.BlendModes.ADD);
      const { count, spread, range, radius } = defs.wave;
      const middle = Math.atan2(a.dirY, a.dirX);
      for (let i = 0; i < count; i++) {
        const angle = middle + (i / (count - 1) - 0.5) * spread;
        const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
        const [px, py] = [-dy * radius * 0.7, dx * radius * 0.7];
        let end = 0.6;
        while (end < range && isOpen(a.x + dx * end, a.y + dy * end)) end += 0.2;
        const at = (d: number, side: number) => worldToScreen(a.x + dx * d + px * side, a.y + dy * d + py * side);
        g.fillStyle(0xff6a2a, 0.34).fillPoints([at(0.6, 1), at(end, 1), at(end, -1), at(0.6, -1)], true);
      }
      g.setAlpha(0.2);
      scene.tweens.add({ targets: g, alpha: 1, duration: ms, ease: 'Quad.easeIn', onComplete: () => g.destroy() });
    } else if (move === 'bash') {
      this.ringWarning(a.x + a.dirX * 0.9, a.y + a.dirY * 0.9, 1.6, ms);
    } else if (move === 'summon') {
      this.ringWarning(a.x, a.y, 2.4, ms);
      this.embers.explode(12, s.x, s.y);
    }
  }

  private ringWarning(x: number, y: number, radius: number, ms: number): void {
    const s = worldToScreen(x, y);
    const ring = this.scene.add.image(s.x, s.y, 'nova_wave').setTint(0xff7a2a).setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depths.groundFx).setScale((radius * CIRCLE_X * 2) / 320, (radius * CIRCLE_Y * 2) / 160).setAlpha(0.15);
    this.scene.tweens.add({ targets: ring, alpha: 0.75, duration: ms, ease: 'Quad.easeIn', onComplete: () => ring.destroy() });
  }

  /** The Bishop's end: a string of explosions, then one great burst of light. */
  collapse(x: number, y: number): void {
    for (let i = 0; i < 8; i++) {
      this.scene.time.delayedCall(i * 190, () => this.blast(x + Phaser.Math.FloatBetween(-1.1, 1.1), y + Phaser.Math.FloatBetween(-1.1, 1.1), Phaser.Math.FloatBetween(0.7, 1.4)));
    }
    this.scene.time.delayedCall(1700, () => {
      this.blast(x, y, 3.6);
      this.ignite(x, y, 30, 8);
    });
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

  // -- Blizzard and Shatter ---------------------------------------------------------------------

  /** Icicles rain down over an area while snow whips around it. */
  storm(x: number, y: number, radius: number, seconds: number): void {
    const { scene } = this;
    const s = worldToScreen(x, y);
    const ms = seconds * 1000;
    const rx = radius * CIRCLE_X;
    const ry = radius * CIRCLE_Y;
    const sx = (rx * 2) / 320;
    const sy = (ry * 2) / 160;
    const decal = scene.add.image(s.x, s.y, 'frost_decal').setDepth(this.depths.groundFx - 0.4).setScale(sx * 0.5, sy * 0.5).setAlpha(0);
    scene.tweens.add({ targets: decal, scaleX: sx * 1.05, scaleY: sy * 1.05, alpha: 0.95, duration: 500, ease: 'Sine.easeOut' });
    scene.tweens.add({ targets: decal, alpha: 0, delay: ms + 500, duration: 1600, onComplete: () => decal.destroy() });
    const edge = scene.add.image(s.x, s.y, 'nova_wave').setTint(0x9fdcff).setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depths.groundFx).setScale(sx, sy).setAlpha(0);
    scene.tweens.add({ targets: edge, alpha: { from: 0.2, to: 0.45 }, duration: 420, yoyo: true, repeat: Math.ceil(ms / 840) - 1, onComplete: () => edge.destroy() });

    const area = new Phaser.Geom.Ellipse(0, 0, rx * 1.9, ry * 1.9);
    const zone = { type: 'random', source: area as unknown as Phaser.Types.GameObjects.Particles.RandomZoneSource, quantity: 1 } as const;
    const over = this.depthFor(x, y) + 2;
    // Mist that thickens the air, and snow driven through it in long streaks.
    const mist = scene.add
      .particles(s.x + 26, s.y - 34, 'puff', {
        emitZone: zone,
        frequency: 45,
        lifespan: { min: 700, max: 1200 },
        speedX: { min: -80, max: -30 },
        speedY: { min: -6, max: 14 },
        scale: { start: 1.6, end: 3.4 },
        alpha: { onEmit: () => 0, onUpdate: (_p, _k, t) => Math.sin(t * Math.PI) * 0.2 },
        tint: 0xbfe2ff,
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(over);
    const wind = { x: -330, y: 190 };
    const snow = scene.add
      .particles(s.x + 60, s.y - 84, 'snowflake', {
        emitZone: zone,
        frequency: 4,
        quantity: 1,
        lifespan: { min: 260, max: 460 },
        speedX: { min: wind.x * 1.25, max: wind.x * 0.8 },
        speedY: { min: wind.y * 0.8, max: wind.y * 1.25 },
        rotate: Phaser.Math.RadToDeg(Math.atan2(wind.y, wind.x)),
        scaleX: { min: 0.9, max: 2 },
        scaleY: { min: 0.12, max: 0.24 },
        alpha: { onEmit: () => 0, onUpdate: (_p, _k, t) => Math.sin(t * Math.PI) * 0.95 },
        tint: [0xffffff, 0xd2ecff, 0xa9dcff],
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(over + 0.1);
    const light = this.lights.add({ x, y, z: 20, color: 0xb4e0ff, radius: rx * 1.7, intensity: 0 });
    scene.tweens.add({ targets: light, intensity: 0.95, duration: 300 });

    const gap = 30;
    scene.time.addEvent({
      delay: gap,
      repeat: Math.floor((ms - 150) / gap),
      callback: () => {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * radius * 0.95;
        this.icicle(x + Math.cos(a) * r, y + Math.sin(a) * r);
      },
    });
    scene.time.delayedCall(ms, () => {
      snow.stop();
      mist.stop();
      scene.tweens.add({ targets: light, intensity: 0, duration: 500, onComplete: () => this.lights.remove(light) });
      scene.time.delayedCall(1300, () => {
        snow.destroy();
        mist.destroy();
      });
    });
  }

  private icicle(x: number, y: number): void {
    const s = worldToScreen(x, y);
    const size = Phaser.Math.FloatBetween(0.75, 1.35);
    const img = this.scene.add.image(s.x + 62, s.y - 210, 'shard').setRotation(Math.atan2(206, -62)).setScale(size).setAlpha(0.45).setDepth(this.depthFor(x, y) + 0.004);
    this.scene.tweens.add({
      targets: img,
      x: s.x,
      y: s.y - 4,
      alpha: 1,
      duration: 190,
      ease: 'Quad.easeIn',
      onComplete: () => {
        img.destroy();
        this.chips.explode(2, s.x, s.y - 4);
        this.sparkle.explode(2, s.x, s.y - 4);
      },
    });
  }

  /** A frozen enemy goes off like glass. */
  shatter(x: number, y: number, height: number, radius: number): void {
    const { scene } = this;
    const s = worldToScreen(x, y);
    this.chips.explode(34, s.x, s.y - height);
    this.chunks.explode(10, s.x, s.y - height);
    this.sparkle.explode(20, s.x, s.y - height);
    const sx = (radius * CIRCLE_X * 2) / 320;
    const sy = (radius * CIRCLE_Y * 2) / 160;
    const ring = scene.add.image(s.x, s.y, 'nova_wave').setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depths.groundFx).setScale(sx * 0.2, sy * 0.2);
    scene.tweens.add({ targets: ring, scaleX: sx, scaleY: sy, duration: 190, ease: 'Quad.easeOut' });
    scene.tweens.add({ targets: ring, alpha: 0, delay: 130, duration: 220, onComplete: () => ring.destroy() });
    // Splinters fly out along the ground.
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.5;
      const to = worldToScreen(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
      const bit = scene.add.image(s.x, s.y - height, 'shard').setScale(0.6).setRotation(Math.atan2(to.y - s.y, to.x - s.x)).setDepth(this.depthFor(x, y) + 0.01);
      scene.tweens.add({ targets: bit, x: to.x, y: to.y - height * 0.6, alpha: 0, duration: 230, ease: 'Quad.easeOut', onComplete: () => bit.destroy() });
    }
    this.flash(x, y, height, 0xdff4ff, radius * 95, 1, 260);
    this.shake(0.3);
  }

  /** Light pours down on her as she grows stronger. */
  levelUp(x: number, y: number): void {
    const { scene } = this;
    const s = worldToScreen(x, y);
    for (const [tint, width, ms] of [[0xffd27a, 0.5, 1100], [0xfff6dc, 0.22, 800]] as const) {
      const beam = scene.add.image(s.x, s.y + 12, 'light').setOrigin(0.5, 0.86).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depthFor(x, y) + 0.01).setScale(width * 0.3, 2.2).setAlpha(0);
      scene.tweens.add({ targets: beam, scaleX: width, alpha: 0.95, duration: 160, yoyo: true, hold: ms * 0.35, ease: 'Quad.easeOut', onComplete: () => beam.destroy() });
    }
    this.ignite(x, y, 34, 3.2);
  }

  // -- Enemies ----------------------------------------------------------------------------------

  freeze(x: number, y: number, height: number): void {
    const s = worldToScreen(x, y);
    this.sparkle.explode(18, s.x, s.y - height);
    this.label(s.x, s.y - height * 2 - 12, 'Frozen', '#9fe2ff', 15);
  }

  burst(x: number, y: number, height: number, type: string): void {
    const s = worldToScreen(x, y);
    if (type === 'imp' || type === 'bishop') this.embers.explode(type === 'imp' ? 10 : 50, s.x, s.y - height);
    else if (type === 'caroler') this.sparkle.explode(26, s.x, s.y - height);
    else if (type === 'snowman') this.chunks.explode(26, s.x, s.y - height);
    else this.chips.explode(16, s.x, s.y - height);
    this.shake(type === 'snowman' ? 0.28 : 0.16);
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
