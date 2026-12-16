import Phaser from 'phaser';
import type { LootDefs, Rarity } from '../sim/items';
import { UNWRAP_SECONDS, type Drop } from '../sim/world';
import { worldToScreen } from './iso';
import { itemIcon } from './itemArt';
import type { Light, LightLayer } from './LightLayer';
import { propStamp } from './spriteArt';

const LAND_SECONDS = 0.42;
const PRESENT_SCALE = 0.5;
/** Longest side of an item lying on the ground, px. */
const ITEM_SIZE = 40;
const PRESENT_NAMES: Record<Rarity, string> = {
  common: 'Gift in brown paper',
  magic: 'Gift with a red ribbon',
  rare: 'Gift in gold foil',
  legendary: 'Gift in star paper',
};

/** A present, an item or a pile of coins on the ground, with its name tag. */
export class DropView {
  readonly label: Phaser.GameObjects.Text;
  /** Ground position in screen px. */
  x = 0;
  y = 0;
  private readonly sprite: Phaser.GameObjects.Image;
  /** Where it touches the ground in its picture, when that isn't an item's icon. */
  private foot?: { originX: number; originY: number };
  private readonly beam?: Phaser.GameObjects.Image;
  private readonly light?: Light;
  private readonly color: string;
  private time = Math.random() * 10;
  private shown: Drop['kind'];
  /** Pop as the item leaps out of its wrapping, 1 fading to 0. */
  private pop = 0;
  private lit = false;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly drop: Drop,
    defs: LootDefs,
    private readonly lights: LightLayer,
    labelDepth: number,
  ) {
    const item = drop.item;
    const rarity = item?.rarity ?? 'common';
    this.color = defs.rarities[rarity].color;
    this.shown = drop.kind;
    const key = drop.kind === 'coins' ? 'coins' : drop.kind === 'present' ? `present_${rarity}` : itemIcon(scene, item!);
    const rendered = propStamp(drop.kind === 'item' ? `drop_${item!.base}` : key);
    this.foot = rendered;
    this.sprite = scene.add.image(0, 0, rendered?.texture ?? key, rendered?.frame);
    if (item && (rarity === 'rare' || rarity === 'legendary')) {
      const tint = Phaser.Display.Color.HexStringToColor(this.color).color;
      this.beam = scene.add.image(0, 0, 'beam').setOrigin(0.5, 1).setTint(tint).setBlendMode(Phaser.BlendModes.ADD);
      this.light = lights.add({ x: drop.x, y: drop.y, z: 8, color: rarity === 'rare' ? 0xffe6a0 : 0xffc890, radius: 110, intensity: 0.75 });
    }
    this.label = scene.add
      .text(0, 0, this.name(), {
        fontFamily: 'Georgia, serif',
        fontSize: '14px',
        color: this.color,
        backgroundColor: 'rgba(8,11,22,0.8)',
        padding: { x: 7, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(labelDepth)
      .setVisible(false);
  }

  private name(): string {
    const { kind, item } = this.drop;
    if (kind === 'coins' || !item) return 'Chocolate coins';
    return kind === 'present' ? PRESENT_NAMES[item.rarity] : item.name;
  }

  /** @param hovered the cursor is on it */
  update(dt: number, hovered: boolean, depthFor: (x: number, y: number) => number): void {
    const d = this.drop;
    this.time += dt;
    const t = Math.min(1, d.age / LAND_SECONDS);
    const wx = d.fromX + (d.x - d.fromX) * t;
    const wy = d.fromY + (d.y - d.fromY) * t;
    const p = worldToScreen(wx, wy);
    this.x = p.x;
    this.y = p.y;

    if (this.shown !== d.kind) {
      this.shown = d.kind;
      const lying = propStamp(`drop_${d.item!.base}`);
      this.foot = lying;
      this.sprite.setTexture(lying?.texture ?? itemIcon(this.scene, d.item!), lying?.frame);
      this.label.setText(this.name());
      this.pop = 1;
    }
    this.pop = Math.max(0, this.pop - dt * 2.6);

    const toss = Math.sin(t * Math.PI) * 34;
    const depth = depthFor(wx, wy);
    const s = this.sprite.setDepth(depth).setRotation(0);
    if (d.kind === 'coins') {
      s.setOrigin(this.foot?.originX ?? 0.5, this.foot?.originY ?? 0.7).setScale(0.5).setPosition(p.x, p.y - toss);
    } else if (d.kind === 'present') {
      // Bounce once on landing; while opening, shake harder and harder and swell up.
      const since = d.age - LAND_SECONDS;
      const bounce = since > 0 && since < 0.22 ? Math.sin((since / 0.22) * Math.PI) * 5 : 0;
      const open = d.opening === null ? 0 : 1 - d.opening / UNWRAP_SECONDS;
      const squash = open * 0.16 * Math.abs(Math.sin(this.time * 24));
      s.setOrigin(this.foot?.originX ?? 0.5, this.foot?.originY ?? 0.8)
        .setScale(PRESENT_SCALE * (1 + open * 0.28 + squash), PRESENT_SCALE * (1 + open * 0.28 - squash))
        .setRotation(Math.sin(this.time * 46) * 0.16 * open)
        .setPosition(p.x, p.y - toss - bounce);
    } else if (this.foot) {
      // Lying on the ground, after one flip through the air out of its wrapping
      const leap = Math.sin(Math.min(1, 1 - this.pop) * Math.PI) * 34 * (this.pop > 0 ? 1 : 0);
      s.setOrigin(this.foot.originX, this.foot.originY)
        .setScale(0.5 * (1 + this.pop * 0.5))
        .setRotation(this.pop * this.pop * 6.28)
        .setPosition(p.x, p.y - toss - leap);
    } else {
      const scale = ITEM_SIZE / Math.max(s.width, s.height);
      const leap = Math.sin(Math.min(1, 1 - this.pop) * Math.PI) * 34 * (this.pop > 0 ? 1 : 0);
      const tall = s.height > s.width * 2;
      s.setOrigin(0.5, 0.6)
        .setScale(scale * (1 + this.pop * 0.5))
        .setRotation((tall ? 1.05 : 0) + this.pop * 5)
        .setPosition(p.x, p.y - toss - leap);
    }
    s.setTint(hovered ? 0xffffff : 0xe2e6f2);

    this.beam
      ?.setPosition(p.x, p.y + 4)
      .setDepth(depth - 0.002)
      .setScale(0.8 + Math.sin(this.time * 2.4) * 0.08, 0.75)
      .setAlpha((0.34 + Math.sin(this.time * 2.4) * 0.07) * t);

    // Items always show their name. Presents and coins only do under the cursor.
    const named = d.kind === 'item' ? this.pop < 0.4 : hovered && d.opening === null && t >= 1;
    this.label.setVisible(named).setPosition(p.x, p.y - 22);
    // Changing a text's style redraws it, so only do it when it changes.
    if (hovered !== this.lit) {
      this.lit = hovered;
      this.label.setBackgroundColor(hovered ? 'rgba(52,60,96,0.95)' : 'rgba(8,11,22,0.8)');
    }
  }

  /** Whether a point on the ground layer is on its name tag or on the thing itself. */
  contains(sx: number, sy: number): boolean {
    if (this.drop.opening !== null || this.drop.kind === 'coins') return false;
    if (this.drop.kind === 'item' && this.label.visible && this.label.getBounds().contains(sx, sy)) return true;
    return Math.hypot(sx - this.x, (sy - (this.y - 10)) * 1.1) < 20;
  }

  destroy(): void {
    this.sprite.destroy();
    this.label.destroy();
    this.beam?.destroy();
    if (this.light) this.lights.remove(this.light);
  }
}

/** Lift name tags that overlap, so every one can be read and clicked. */
export function stackLabels(labels: Phaser.GameObjects.Text[]): void {
  const placed: Phaser.Geom.Rectangle[] = [];
  const shown = labels.filter((l) => l.visible).sort((a, b) => b.y - a.y || a.x - b.x);
  for (const l of shown) {
    const box = l.getBounds();
    for (let i = 0; i < placed.length; i++) {
      if (!Phaser.Geom.Rectangle.Overlaps(placed[i], box)) continue;
      box.y = placed[i].y - box.height - 2;
      i = -1; // it moved, so check them all again
    }
    l.y = box.bottom;
    placed.push(box);
  }
}
