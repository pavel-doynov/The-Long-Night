import Phaser from 'phaser';
import { canvasTexture, linear } from '../render/canvas';
import { itemIcon } from '../render/itemArt';
import type { Actor } from '../sim/actor';
import type { CombatDefs } from '../sim/defs';
import { BAG_H, BAG_W, canMove, findItem, SLOT_IDS, slotAccepts, type Destination, type SlotId } from '../sim/inventory';
import type { Item } from '../sim/items';
import type { Command } from '../sim/world';
import type { ItemTooltip } from './ItemTooltip';
import { summary } from './itemText';

const CELL = 34;
const MARGIN = 14;
const WIDTH = BAG_W * CELL + MARGIN * 2;
const DOLL_Y = 42;
const STATS_Y = 270;
const BAG_Y = 342;
/** A row under the bag for "Drop the common items". */
const CLEAR_Y = BAG_Y + BAG_H * CELL + 22;
const HEIGHT = BAG_Y + BAG_H * CELL + 76;
const FONT = 'Georgia, serif';
/** Moving the mouse further than this with the button down counts as dragging. */
const DRAG_PX = 8;

type Box = [x: number, y: number, w: number, h: number];
const S = CELL;
const SLOTS: Record<SlotId, Box> = {
  helm: [MARGIN + 136, DOLL_Y, S * 2, S * 2],
  chest: [MARGIN + 136, DOLL_Y + 76, S * 2, S * 3],
  weapon: [MARGIN + 18, DOLL_Y + 22, S * 2, S * 3],
  gloves: [MARGIN + 18, DOLL_Y + 138, S * 2, S * 2],
  boots: [MARGIN + 254, DOLL_Y + 138, S * 2, S * 2],
  amulet: [MARGIN + 271, DOLL_Y + 56, S, S],
  ring1: [MARGIN + 96, DOLL_Y + 172, S, S],
  ring2: [MARGIN + 210, DOLL_Y + 172, S, S],
};
/** A faint picture of what belongs in each empty slot. */
const GHOSTS: Record<SlotId, string> = {
  helm: 'pointedHat',
  chest: 'patchedRobe',
  weapon: 'icicleRod',
  gloves: 'leatherGloves',
  boots: 'furBoots',
  amulet: 'glassPendant',
  ring1: 'copperBand',
  ring2: 'copperBand',
};

interface Held {
  id: number;
  image: Phaser.GameObjects.Image;
  downX: number;
  downY: number;
  /** True until the button that picked it up is let go. */
  fresh: boolean;
}

/**
 * The bag and everything worn. Pick items up by clicking or dragging, put them down on a cell,
 * a slot, or outside the window to drop them. Right click wears or takes off.
 * It never changes the inventory itself; it only sends commands.
 */
