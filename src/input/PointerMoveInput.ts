import Phaser from 'phaser';
import { screenToWorld } from '../render/iso';
import type { Command } from '../sim/world';

/** How often a held mouse button re-targets the cursor, in ms. */
const HOLD_REISSUE_MS = 90;
/** Ignore the held cursor when it's this close to the player (tiles), so you don't jitter in place. */
const DEAD_ZONE = 0.35;

/**
 * Diablo-style movement input: click to walk somewhere, hold to keep walking toward the cursor.
 * It never touches the simulation directly; it only emits commands.
 */
export class PointerMoveInput {
  private holding = false;
  private lastIssue = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly actorId: number,
    private readonly getActorPos: () => { x: number; y: number },
    private readonly emit: (cmd: Command) => void,
    private readonly onClickTarget: (x: number, y: number) => void,
  ) {
    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!p.leftButtonDown()) return;
      this.holding = true;
      const t = this.issue(p, true);
      if (t) this.onClickTarget(t.x, t.y);
    });
    scene.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.leftButtonReleased()) this.holding = false;
    });
    scene.input.on('gameout', () => (this.holding = false));
  }

  update(time: number): void {
    const p = this.scene.input.activePointer;
    if (this.holding && !p.leftButtonDown()) this.holding = false;
    if (this.holding && time - this.lastIssue >= HOLD_REISSUE_MS) this.issue(p, false);
  }

  /** The world position under the pointer, taking the camera's current scroll into account. */
  pointerWorld(p: Phaser.Input.Pointer): { x: number; y: number } {
    const cam = this.scene.cameras.main;
    const s = cam.getWorldPoint(p.x, p.y);
    return screenToWorld(s.x, s.y);
  }

  private issue(p: Phaser.Input.Pointer, force: boolean): { x: number; y: number } | null {
    this.lastIssue = this.scene.time.now;
    const target = this.pointerWorld(p);
    const pos = this.getActorPos();
    if (!force && Math.hypot(target.x - pos.x, target.y - pos.y) < DEAD_ZONE) return null;
    this.emit({ type: 'moveTo', actorId: this.actorId, x: target.x, y: target.y });
    return target;
  }
}
