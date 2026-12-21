import Phaser from 'phaser';
import { sounds } from '../audio/Sounds';
import { creditLines } from '../credits';
import { canvasTexture, ellipse, fillPoly, linear, radial, type Pt } from '../render/canvas';
import { Snowfall } from '../render/Snowfall';
import { artFor, titleArt } from '../render/spriteArt';
import type { SaveStore } from '../save';
import { Rng } from '../sim/rng';
import { Session, type SaveGame, type SessionData } from '../sim/session';
import { sceneFor } from './PlayScene';

const FONT = 'Georgia, serif';
const BUTTON_W = 300;
const BUTTON_H = 50;

interface Button {
  root: Phaser.GameObjects.Container;
  box: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  note: Phaser.GameObjects.Text;
  act: () => void;
}

/** The first thing you see: carry on with the saved game, or start another. */
export class TitleScene extends Phaser.Scene {
  private snow!: Snowfall;
  private back!: Phaser.GameObjects.Image;
  private title!: Phaser.GameObjects.Container;
  private buttons: Button[] = [];
  private hint!: Phaser.GameObjects.Text;
  /** Which build this is, small in the corner. */
  private stamp!: Phaser.GameObjects.Text;
  private sure = false;
  private starting = false;
  /** The credits, while they're open. */
  private credits: {
    root: Phaser.GameObjects.Container;
    list: Phaser.GameObjects.Container;
    view: Phaser.GameObjects.Graphics;
    panel: Phaser.Geom.Rectangle;
    room: number;
  } | null = null;

  constructor() {
    super('Title');
  }

