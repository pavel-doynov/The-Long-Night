import Phaser from 'phaser';
import type { Exit } from '../sim/world';
import { worldToScreen } from './iso';
import type { LightLayer } from './LightLayer';

/** Stairs to another level: a name tag when pointed at, and light that shows where they are. */
export class ExitView {
  private readonly x: number;
  private readonly y: number;
  private readonly label: Phaser.GameObjects.Text;
  private readonly glow: Phaser.GameObjects.Image;
  private time = 0;

  constructor(
    scene: Phaser.Scene,
    readonly exit: Exit,
    lights: LightLayer,
    labelDepth: number,
    groundDepth: number,
  ) {
    const p = worldToScreen(exit.x, exit.y);
    this.x = p.x;
    this.y = p.y;
    lights.add({ x: exit.x, y: exit.y, z: exit.down ? 0 : 40, color: exit.down ? 0xff6a38 : 0xd6e6ff, radius: exit.down ? 120 : 190, intensity: 0.8, flicker: exit.down });
    this.glow = scene.add
      .image(p.x, p.y, 'light')
      .setTint(exit.down ? 0xff7a3a : 0xbfdcff)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(0.6, 0.32)
      .setAlpha(0)
      .setDepth(groundDepth);
    this.label = scene.add
      .text(p.x, p.y - (exit.down ? 30 : 82), exit.label, {
        fontFamily: 'Georgia, serif',
        fontSize: '15px',
        color: '#ffe2a0',
        backgroundColor: 'rgba(8,11,22,0.85)',
        padding: { x: 9, y: 5 },
      })
      .setOrigin(0.5, 1)
      .setDepth(labelDepth)
      .setVisible(false);
  }

  update(dt: number, hovered: boolean): void {
    this.time += dt;
    this.label.setVisible(hovered);
    this.glow.setAlpha((hovered ? 0.5 : 0.16) + Math.sin(this.time * 2.4) * 0.06);
  }

  contains(sx: number, sy: number): boolean {
    const top = this.exit.down ? 22 : 78;
    return Math.abs(sx - this.x) < 38 && sy < this.y + 22 && sy > this.y - top;
  }
}
