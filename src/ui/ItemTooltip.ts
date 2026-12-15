import Phaser from 'phaser';
import type { Actor } from '../sim/actor';
import type { Item, LootDefs } from '../sim/items';
import { compareItem, describeItem, type TextLine } from './itemText';

const WIDTH = 232;
const PAD = 12;
const FONT = 'Georgia, serif';

/**
 * The card describing an item, with what would change if you wore it, and beside it the item
 * it would replace.
 */
export class ItemTooltip {
  private readonly root: Phaser.GameObjects.Container;
  private shown = '';
  private width = 0;
  private height = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly loot: LootDefs,
    depth: number,
  ) {
    this.root = scene.add.container(0, 0).setDepth(depth).setVisible(false);
  }

  hide(): void {
    this.root.setVisible(false);
  }

  /**
   * @param worn the item is already being worn, so there's nothing to compare
   * @param hint what clicking does
   * @param right,top the card is placed with its right edge here, then kept on screen
   */
  show(item: Item, player: Actor, worn: boolean, hint: string, right: number, top: number): void {
    const key = `${item.id}|${player.inventory!.version}|${worn}|${hint}|${this.scene.scale.width}`;
    if (key !== this.shown) {
      this.shown = key;
      this.build(item, player, worn, hint);
    }
    const { width, height } = this.scene.scale;
    this.root
      .setVisible(true)
      .setPosition(
        Math.round(Phaser.Math.Clamp(right - this.width, 6, Math.max(6, width - this.width - 6))),
        Math.round(Phaser.Math.Clamp(top, 6, Math.max(6, height - this.height - 6))),
      );
  }

  private build(item: Item, player: Actor, worn: boolean, hint: string): void {
    this.root.removeAll(true);
    const lines = describeItem(item, this.loot);
    let other: Item | undefined;
    if (!worn) {
      const c = compareItem(player, item);
      other = c.worn;
      if (c.worn) lines.push({ text: 'If you wear it instead:', color: '#98a3c0', size: 12, gap: 10 }, ...c.lines);
      else lines.push({ text: 'You have nothing on there', color: '#7fe08e', size: 13, gap: 10 });
    }
    lines.push({ text: hint, color: '#7784a8', size: 12, gap: 10 });

    // The worn item goes on the left, if there's room for both.
    let x = 0;
    this.height = 0;
    if (other && this.scene.scale.width >= WIDTH * 2 + 24) {
      const head: TextLine = { text: 'Worn now', color: '#98a3c0', size: 12 };
      this.height = this.card(0, [head, ...describeItem(other, this.loot)], '#4a5478');
      x = WIDTH + 6;
    }
    this.height = Math.max(this.height, this.card(x, lines, this.loot.rarities[item.rarity].color));
    this.width = x + WIDTH;
  }

  /** Draw one card and return its height. */
  private card(x: number, lines: TextLine[], edge: string): number {
    const back = this.scene.add.rectangle(x, 0, WIDTH, 10, 0x0a0e1c, 0.96).setOrigin(0).setStrokeStyle(1.5, Phaser.Display.Color.HexStringToColor(edge).color);
    this.root.add(back);
    let y = PAD - 2;
    for (const l of lines) {
      y += l.gap ?? 0;
      const t = this.scene.add
        .text(x + WIDTH / 2, y, l.text, {
          fontFamily: FONT,
          fontSize: `${l.size}px`,
          fontStyle: l.italic ? 'italic' : 'normal',
          color: l.color,
          align: 'center',
          wordWrap: { width: WIDTH - PAD * 2 },
        })
        .setOrigin(0.5, 0);
      this.root.add(t);
      y += t.height + 2;
    }
    const h = y + PAD - 4;
    back.setSize(WIDTH, h);
    return h;
  }
}
