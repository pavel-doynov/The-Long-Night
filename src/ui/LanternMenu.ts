import Phaser from 'phaser';
import type { Actor } from '../sim/actor';
import type { Level } from '../sim/session';
import type { Command, Lantern } from '../sim/world';

export interface LanternEntry {
  level: Level;
  lantern: Lantern;
}

const WIDTH = 300;
const ROW = 44;
const TOP = 62;
const FONT = 'Georgia, serif';
/** Walking this far from the lantern (tiles) closes the list. */
const LEASH = 2.6;

/** The list of lanterns you can travel to, shown when using a lit one. */
export class LanternMenu {
  private readonly root: Phaser.GameObjects.Container;
  private readonly back: Phaser.GameObjects.Rectangle;
  private readonly rows: Phaser.GameObjects.Container;
  private readonly marker: Phaser.GameObjects.Rectangle;
  private here: Lantern | null = null;
  private list: LanternEntry[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly player: Actor,
    private readonly lanterns: () => LanternEntry[],
    /** The level the player is in. */
    private readonly levelKey: string,
    private readonly emit: (cmd: Command) => void,
    depth: number,
  ) {
    this.back = scene.add.rectangle(0, 0, WIDTH, 10, 0x151d34, 0.97).setOrigin(0).setStrokeStyle(3, 0xb8924e);
    this.marker = scene.add.rectangle(8, 0, WIDTH - 16, ROW - 4, 0xffd27a, 0.16).setOrigin(0).setVisible(false);
    this.rows = scene.add.container(0, 0);
    const title = scene.add.text(WIDTH / 2, 22, 'Travel by lantern light', { fontFamily: FONT, fontSize: '18px', color: '#f3dfb0' }).setOrigin(0.5);
    const close = scene.add.text(WIDTH - 18, 20, '✕', { fontFamily: FONT, fontSize: '17px', color: '#c9a45c' }).setOrigin(0.5);
    const line = scene.add.rectangle(16, 44, WIDTH - 32, 1, 0x6b5632).setOrigin(0);
    this.root = scene.add.container(0, 0, [this.back, title, close, line, this.marker, this.rows]).setDepth(depth).setVisible(false);
  }

  get open(): boolean {
    return this.here !== null;
  }

  show(lanternId: number): void {
    this.list = this.lanterns();
    this.here = this.list.find((e) => e.lantern.id === lanternId)?.lantern ?? null;
    if (!this.here) return;
    this.rows.removeAll(true);
    this.list.forEach(({ lantern: l }, i) => {
      const y = TOP + i * ROW + ROW / 2 - 2;
      const here = l === this.here;
      const note = here ? 'You are here' : l.lit ? 'Travel' : 'Not lit yet';
      const dot = this.scene.add.image(30, y, 'light').setScale(0.13).setTint(l.lit ? 0xffc860 : 0x5a6a94);
      const core = this.scene.add.circle(30, y, 4, l.lit ? 0xffe9b0 : 0x3d4868);
      const name = this.scene.add
        .text(50, y, l.lit ? l.name : 'A dark lantern', { fontFamily: FONT, fontSize: '16px', color: l.lit ? '#f4ecd8' : '#7b86a8' })
        .setOrigin(0, 0.5);
      const right = this.scene.add
        .text(WIDTH - 20, y, note, { fontFamily: FONT, fontSize: '13px', color: here ? '#98a3c0' : l.lit ? '#ffd27a' : '#66708f' })
        .setOrigin(1, 0.5);
      this.rows.add([dot, core, name, right]);
    });
    this.back.setSize(WIDTH, this.height);
    this.root.setVisible(true);
    this.layout();
  }

  hide(): void {
    this.here = null;
    this.root.setVisible(false);
  }

  contains(x: number, y: number): boolean {
    const l = this.local(x, y);
    return this.open && l.x >= 0 && l.y >= 0 && l.x <= WIDTH && l.y <= this.height;
  }

  layout(): void {
    const { width, height } = this.scene.scale;
    const s = Math.min(1.1, (width - 16) / WIDTH, (height - 160) / this.height);
    this.root.setScale(s).setPosition(Math.round((width - WIDTH * s) / 2), Math.round(Math.max(8, height * 0.4 - this.height * s)));
  }

  onDown(x: number, y: number): void {
    const l = this.local(x, y);
    if (l.x > WIDTH - 34 && l.y < 40) return this.hide();
    const target = this.rowAt(x, y);
    if (!target) return;
    const { level, lantern } = target;
    this.emit(
      level.key === this.levelKey
        ? { type: 'travel', actorId: this.player.id, lanternId: lantern.id }
        : { type: 'travelAway', actorId: this.player.id, to: { level: level.key, at: 'lantern', lantern: lantern.key } },
    );
    this.hide();
  }

  update(x: number, y: number): void {
    if (!this.here) return;
    if (this.player.dead || Math.hypot(this.here.x - this.player.x, this.here.y - this.player.y) > LEASH) return this.hide();
    const row = this.rowAt(x, y);
    this.marker.setVisible(!!row);
    if (row) this.marker.setY(TOP + this.list.indexOf(row) * ROW);
  }

  private get height(): number {
    return TOP + Math.max(1, this.list.length) * ROW + 12;
  }

  private local(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.root.x) / this.root.scale, y: (y - this.root.y) / this.root.scale };
  }

  /** The lantern on this row, if it can be travelled to. */
  private rowAt(x: number, y: number): LanternEntry | null {
    if (!this.contains(x, y)) return null;
    const e = this.list[Math.floor((this.local(x, y).y - TOP) / ROW)];
    return e?.lantern.lit && e.lantern !== this.here ? e : null;
  }
}