export class InventoryPanel {
  open = false;
  private readonly root: Phaser.GameObjects.Container;
  private readonly items: Phaser.GameObjects.Container;
  private readonly marks: Phaser.GameObjects.Graphics;
  private readonly statTexts: Phaser.GameObjects.Text[] = [];
  private readonly coins: Phaser.GameObjects.Text;
  private readonly title: Phaser.GameObjects.Text;
  /** Drops every common item in the bag, for when it's full of things not worth keeping. */
  private readonly clear: { root: Phaser.GameObjects.Container; box: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text };
  private held: Held | null = null;
  private version = -1;
  /** An item that has just been put down, hidden until the sim confirms where it went. */
  private settling: { id: number; version: number; frames: number } | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly player: Actor,
    private readonly defs: CombatDefs,
    private readonly tooltip: ItemTooltip,
    private readonly emit: (cmd: Command) => void,
    depth: number,
  ) {
    drawBackground(scene);
    this.marks = scene.add.graphics();
    this.items = scene.add.container(0, 0);
    this.title = scene.add.text(WIDTH / 2, 20, '', { fontFamily: FONT, fontSize: '19px', color: '#f3dfb0' }).setOrigin(0.5);
    const close = scene.add.text(WIDTH - 20, 20, '✕', { fontFamily: FONT, fontSize: '18px', color: '#c9a45c' }).setOrigin(0.5);
    const coin = scene.add.image(MARGIN + 10, HEIGHT - 24, 'coin').setDisplaySize(20, 20);
    this.coins = scene.add.text(MARGIN + 26, HEIGHT - 24, '', { fontFamily: FONT, fontSize: '15px', color: '#ffdf94' }).setOrigin(0, 0.5);
    const help = scene.add
      .text(WIDTH - MARGIN, HEIGHT - 24, 'Right click: wear or take off', { fontFamily: FONT, fontSize: '12px', color: '#8f9abb' })
      .setOrigin(1, 0.5);
    const clearBox = scene.add.rectangle(0, 0, 210, 26, 0x151d34, 0.9).setStrokeStyle(1.5, 0x8d7240);
    const clearLabel = scene.add.text(0, 0, '', { fontFamily: FONT, fontSize: '13px', color: '#d9c08a' }).setOrigin(0.5);
    this.clear = { root: scene.add.container(WIDTH / 2, CLEAR_Y, [clearBox, clearLabel]).setVisible(false), box: clearBox, label: clearLabel };
    this.root = scene.add
      .container(0, 0, [scene.add.image(0, 0, 'inventory_panel').setOrigin(0).setDisplaySize(WIDTH, HEIGHT), this.title, close, this.marks, this.items, coin, this.coins, help, this.clear.root])
      .setDepth(depth)
      .setVisible(false);
    for (let i = 0; i < 6; i++) {
      const x = MARGIN + 12 + (i % 2) * 168;
      const y = STATS_Y + 13 + Math.floor(i / 2) * 18;
      const label = scene.add.text(x, y, '', { fontFamily: FONT, fontSize: '13px', color: '#aab4d0' }).setOrigin(0, 0.5);
      const value = scene.add.text(x + 148, y, '', { fontFamily: FONT, fontSize: '14px', color: '#f2f5fc' }).setOrigin(1, 0.5);
      this.statTexts.push(label, value);
      this.root.add([label, value]);
    }
  }

  toggle(on = !this.open): void {
    this.open = on;
    this.root.setVisible(on);
    if (!on) {
      this.letGo();
      this.tooltip.hide();
    }
  }

  /** Px to move the view by so the player stands in the middle of what's left uncovered. */
  get viewShift(): number {
    const covered = this.scene.scale.width - this.root.x;
    return this.open && this.root.x > 220 ? covered / 2 : 0;
  }

  get holding(): boolean {
    return this.held !== null;
  }

  contains(x: number, y: number): boolean {
    const l = this.local(x, y);
    return this.open && l.x >= 0 && l.y >= 0 && l.x <= WIDTH && l.y <= HEIGHT;
  }

  /** Fit the window against the right edge, above `bottom`. */
  layout(width: number, bottom: number): void {
    const s = Phaser.Math.Clamp(Math.min((width - 12) / WIDTH, (bottom - 12) / HEIGHT), 0.5, 1.1);
    this.root.setScale(s).setPosition(Math.round(width - WIDTH * s - 8), Math.round(Math.max(6, (bottom - HEIGHT * s) / 2)));
  }

  onDown(p: Phaser.Input.Pointer): void {
    if (!this.open) return;
    const l = this.local(p.x, p.y);
    if (this.held) {
      if (p.button === 0) this.putDown(p.x, p.y, false);
      else this.letGo();
      return;
    }
    if (!this.contains(p.x, p.y)) return;
    if (l.x > WIDTH - 36 && l.y < 36) {
      this.toggle(false);
      return;
    }
    if (p.button === 0 && this.onClear(l.x, l.y)) {
      this.emit({ type: 'dropRarity', actorId: this.player.id, rarity: 'common' });
      return;
    }
    const hit = this.itemAt(l.x, l.y);
    if (!hit) return;
    if (p.button === 2) {
      this.emit(
        hit.slot
          ? { type: 'unequip', actorId: this.player.id, slot: hit.slot }
          : { type: 'equip', actorId: this.player.id, itemId: hit.item.id },
      );
    } else if (p.button === 0) {
      const image = this.scene.add.image(p.x, p.y, itemIcon(this.scene, hit.item)).setDepth(this.root.depth + 2).setAlpha(0.95);
      image.setDisplaySize(hit.item.w * CELL * this.root.scale, hit.item.h * CELL * this.root.scale);
      this.held = { id: hit.item.id, image, downX: p.x, downY: p.y, fresh: true };
      this.version = -1;
    }
  }

  onUp(p: Phaser.Input.Pointer): void {
    const h = this.held;
    if (!h?.fresh) return;
    h.fresh = false;
    // A drag ends where the button is let go. A plain click leaves the item in hand.
    if (Math.hypot(p.x - h.downX, p.y - h.downY) > DRAG_PX) this.putDown(p.x, p.y, true);
  }

  update(pointer: Phaser.Input.Pointer): void {
    if (!this.open) return;
    const inv = this.player.inventory!;
    if (this.held && !findItem(inv, this.held.id)) this.letGo();
    if (this.settling && (inv.version !== this.settling.version || --this.settling.frames <= 0)) {
      this.settling = null;
      this.version = -1;
    }
    if (inv.version !== this.version) this.redraw();
    this.refreshNumbers();

    const l = this.local(pointer.x, pointer.y);
    this.marks.clear();
    const over = !this.held && this.onClear(l.x, l.y);
    this.clear.box.setFillStyle(over ? 0x3a3550 : 0x151d34, 0.9).setStrokeStyle(1.5, over ? 0xffd27a : 0x8d7240);
    if (this.held) {
      this.held.image.setPosition(pointer.x, pointer.y);
      this.tooltip.hide();
      this.markTarget(l.x, l.y);
      return;
    }
    const hit = this.contains(pointer.x, pointer.y) ? this.itemAt(l.x, l.y) : null;
    if (!hit) return;
    const [x, y, w, h] = hit.box;
    this.marks.lineStyle(2, 0xffe2a0, 0.9).strokeRect(x + 1, y + 1, w - 2, h - 2);
    const s = this.root.scale;
    this.tooltip.show(hit.item, this.player, !!hit.slot, hit.slot ? 'Right click to take off' : 'Right click to wear', this.root.x - 8, this.root.y + y * s - 20);
  }

  /** Whether the cursor is on an item in the window (so nothing else should claim the tooltip). */
  overItem(x: number, y: number): boolean {
    const l = this.local(x, y);
    return this.contains(x, y) && this.itemAt(l.x, l.y) !== null;
  }

  // ---------------------------------------------------------------------------------------------

  private local(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.root.x) / this.root.scale, y: (y - this.root.y) / this.root.scale };
  }

  private itemAt(x: number, y: number): { item: Item; slot: SlotId | null; box: Box } | null {
    const inv = this.player.inventory!;
    for (const slot of SLOT_IDS) {
      const b = SLOTS[slot];
      const item = inv.equipment[slot];
      if (item && inside(b, x, y)) return { item, slot, box: b };
    }
    for (const e of inv.bag) {
      const b: Box = [MARGIN + e.x * CELL, BAG_Y + e.y * CELL, e.item.w * CELL, e.item.h * CELL];
      if (inside(b, x, y)) return { item: e.item, slot: null, box: b };
    }
    return null;
  }

  /** Where the held item would go if put down here, or null if nowhere sensible. */
  private destination(item: Item, x: number, y: number): { to: Destination; box: Box } | null {
    for (const slot of SLOT_IDS) {
      const b = SLOTS[slot];
      if (inside(b, x, y)) return { to: { kind: 'slot', slot }, box: b };
    }
    const bag: Box = [MARGIN, BAG_Y, BAG_W * CELL, BAG_H * CELL];
    if (!inside(bag, x, y)) return null;
    // The item is held by its middle; snap its corner to the nearest cell that keeps it inside.
    const cx = Phaser.Math.Clamp(Math.round((x - MARGIN) / CELL - item.w / 2), 0, BAG_W - item.w);
    const cy = Phaser.Math.Clamp(Math.round((y - BAG_Y) / CELL - item.h / 2), 0, BAG_H - item.h);
    return { to: { kind: 'bag', x: cx, y: cy }, box: [MARGIN + cx * CELL, BAG_Y + cy * CELL, item.w * CELL, item.h * CELL] };
  }

  private markTarget(x: number, y: number): void {
    const inv = this.player.inventory!;
    const item = findItem(inv, this.held!.id)!.item;
    // Show where it can be worn.
    for (const slot of SLOT_IDS) {
      if (!slotAccepts(slot, item.type)) continue;
      const [bx, by, bw, bh] = SLOTS[slot];
      this.marks.lineStyle(2, 0x7fd6ff, 0.65).strokeRect(bx, by, bw, bh);
    }
    const d = this.destination(item, x, y);
    if (!d) return;
    const ok = canMove(inv, item.id, d.to);
    this.marks.fillStyle(ok ? 0x5fd07a : 0xd04a4a, 0.32).fillRect(...d.box);
  }

  private putDown(x: number, y: number, dragged: boolean): void {
    const h = this.held!;
    const inv = this.player.inventory!;
    const found = findItem(inv, h.id);
    if (!found) return this.letGo();
    const l = this.local(x, y);
    const to: Destination | undefined = this.contains(x, y) ? this.destination(found.item, l.x, l.y)?.to : { kind: 'ground' };
    if (!to || !canMove(inv, h.id, to)) {
      // It won't go there. A dragged item returns to its place; a clicked one stays in hand.
      if (dragged) this.letGo();
      return;
    }
    this.emit({ type: 'moveItem', actorId: this.player.id, itemId: h.id, to });
    this.settling = { id: h.id, version: inv.version, frames: 8 };
    this.letGo();
  }

  private letGo(): void {
    this.held?.image.destroy();
    this.held = null;
    this.version = -1;
  }

  private redraw(): void {
    const inv = this.player.inventory!;
    this.version = inv.version;
    this.items.removeAll(true);
    const hidden = (item: Item) => item.id === this.held?.id || item.id === this.settling?.id;
    const place = (item: Item, [x, y, w, h]: Box) => {
      const tint = Phaser.Display.Color.HexStringToColor(this.defs.loot.rarities[item.rarity].color).color;
      const back = this.scene.add.rectangle(x + 1, y + 1, w - 2, h - 2, tint, item.rarity === 'common' ? 0.1 : 0.2).setOrigin(0);
      const icon = this.scene.add.image(x + w / 2, y + h / 2, itemIcon(this.scene, item)).setDisplaySize(item.w * CELL - 4, item.h * CELL - 4);
      this.items.add([back, icon]);
    };
    for (const slot of SLOT_IDS) {
      const item = inv.equipment[slot];
      const b = SLOTS[slot];
      if (item && !hidden(item)) place(item, b);
      else {
        const def = this.defs.loot.bases[GHOSTS[slot]];
        const key = itemIcon(this.scene, { base: GHOSTS[slot], rarity: 'common', w: def.size[0], h: def.size[1] });
        const ghost = this.scene.add.image(b[0] + b[2] / 2, b[1] + b[3] / 2, key);
        this.items.add(ghost.setDisplaySize(def.size[0] * CELL - 8, def.size[1] * CELL - 8).setAlpha(0.3).setTint(0x8fa6dc));
      }
    }
    for (const e of inv.bag) if (!hidden(e.item)) place(e.item, [MARGIN + e.x * CELL, BAG_Y + e.y * CELL, e.item.w * CELL, e.item.h * CELL]);
  }

  private onClear(x: number, y: number): boolean {
    return this.clear.root.visible && Math.abs(x - WIDTH / 2) < 105 && Math.abs(y - CLEAR_Y) < 13;
  }

  private refreshNumbers(): void {
    const commons = this.player.inventory!.bag.filter((e) => e.item.rarity === 'common').length;
    this.clear.root.setVisible(commons > 0);
    this.clear.label.setText(commons === 1 ? 'Drop the common item' : `Drop the ${commons} common items`);
    this.title.setText(`${this.player.name}  ·  Level ${this.player.level}`);
    this.coins.setText(`${this.player.inventory!.coins} chocolate coins`);
    summary(this.player, this.defs).forEach(([label, value], i) => {
      this.statTexts[i * 2].setText(label);
      this.statTexts[i * 2 + 1].setText(value);
    });
  }
}

