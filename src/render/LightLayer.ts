import Phaser from 'phaser';
import { worldToScreen } from './iso';

/** Screen pixels the lighting reaches past each edge of the screen. */
const MARGIN = 2;

export interface Light {
  /** World position (tiles) and height above ground (px). */
  x: number;
  y: number;
  z: number;
  color: number;
  radius: number;
  intensity: number;
  flicker?: boolean;
  /** Per-light offset so flickers don't sync up. */
  phase?: number;
}

/**
 * Night lighting. A screen-sized render texture is filled with the ambient (moonlight) colour,
 * each light blends it toward that light's own colour, and the result is multiplied over the
 * scene. Blending (rather than adding) keeps lamplight warm where lights overlap: added
 * light clips to white, with odd green and pink fringes.
 */
export class LightLayer {
  readonly lights: Light[] = [];
  private rt: Phaser.GameObjects.RenderTexture;

  constructor(
    private readonly scene: Phaser.Scene,
    public ambient: number,
    private readonly depth: number,
  ) {
    this.rt = this.createTexture();
  }

  /**
   * Screen size in whole px, rounded up, plus a margin on every side. Scaled displays report
   * fractions like 865.33, and in Chrome at 125% the layer then fell a pixel short of the top
   * edge, leaving a bright unlit line there.
   */
  private size(): { width: number; height: number } {
    return { width: Math.ceil(this.scene.scale.width) + MARGIN * 2, height: Math.ceil(this.scene.scale.height) + MARGIN * 2 };
  }

  private createTexture(): Phaser.GameObjects.RenderTexture {
    const { width, height } = this.size();
    return this.scene.add
      .renderTexture(-MARGIN, -MARGIN, width, height)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(this.depth)
      .setBlendMode(Phaser.BlendModes.MULTIPLY);
  }

  /** Lights are applied in order, so later ones win where they overlap. `under` puts one first. */
  add(light: Light, under = false): Light {
    light.phase ??= Math.random() * 1000;
    if (under) this.lights.unshift(light);
    else this.lights.push(light);
    return light;
  }

  remove(light: Light): void {
    const i = this.lights.indexOf(light);
    if (i >= 0) this.lights.splice(i, 1);
  }

  render(time: number): void {
    // Recreate rather than rt.resize(): in Phaser 3.90 that updates the reported size but not
    // the GPU buffer, which leaves part of the screen unlit. Sizes are rounded up to even.
    const { width, height } = this.size();
    const stale = (have: number, want: number) => have < want || have - want > 1;
    if (stale(this.rt.width, width) || stale(this.rt.height, height)) {
      this.rt.destroy();
      this.rt = this.createTexture();
    }
    const cam = this.scene.cameras.main;
    const view = cam.worldView;
    const t = time / 1000;
    this.rt.clear();
    this.rt.fill(this.ambient, 1);
    // One batch for all lights. Stamping them one at a time restarts drawing for each, which
    // cost Firefox nearly 50 ms a frame.
    this.rt.beginDraw();
    for (const l of this.lights) {
      const p = worldToScreen(l.x, l.y);
      const sx = p.x;
      const sy = p.y - l.z;
      if (sx + l.radius < view.x || sx - l.radius > view.right || sy + l.radius < view.y || sy - l.radius > view.bottom) continue;
      let k = l.intensity;
      let r = l.radius;
      if (l.flicker) {
        const ph = l.phase ?? 0;
        const n = Math.sin(t * 9.1 + ph) * 0.5 + Math.sin(t * 23.7 + ph * 1.7) * 0.3 + Math.sin(t * 3.3 + ph * 0.3) * 0.2;
        k *= 0.88 + n * 0.12;
        r *= 0.97 + n * 0.03;
      }
      this.rt.stamp('light', undefined, (sx - view.x) * cam.zoom + MARGIN, (sy - view.y) * cam.zoom + MARGIN, {
        tint: l.color,
        alpha: k,
        scale: (r * 2 * cam.zoom) / 256,
        skipBatch: true,
      });
    }
    this.rt.endDraw();
  }
}