  create(): void {
    this.sure = this.starting = false;
    this.buttons = [];
    this.credits = null;
    this.cameras.main.setBackgroundColor('#0a1020').setScroll(0, 0);
    const picture = titleArt(this) ?? 'title_back';
    if (!this.textures.exists(picture)) paintBackdrop(this);
    this.back = this.add.image(0, 0, picture);
    this.snow = new Snowfall(this, 5);
    sounds.ambience('wind');

    const name = this.add.text(0, 0, 'The Long Night', { fontFamily: FONT, fontSize: '74px', color: '#f3e3bd', stroke: '#0a0d18', strokeThickness: 9 }).setOrigin(0.5);
    name.setPadding(48, 40).setShadow(0, 0, '#e07a24', 26, true, false);
    const line = this.add.text(0, 58, 'Christmas Eve has come, and will not end', { fontFamily: FONT, fontSize: '20px', fontStyle: 'italic', color: '#b9c8e6', stroke: '#0a0d18', strokeThickness: 4 }).setOrigin(0.5);
    this.title = this.add.container(0, 0, [name, line]).setDepth(10);

    const store = this.registry.get('save') as SaveStore;
    const save = store.load();
    if (save) this.addButton('Continue', describe(save), () => this.resume(save));
    this.addButton('New game', '', () => {
      if (save && !this.sure) {
        this.sure = true;
        const b = this.buttons[this.buttons.length - 1];
        b.label.setText('Start over?').setColor('#ffb0a0');
        b.note.setText('Your saved game will be lost. Click again if you’re sure.');
        return;
      }
      this.begin(new Session(Math.floor(Math.random() * 1_000_000), this.registry.get('data') as SessionData));
    });
    this.addButton('Credits', '', () => this.openCredits());
    this.stamp = this.add.text(0, 0, __BUILD__, { fontFamily: FONT, fontSize: '11px', color: '#9aa8c8', stroke: '#0a0d18', strokeThickness: 3 }).setOrigin(1, 1).setDepth(10).setAlpha(0.75);
    this.hint = this.add.text(0, 0, 'The game saves by itself as you play', { fontFamily: FONT, fontSize: '14px', color: '#8f9fc2', stroke: '#0a0d18', strokeThickness: 3 }).setOrigin(0.5, 1).setDepth(10);
    // Walking and spells need left and right clicks, which a phone or tablet without a mouse can't do.
    if (!window.matchMedia('(any-pointer: fine)').matches) {
      this.hint.setText('Best played on a computer with a mouse').setFontSize(16).setColor('#ffd27a');
    }

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.credits) {
        // A click anywhere but on the list closes them.
        if (!this.credits.panel.contains(p.x, p.y) || p.y > this.credits.panel.bottom - 44) this.closeCredits();
        return;
      }
      const b = this.buttonAt(p.x, p.y);
      if (!b || this.starting) return;
      sounds.play('click');
      b.act();
    });
    this.input.keyboard?.on('keydown-ENTER', () => {
      if (this.credits) this.closeCredits();
      else if (!this.starting) this.buttons[0].act();
    });
    this.input.keyboard?.on('keydown-ESC', () => this.closeCredits());
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => this.scrollCredits(dy));
    this.layout();
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));
    this.cameras.main.fadeIn(700, 4, 6, 14);
  }

  update(_time: number, delta: number): void {
    this.snow.update(Math.min(delta / 1000, 0.1));
    const over = this.credits ? undefined : this.buttonAt(this.input.activePointer.x, this.input.activePointer.y);
    for (const b of this.buttons) b.box.setFillStyle(b === over ? 0x3a3550 : 0x151d34, b === over ? 0.95 : 0.88).setStrokeStyle(2, b === over ? 0xffd27a : 0xb8924e);
    this.input.manager.canvas.style.cursor = over ? 'pointer' : 'default';
  }

  private resume(save: SaveGame): void {
    try {
      this.begin(Session.restore(save, this.registry.get('data') as SessionData));
    } catch (e) {
      console.warn('The saved game could not be loaded', e);
      this.buttons[0].note.setText('This saved game can’t be opened').setColor('#ffb0a0');
    }
  }

  private begin(session: Session): void {
    this.starting = true;
    this.registry.set('session', session);
    const store = this.registry.get('save') as SaveStore;
    store.follow(session);
    // A game saved in the crypt waits for the crypt's art, which loads behind the title screen.
    const slow = this.time.delayedCall(200, () => this.hint.setText('Lighting the way down…').setColor('#ffd27a'));
    void artFor(session.current.kind).then(() => {
      slow.remove();
      this.cameras.main.fadeOut(350, 4, 6, 14);
      this.time.delayedCall(370, () => this.scene.start(sceneFor(session.current)));
    });
  }

  private addButton(text: string, detail: string, act: () => void): void {
    const box = this.add.rectangle(0, 0, BUTTON_W, BUTTON_H, 0x151d34, 0.88).setStrokeStyle(2, 0xb8924e);
    const label = this.add.text(0, 0, text, { fontFamily: FONT, fontSize: '21px', color: '#f6e6bd' }).setOrigin(0.5);
    const note = this.add.text(0, BUTTON_H / 2 + 14, detail, { fontFamily: FONT, fontSize: '14px', color: '#a9b8d8', stroke: '#0a0d18', strokeThickness: 3 }).setOrigin(0.5);
    const root = this.add.container(0, 0, [box, label, note]).setDepth(10);
    this.buttons.push({ root, box, label, note, act });
  }

  /** Who made what's in the game: the art, the sounds and the tools. */
  private openCredits(): void {
    this.closeCredits();
    const { width: w, height: h } = this.scale;
    const pw = Math.min(820, w - 40);
    const ph = Math.min(620, h - 50);
    const panel = new Phaser.Geom.Rectangle((w - pw) / 2, (h - ph) / 2, pw, ph);
    const dim = this.add.rectangle(0, 0, w, h, 0x04060e, 0.72).setOrigin(0);
    const box = this.add.rectangle(panel.x, panel.y, pw, ph, 0x111830, 0.97).setOrigin(0).setStrokeStyle(2, 0xb8924e);
    const heading = this.add.text(w / 2, panel.y + 18, 'Credits', { fontFamily: FONT, fontSize: '30px', color: '#f3e3bd' }).setOrigin(0.5, 0);
    const close = this.add
      .text(w / 2, panel.bottom - 14, 'Close', { fontFamily: FONT, fontSize: '18px', color: '#ffd27a' })
      .setOrigin(0.5, 1);

    // The list, in a window of its own that the mouse wheel scrolls.
    const top = panel.y + 66;
    const room = panel.bottom - 50 - top;
    const list = this.add.container(panel.x + 30, top);
    let y = 0;
    for (const line of creditLines()) {
      if (!line) {
        y += 10;
        continue;
      }
      const head = line.startsWith('# ');
      const t = this.add.text(0, y, head ? line.slice(2) : line, {
        fontFamily: FONT,
        fontSize: head ? '19px' : '14px',
        color: head ? '#ffd27a' : '#c9d4ec',
        wordWrap: { width: pw - 60 },
      });
      list.add(t);
      y += t.height + (head ? 6 : 3);
    }
    list.setData('height', y);
    const view = this.make.graphics({}, false).fillRect(panel.x, top, pw, room);
    list.setMask(view.createGeometryMask());

    const root = this.add.container(0, 0, [dim, box, heading, list, close]).setDepth(30);
    this.credits = { root, list, view, panel, room };
  }

  private scrollCredits(dy: number): void {
    const c = this.credits;
    if (!c) return;
    const top = c.panel.y + 66;
    const lowest = top - Math.max(0, (c.list.getData('height') as number) - c.room);
    c.list.y = Phaser.Math.Clamp(c.list.y - dy * 0.5, lowest, top);
  }

  private closeCredits(): void {
    if (!this.credits) return;
    this.credits.list.clearMask(true);
    this.credits.view.destroy();
    this.credits.root.destroy();
    this.credits = null;
  }

  private buttonAt(x: number, y: number): Button | undefined {
    return this.buttons.find(({ root: r }) => Math.abs(x - r.x) < (BUTTON_W / 2) * r.scale && Math.abs(y - r.y) < (BUTTON_H / 2) * r.scale);
  }

  private layout(): void {
    const { width: w, height: h } = this.scale;
    // Cover the window, keeping the ground at the bottom.
    const k = Math.max(w / this.back.width, h / this.back.height);
    this.back.setOrigin(0.5, 1).setScale(k).setPosition(w / 2, h);
    const s = Phaser.Math.Clamp(Math.min(w / 620, h / 560), 0.5, 1.15);
    this.title.setPosition(w / 2, h * 0.27).setScale(s);
    this.buttons.forEach((b, i) => b.root.setPosition(w / 2, h * 0.5 + i * 92 * s).setScale(s));
    this.hint.setPosition(w / 2, h - 14);
    this.stamp.setPosition(w - 8, h - 6);
    if (this.credits) this.openCredits();
  }
}

