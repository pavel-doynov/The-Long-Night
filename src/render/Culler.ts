import Phaser from 'phaser';

/** Keep things this far outside the view switched on, so nothing pops in at the edges. */
const PAD = 96;
/** Only look again once the camera has moved this far. Must be less than PAD. */
const STEP = 48;

type Cullable = Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible;

/**
 * Switches off scenery that's outside the view. Phaser works through every visible object each
 * frame even when it's off screen, and the village has a couple of thousand of them.
 * Only for things that never move and whose visibility nothing else controls.
 */
export class Culler {
  private readonly items: { obj: Cullable; left: number; right: number; top: number; bottom: number }[] = [];
  private lastX = Infinity;
  private lastY = Infinity;
  private lastW = 0;
  private lastH = 0;

  add(obj: Cullable & Phaser.GameObjects.Components.GetBounds): void {
    const b = obj.getBounds();
    this.items.push({ obj, left: b.left, right: b.right, top: b.top, bottom: b.bottom });
    this.lastX = Infinity;
  }

  update(x: number, y: number, width: number, height: number): void {
    const moved = Math.abs(x - this.lastX) > STEP || Math.abs(y - this.lastY) > STEP;
    if (!moved && width === this.lastW && height === this.lastH) return;
    this.lastX = x;
    this.lastY = y;
    this.lastW = width;
    this.lastH = height;
    for (const i of this.items) {
      i.obj.visible = i.right > x - PAD && i.left < x + width + PAD && i.bottom > y - PAD && i.top < y + height + PAD;
    }
  }
}
