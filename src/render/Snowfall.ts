import Phaser from 'phaser';

interface Flake {
  img: Phaser.GameObjects.Image;
  x: number;
  y: number;
  /** Fall speed, px/s. */
  fall: number;
  /** How strongly the wind carries it. */
  drift: number;
  /** Camera parallax: 1 moves with the ground, more than 1 is closer to the viewer. */
  parallax: number;
  swayAmp: number;
  swayRate: number;
  phase: number;
}

/** Flakes live in an area this much bigger than the screen, so they wrap out of sight. */
const PAD = 24;
/** One flake per this many square px of screen. */
const AREA_PER_FLAKE = 3600;

/**
 * Falling snow. Flakes hang in the world rather than on the screen: when the camera moves they
 * slide past like everything else, nearer ones faster. They sway, ride slow gusts of wind, and
 * wrap around the view so it's evenly filled at all times.
 */
export class Snowfall {
  private readonly flakes: Flake[] = [];
  private time = Math.random() * 100;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth: number,
  ) {}

  update(dt: number): void {
    const cam = this.scene.cameras.main;
    this.matchCount(cam.width, cam.height);
    this.time += dt;
    const t = this.time;
    const wind = -20 + Math.sin(t * 0.23) * 14 + Math.sin(t * 0.61 + 2) * 8;
    const w = cam.width + PAD * 2;
    const h = cam.height + PAD * 2;
    for (const f of this.flakes) {
      f.x += wind * f.drift * dt;
      f.y += f.fall * dt;
      const sway = Math.sin(t * f.swayRate + f.phase) * f.swayAmp;
      f.img.setPosition(
        Phaser.Math.Wrap(f.x + sway - cam.scrollX * f.parallax, 0, w) - PAD,
        Phaser.Math.Wrap(f.y - cam.scrollY * f.parallax, 0, h) - PAD,
      );
    }
  }

  private matchCount(width: number, height: number): void {
    const want = Phaser.Math.Clamp(Math.round((width * height) / AREA_PER_FLAKE), 60, 600);
    while (this.flakes.length > want) this.flakes.pop()!.img.destroy();
    while (this.flakes.length < want) this.flakes.push(this.spawn());
  }

  private spawn(): Flake {
    // Mostly small distant flakes, with a few big soft ones close to the viewer.
    const near = Math.pow(Math.random(), 2.2);
    const img = this.scene.add
      .image(0, 0, 'snowflake')
      .setScrollFactor(0)
      .setDepth(this.depth)
      .setScale(0.16 + near * 0.42)
      .setAlpha(0.75 - near * 0.3);
    return {
      img,
      x: Math.random() * 10000,
      y: Math.random() * 10000,
      fall: 42 + near * 75 + Math.random() * 14,
      drift: 0.7 + near * 0.9,
      parallax: 1 + near * 0.25,
      swayAmp: 3 + Math.random() * 9,
      swayRate: 0.6 + Math.random() * 1.1,
      phase: Math.random() * Math.PI * 2,
    };
  }
}
