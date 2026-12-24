import Phaser from 'phaser';
import { worldToScreen } from './iso';
import { Snowfall } from './Snowfall';

/** Drifting ground fog, falling snow and a screen vignette. Purely visual. */
export class Atmosphere {
  private readonly fog: Phaser.GameObjects.Image[] = [];
  private readonly snow: Snowfall;
  private readonly vignette: Phaser.GameObjects.Image;
  private readonly bounds: Phaser.Geom.Rectangle;

  constructor(
    private readonly scene: Phaser.Scene,
    mapW: number,
    mapH: number,
    depths: { fog: number; snow: number; vignette: number },
  ) {
    const left = worldToScreen(0, mapH).x - 300;
    const right = worldToScreen(mapW, 0).x + 300;
    const top = worldToScreen(0, 0).y - 300;
    const bottom = worldToScreen(mapW, mapH).y + 300;
    this.bounds = new Phaser.Geom.Rectangle(left, top, right - left, bottom - top);

    const count = Math.round((this.bounds.width * this.bounds.height) / 160000);
    for (let i = 0; i < count; i++) {
      const img = scene.add
        .image(Phaser.Math.Between(left, right), Phaser.Math.Between(top, bottom), 'fog')
        .setScale(Phaser.Math.FloatBetween(1.2, 2.4), Phaser.Math.FloatBetween(0.9, 1.4))
        .setDepth(depths.fog);
      img.setData('speed', Phaser.Math.FloatBetween(6, 14));
      img.setData('alpha', Phaser.Math.FloatBetween(0.22, 0.42));
      this.fog.push(img);
    }

    this.snow = new Snowfall(scene, depths.snow);

    this.vignette = scene.add.image(-2, -2, 'vignette').setOrigin(0, 0).setScrollFactor(0).setDepth(depths.vignette);
    this.fit();
    scene.scale.on('resize', this.fit, this);
    scene.events.once('shutdown', () => scene.scale.off('resize', this.fit, this));
  }

  /** focusX/Y: screen-space point (the player) that the mist thins around, so she stays readable. */
  update(dt: number, focusX: number, focusY: number): void {
    this.snow.update(dt);
    const b = this.bounds;
    const view = this.scene.cameras.main.worldView;
    for (const f of this.fog) {
      f.x -= (f.getData('speed') as number) * dt;
      f.y += (f.getData('speed') as number) * 0.25 * dt;
      if (f.x < b.x - 400) f.x = b.right + 300;
      if (f.y > b.bottom + 200) f.y = b.y - 200;
      const inView = f.x + f.displayWidth / 2 > view.x && f.x - f.displayWidth / 2 < view.right && f.y + f.displayHeight / 2 > view.y && f.y - f.displayHeight / 2 < view.bottom;
      f.setVisible(inView);
      if (!inView) continue;
      // Distance measured in a squashed space, matching the fog's wide elliptical shape.
      const d = Math.hypot((f.x - focusX) / f.scaleX, ((f.y - focusY) / f.scaleY) * 2);
      const clear = Phaser.Math.SmoothStep(d, 60, 260);
      f.setAlpha((f.getData('alpha') as number) * (0.25 + 0.75 * clear));
    }
  }

  private fit(): void {
    const { width, height } = this.scene.scale;
    // A little past every edge, so a scaled display can't leave a bright line along one.
    this.vignette.setDisplaySize(width + 4, height + 4);
  }
}
