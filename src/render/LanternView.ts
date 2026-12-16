import Phaser from 'phaser';
import type { Lantern } from '../sim/world';
import { worldToScreen } from './iso';
import type { LightLayer } from './LightLayer';
import { showProp } from './spriteArt';
import { LIGHT_HEIGHT } from './textures';

/** A lantern shrine: cold and dark until lit, then a beacon. */
export class LanternView {
  readonly x: number;
  readonly y: number;
  private readonly label: Phaser.GameObjects.Text;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly pool: Phaser.GameObjects.Image;
  private lit = false;
  private hovered = false;
  private time = Math.random() * 10;

  constructor(
    scene: Phaser.Scene,
    readonly lantern: Lantern,
    private readonly sprite: Phaser.GameObjects.Image,
    private readonly lights: LightLayer,
    depths: { ground: number; label: number },
  ) {
    const p = worldToScreen(lantern.x, lantern.y);
    this.x = p.x;
    this.y = p.y;
    // Unlit, the glass holds a faint cold glimmer, so it can be spotted from a distance.
    this.glow = scene.add
      .image(p.x, p.y - LIGHT_HEIGHT.shrine, 'light')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(sprite.depth + 0.01);
    this.pool = scene.add
      .image(p.x, p.y, 'light')
      .setTint(0xffb050)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(2.3, 1.15)
      .setAlpha(0)
      .setDepth(depths.ground);
    this.label = scene.add
      .text(p.x, p.y - 104, '', {
        fontFamily: 'Georgia, serif',
        fontSize: '14px',
        color: '#ffe2a0',
        align: 'center',
        backgroundColor: 'rgba(8,11,22,0.85)',
        padding: { x: 9, y: 5 },
      })
      .setOrigin(0.5, 1)
      .setDepth(depths.label)
      .setVisible(false);
  }

  update(dt: number, hovered: boolean): void {
    this.time += dt;
    const { lantern } = this;
    if (lantern.lit && !this.lit) {
      this.lit = true;
      showProp(this.sprite, 'shrine_lit', 'shrine_lit');
      this.lights.add({ x: lantern.x, y: lantern.y, z: LIGHT_HEIGHT.shrine * 0.5, color: 0xffdca0, radius: 360, intensity: 1, flicker: true });
      this.hovered = !hovered; // its label has changed
    }
    const pulse = Math.sin(this.time * 2.1);
    if (this.lit) {
      this.glow.setTint(0xffd590).setScale(0.5 + pulse * 0.02).setAlpha(0.75);
      this.pool.setAlpha(0.16 + pulse * 0.02);
    } else {
      this.glow.setTint(0x6fb4ff).setScale(0.22).setAlpha(0.35 + pulse * 0.2);
    }
    if (hovered !== this.hovered) {
      this.hovered = hovered;
      this.label.setVisible(hovered).setText(`${lantern.name} Lantern\n${this.lit ? 'Click to travel' : 'Click to light it'}`);
      if (hovered) this.sprite.setTint(0xfff0d0);
      else this.sprite.clearTint();
    }
  }

  contains(sx: number, sy: number): boolean {
    return Math.abs(sx - this.x) < 22 && sy < this.y + 10 && sy > this.y - 100;
  }
}