function inside([x, y, w, h]: Box, px: number, py: number): boolean {
  return px >= x && py >= y && px < x + w && py < y + h;
}

function drawBackground(scene: Phaser.Scene): void {
  canvasTexture(scene, 'inventory_panel', WIDTH * 2, HEIGHT * 2, (ctx) => {
    ctx.scale(2, 2);
    ctx.fillStyle = linear(ctx, 0, 0, 0, HEIGHT, [[0, '#1d2744'], [1, '#111830']]);
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.strokeStyle = '#b8924e';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, WIDTH - 4, HEIGHT - 4);
    ctx.strokeStyle = '#6b5632';
    ctx.lineWidth = 1;
    ctx.strokeRect(7.5, 7.5, WIDTH - 15, HEIGHT - 15);

    const well = (x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = '#0a0e1d';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#4a567e';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    };
    for (const slot of SLOT_IDS) well(...SLOTS[slot]);
    well(MARGIN, STATS_Y, BAG_W * CELL, 62);
    well(MARGIN, BAG_Y, BAG_W * CELL, BAG_H * CELL);
    ctx.strokeStyle = 'rgba(96,112,164,0.35)';
    ctx.lineWidth = 1;
    for (let x = 1; x < BAG_W; x++) {
      ctx.beginPath();
      ctx.moveTo(MARGIN + x * CELL + 0.5, BAG_Y);
      ctx.lineTo(MARGIN + x * CELL + 0.5, BAG_Y + BAG_H * CELL);
      ctx.stroke();
    }
    for (let y = 1; y < BAG_H; y++) {
      ctx.beginPath();
      ctx.moveTo(MARGIN, BAG_Y + y * CELL + 0.5);
      ctx.lineTo(MARGIN + BAG_W * CELL, BAG_Y + y * CELL + 0.5);
      ctx.stroke();
    }
  });
}