function describe(s: SaveGame): string {
  const minutes = Math.max(1, Math.round(s.clock / 60));
  const time = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `Level ${s.player.level}  ·  ${s.place}  ·  ${time}`;
}

/** A sleeping village under a winter moon, with one church where the windows glow the wrong colour. */
function paintBackdrop(scene: Phaser.Scene): void {
  const W = 1600;
  const H = 900;
  canvasTexture(scene, 'title_back', W, H, (ctx) => {
    const rng = new Rng(24);
    ctx.fillStyle = linear(ctx, 0, 0, 0, H, [[0, '#060a16'], [0.45, '#101b36'], [0.75, '#24365c'], [1, '#31466e']]);
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) ellipse(ctx, rng.range(0, W), rng.range(0, H * 0.55), rng.range(0.5, 1.4), rng.range(0.5, 1.4), `rgba(220,232,255,${rng.range(0.15, 0.8).toFixed(2)})`);
    // Moon
    ellipse(ctx, 1230, 170, 260, 260, radial(ctx, 1230, 170, 260, [[0, 'rgba(190,212,255,0.4)'], [1, 'rgba(190,212,255,0)']]));
    ellipse(ctx, 1230, 170, 50, 50, radial(ctx, 1218, 158, 62, [[0, '#fdfdf6'], [1, '#c3cfe6']]));
    const hill = (base: number, rise: number, color: string, seed: number) => {
      const pts: Pt[] = [[0, H]];
      for (let x = 0; x <= W; x += 20) pts.push([x, base - Math.sin(x / 310 + seed) * rise - Math.sin(x / 127 + seed * 2.3) * rise * 0.35]);
      pts.push([W, H]);
      fillPoly(ctx, pts, color);
      return (x: number) => base - Math.sin(x / 310 + seed) * rise - Math.sin(x / 127 + seed * 2.3) * rise * 0.35;
    };
    const pine = (x: number, y: number, h: number, color: string) => {
      for (let i = 0; i < 4; i++) {
        const top = y - h + (i * h) / 5;
        const half = (h * 0.11) * (1 + i * 0.75);
        fillPoly(ctx, [[x, top], [x + half, top + h * 0.36], [x - half, top + h * 0.36]], color);
      }
      ctx.fillStyle = color;
      ctx.fillRect(x - h * 0.025, y - h * 0.1, h * 0.05, h * 0.12);
    };
    const far = hill(640, 46, '#1b2a4a', 0.6);
    for (let x = 0; x < W; x += rng.range(12, 34)) pine(x, far(x) + 8, rng.range(40, 88), '#14213c');
    const mid = hill(730, 26, '#3a5079', 2.2);
    // Cottages with warm windows
    const house = (x: number, w: number, h: number, glow: string) => {
      const y = mid(x) + 10;
      fillPoly(ctx, [[x - w / 2, y], [x - w / 2, y - h], [x + w / 2, y - h], [x + w / 2, y]], '#101728');
      fillPoly(ctx, [[x - w / 2 - 8, y - h], [x, y - h - w * 0.42], [x + w / 2 + 8, y - h]], '#93a8cd');
      for (const k of [-0.24, 0.24]) {
        const wx = x + k * w;
        ellipse(ctx, wx, y - h * 0.5, 34, 30, radial(ctx, wx, y - h * 0.5, 34, [[0, `${glow}88`], [1, `${glow}00`]]));
        ctx.fillStyle = glow;
        ctx.fillRect(wx - 5, y - h * 0.5 - 7, 10, 14);
      }
    };
    for (const [x, w] of [[250, 92], [385, 74], [505, 86], [1290, 84], [1420, 96]]) house(x, w, 40, '#ffb754');
    // The church
    const cx = 1060;
    const cy = mid(cx) + 12;
    house(cx + 72, 130, 62, '#ff4a2a');
    fillPoly(ctx, [[cx - 30, cy], [cx - 30, cy - 130], [cx + 22, cy - 130], [cx + 22, cy]], '#0d1322');
    fillPoly(ctx, [[cx - 38, cy - 130], [cx - 4, cy - 214], [cx + 30, cy - 130]], '#7f93b8');
    ctx.fillStyle = '#0d1322';
    ctx.fillRect(cx - 5.5, cy - 240, 3, 30);
    ctx.fillRect(cx - 12, cy - 232, 16, 3);
    ellipse(ctx, cx - 4, cy - 96, 46, 46, radial(ctx, cx - 4, cy - 96, 46, [[0, 'rgba(255,70,40,0.6)'], [1, 'rgba(255,70,40,0)']]));
    fillPoly(ctx, [[cx - 11, cy - 80], [cx - 11, cy - 102], [cx - 4, cy - 112], [cx + 3, cy - 102], [cx + 3, cy - 80]], '#ff5a36');
    const near = hill(838, 20, '#8296bd', 4.1);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = linear(ctx, 0, 780, 0, H, [[0, 'rgba(30,44,78,0)'], [1, 'rgba(10,16,32,0.75)']]);
    ctx.fillRect(0, 780, W, 120);
    ctx.restore();
    for (const [x, h] of [[40, 250], [128, 190], [205, 130], [1365, 120], [1452, 205], [1550, 285]]) pine(x, near(x) + 26, h, '#0b1222');
    // Darker at the top and the sides, where words go
    ctx.fillStyle = radial(ctx, W / 2, H * 0.55, 980, [[0, 'rgba(4,6,14,0)'], [0.6, 'rgba(4,6,14,0.1)'], [1, 'rgba(4,6,14,0.75)']]);
    ctx.fillRect(0, 0, W, H);
  });
}
