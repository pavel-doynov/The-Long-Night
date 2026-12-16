import Phaser from 'phaser';
import { screenToWorld } from '../render/iso';
import type { Actor } from '../sim/actor';
import type { SkillId } from '../sim/defs';
import type { Command, Drop } from '../sim/world';

/** How often a held mouse button repeats its order, in ms. */
const HOLD_REISSUE_MS = 90;
/** Ignore the held cursor when it's this close to the player (tiles), so she doesn't jitter in place. */
const DEAD_ZONE = 0.35;

export interface InputHooks {
  /** Enemy under a point on the ground layer (screen px with the camera's scroll added). */
  pickEnemy(sx: number, sy: number): Actor | null;
  /** Present or item on the ground at a point. */
  pickDrop(sx: number, sy: number): Drop | null;
  /** Lantern or stairs at a point. */
  pickPlace(sx: number, sy: number): { id: number } | null;
  /** True over parts of the HUD, where clicks must not reach the world. */
  overHud(x: number, y: number): boolean;
  emit(cmd: Command): void;
  onGroundClick(x: number, y: number): void;
}

/**
 * Diablo-style controls.
 * Left on the ground walks there, left on an enemy attacks it; holding keeps going.
 * Left on a present, item, lantern or stairs walks over and uses it.
 * Shift + left attacks on the spot. Right casts Frost Nova, 1 Blizzard where the cursor is, 2 Shatter.
 * It never touches the simulation directly; it only emits commands.
 */
export class PlayerInput {
  /** Enemy under the cursor, if any. */
  hovered: Actor | null = null;
  /** Present or item under the cursor, if no enemy is. */
  hoveredDrop: Drop | null = null;
  /** Lantern or stairs under the cursor, if nothing else is. */
  hoveredPlace: { id: number } | null = null;
  /** Enemy being attacked with the button held. */
  target: Actor | null = null;
  private mode: 'none' | 'move' | 'attack' | 'cast' = 'none';
  private novaHeld = false;
  private lastIssue = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly player: Actor,
    private readonly hooks: InputHooks,
  ) {
    const { input } = scene;
    input.on('pointerdown', this.onDown, this);
    input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.leftButtonReleased()) this.release();
      if (p.rightButtonReleased()) this.novaHeld = false;
    });
    for (const [key, skill] of [['ONE', 'blizzard'], ['TWO', 'shatter'], ['NUMPAD_ONE', 'blizzard'], ['NUMPAD_TWO', 'shatter']] as const) {
      input.keyboard?.on(`keydown-${key}`, (e: KeyboardEvent) => {
        if (!e.repeat) this.castAtCursor(skill);
      });
    }
    input.on('gameout', () => {
      this.release();
      this.novaHeld = false;
    });
  }

  update(time: number): void {
    const p = this.scene.input.activePointer;
    const over = this.hooks.overHud(p.x, p.y);
    const g = this.ground(p);
    this.hovered = over || this.player.dead ? null : this.hooks.pickEnemy(g.x, g.y);
    this.hoveredDrop = over || this.player.dead || this.hovered ? null : this.hooks.pickDrop(g.x, g.y);
    this.hoveredPlace = over || this.player.dead || this.hovered || this.hoveredDrop ? null : this.hooks.pickPlace(g.x, g.y);
    this.scene.input.manager.canvas.style.cursor = this.hovered ? 'crosshair' : this.hoveredDrop || this.hoveredPlace ? 'pointer' : 'default';

    if (this.mode !== 'none' && !p.leftButtonDown()) this.release();
    if (this.novaHeld && !p.rightButtonDown()) this.novaHeld = false;
    if (time - this.lastIssue < HOLD_REISSUE_MS) return;
    if (this.novaHeld && !this.player.cooldowns.frostNova) this.nova(p);
    if (this.mode !== 'none') this.issue(p, false);
  }

  /** The world position under the pointer, taking the camera's current scroll into account. */
  pointerWorld(p: Phaser.Input.Pointer): { x: number; y: number } {
    const g = this.ground(p);
    return screenToWorld(g.x, g.y);
  }

  private ground(p: Phaser.Input.Pointer): Phaser.Math.Vector2 {
    return this.scene.cameras.main.getWorldPoint(p.x, p.y);
  }

  private onDown(p: Phaser.Input.Pointer): void {
    if (this.player.dead) {
      this.hooks.emit({ type: 'respawn', actorId: this.player.id });
      return;
    }
    if (this.hooks.overHud(p.x, p.y)) return;
    if (p.button === 2) {
      this.novaHeld = true;
      this.nova(p);
      return;
    }
    if (p.button !== 0) return;
    const g = this.ground(p);
    const enemy = this.hooks.pickEnemy(g.x, g.y);
    const shift = (p.event as MouseEvent).shiftKey;
    const thing = enemy || shift ? null : (this.hooks.pickDrop(g.x, g.y) ?? this.hooks.pickPlace(g.x, g.y));
    if (thing) {
      // One click is enough; holding the button shouldn't send her walking off again.
      this.hooks.emit({ type: 'interact', actorId: this.player.id, targetId: thing.id });
      return;
    }
    this.mode = shift ? 'cast' : enemy ? 'attack' : 'move';
    this.target = enemy;
    const w = this.issue(p, true);
    if (this.mode === 'move' && w) this.hooks.onGroundClick(w.x, w.y);
  }

  private release(): void {
    this.mode = 'none';
    this.target = null;
  }

  private nova(p: Phaser.Input.Pointer): void {
    this.lastIssue = this.scene.time.now;
    const w = this.pointerWorld(p);
    this.hooks.emit({ type: 'cast', actorId: this.player.id, skill: 'frostNova', x: w.x, y: w.y });
  }

  private castAtCursor(skill: SkillId): void {
    if (this.player.dead) return;
    const aim = this.hovered ?? this.pointerWorld(this.scene.input.activePointer);
    this.hooks.emit({ type: 'cast', actorId: this.player.id, skill, x: aim.x, y: aim.y });
  }

  private issue(p: Phaser.Input.Pointer, first: boolean): { x: number; y: number } | null {
    this.lastIssue = this.scene.time.now;
    const { player, hooks } = this;
    const w = this.pointerWorld(p);
    if (this.mode === 'attack') {
      // When the target falls, carry on with whatever enemy is under the cursor.
      if (!this.target || this.target.dead) this.target = this.hovered;
      if (this.target) hooks.emit({ type: 'attack', actorId: player.id, targetId: this.target.id });
      return null;
    }
    if (this.mode === 'cast') {
      const aim = this.hovered ?? w;
      hooks.emit({ type: 'cast', actorId: player.id, skill: 'iceShard', x: aim.x, y: aim.y });
      return null;
    }
    if (!first && Math.hypot(w.x - player.x, w.y - player.y) < DEAD_ZONE) return null;
    hooks.emit({ type: 'moveTo', actorId: player.id, x: w.x, y: w.y });
    return w;
  }
}
