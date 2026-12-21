import Phaser from 'phaser';
import { sounds } from '../audio/Sounds';

const WIDTH = 320;
const HEIGHT = 250;
const FONT = 'Georgia, serif';
const BAR_X = 120;
const BAR_W = 168;
const SOUND_Y = 136;
/** Where the word "Sound" sits; clicking it mutes or brings the sound back. */
const LABEL_X = 72;
/** The level the sound comes back at when it was off from the start. */
const DEFAULT_LEVEL = 0.7;

const ROWS = [
  { id: 'resume', y: 84, label: 'Continue' },
  { id: 'leave', y: 194, label: 'Save and leave' },
] as const;

/** The menu behind Esc. The game waits while it's open. */
export class GameMenu {
  open = false;
  private readonly shade: Phaser.GameObjects.Rectangle;
  private readonly root: Phaser.GameObjects.Container;
  private readonly marker: Phaser.GameObjects.Rectangle;
  private readonly fill: Phaser.GameObjects.Rectangle;
  private readonly knob: Phaser.GameObjects.Arc;
  private readonly label: Phaser.GameObjects.Text;
  private readonly percent: Phaser.GameObjects.Text;
  private sliding = false;
  /** The pointer is over "Sound". */
  private overLabel = false;
  /** The last level she chose above nothing, which un-muting goes back to. */
  private heard = sounds.volume > 0 ? sounds.volume : DEFAULT_LEVEL;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly actions: { onToggle: (open: boolean) => void; onLeave: () => void },
    depth: number,
  ) {
    this.shade = scene.add.rectangle(0, 0, 10, 10, 0x04060c, 0.6).setOrigin(0).setDepth(depth).setVisible(false);
    const text = (x: number, y: number, s: string, size: number, color: string) => scene.add.text(x, y, s, { fontFamily: FONT, fontSize: `${size}px`, color }).setOrigin(0.5);
    this.marker = scene.add.rectangle(WIDTH / 2, 0, WIDTH - 24, 40, 0xffd27a, 0.16).setVisible(false);
    this.fill = scene.add.rectangle(BAR_X, SOUND_Y, 1, 10, 0xe0a848).setOrigin(0, 0.5);
    this.knob = scene.add.circle(BAR_X, SOUND_Y, 8, 0xf3dfb0).setStrokeStyle(2, 0xb8924e);
    this.label = text(LABEL_X, SOUND_Y, 'Sound', 17, '#f4ecd8');
    this.percent = text(WIDTH / 2, SOUND_Y + 21, '', 12, '#98a3c0');
    this.root = scene.add
      .container(0, 0, [
        scene.add.rectangle(0, 0, WIDTH, HEIGHT, 0x151d34, 0.98).setOrigin(0).setStrokeStyle(3, 0xb8924e),
        text(WIDTH / 2, 30, 'The night waits', 20, '#f3dfb0'),
        scene.add.rectangle(16, 54, WIDTH - 32, 1, 0x6b5632).setOrigin(0),
        this.marker,
        ...ROWS.map((r) => text(WIDTH / 2, r.y, r.label, 18, '#f4ecd8')),
        this.label,
        scene.add.rectangle(BAR_X, SOUND_Y, BAR_W, 12, 0x0b0f1c).setOrigin(0, 0.5).setStrokeStyle(1, 0x8a7040),
        this.fill,
        this.knob,
        this.percent,
      ])
      .setDepth(depth + 1)
      .setVisible(false);
  }

  toggle(on = !this.open): void {
    if (on === this.open) return;
    this.open = on;
    this.sliding = this.overLabel = false;
    this.shade.setVisible(on);
    this.root.setVisible(on);
    this.showVolume();
    this.layout();
    this.actions.onToggle(on);
  }

  layout(): void {
    const { width, height } = this.scene.scale;
    const s = Math.min(1.15, (width - 16) / WIDTH, (height - 16) / HEIGHT);
    this.shade.setSize(width, height);
    this.root.setScale(s).setPosition(Math.round((width - WIDTH * s) / 2), Math.round((height - HEIGHT * s) * 0.42));
  }

  onDown(x: number, y: number): void {
    const l = this.local(x, y);
    const row = this.rowAt(l);
    if (row) sounds.play('click');
    if (row === 'resume') this.toggle(false);
    else if (row === 'leave') this.actions.onLeave();
    else if (this.onLabel(l)) this.toggleMute();
    else if (Math.abs(l.y - SOUND_Y) < 16 && l.x > BAR_X - 14 && l.x < BAR_X + BAR_W + 14) {
      this.sliding = true;
      this.slideTo(l.x);
    }
  }

  onUp(): void {
    if (this.sliding) {
      if (sounds.volume > 0) this.heard = sounds.volume;
      // Let her hear how loud that is.
      sounds.play('click');
    }
    this.sliding = false;
  }

  update(x: number, y: number): void {
    if (!this.open) return;
    const l = this.local(x, y);
    if (this.sliding) this.slideTo(l.x);
    const row = ROWS.find((r) => r.id === this.rowAt(l));
    this.marker.setVisible(!!row);
    if (row) this.marker.setY(row.y);
    const over = !this.sliding && this.onLabel(l);
    if (over !== this.overLabel) {
      this.overLabel = over;
      this.showVolume();
    }
  }

  /** Off, or back to the level she had before. Dragging the bar down to nothing counts as off too. */
  private toggleMute(): void {
    if (sounds.volume > 0) {
      this.heard = sounds.volume;
      sounds.volume = 0;
    } else sounds.volume = this.heard;
    this.showVolume();
    sounds.play('click');
  }

  private slideTo(x: number): void {
    sounds.volume = Math.round(Phaser.Math.Clamp((x - BAR_X) / BAR_W, 0, 1) * 20) / 20;
    this.showVolume();
  }

  private showVolume(): void {
    const on = sounds.volume > 0;
    this.fill.setSize(Math.max(0.01, BAR_W * sounds.volume), 10);
    this.knob.setX(BAR_X + BAR_W * sounds.volume);
    this.label.setColor(this.overLabel ? '#ffd27a' : on ? '#f4ecd8' : '#7d869e');
    if (this.overLabel) this.percent.setText(on ? 'Click to mute' : 'Click to turn the sound on');
    else this.percent.setText(on ? `${Math.round(sounds.volume * 100)}%` : 'Off');
  }

  private onLabel(l: { x: number; y: number }): boolean {
    return Math.abs(l.x - LABEL_X) < 36 && Math.abs(l.y - SOUND_Y) < 16;
  }

  private rowAt(l: { x: number; y: number }): (typeof ROWS)[number]['id'] | null {
    if (l.x < 12 || l.x > WIDTH - 12) return null;
    return ROWS.find((r) => Math.abs(l.y - r.y) < 20)?.id ?? null;
  }

  private local(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.root.x) / this.root.scale, y: (y - this.root.y) / this.root.scale };
  }
}
