import Phaser from 'phaser';
import { sounds } from '../audio/Sounds';
import { canvasTexture, ellipse, fillPoly, linear, radial, strokePoly, type Ctx } from '../render/canvas';
import type { Actor } from '../sim/actor';
import type { CombatDefs, SkillDef, SkillId } from '../sim/defs';
import type { Item } from '../sim/items';
import { xpToNext } from '../sim/progress';
import { Rng } from '../sim/rng';
import type { SaveStore } from '../save';
import type { Level } from '../sim/session';
import type { Command, Drop, Lantern } from '../sim/world';
import { GameMenu } from '../ui/GameMenu';
import { InventoryPanel } from '../ui/InventoryPanel';
import { ItemTooltip } from '../ui/ItemTooltip';
import { LanternMenu, type LanternEntry } from '../ui/LanternMenu';
import { Minimap } from '../ui/Minimap';
import { sceneFor } from './PlayScene';

export interface HudData {
  player: Actor;
  defs: CombatDefs;
  /** The enemy to show at the top of the screen. */
  focus: () => Actor | null;
  /** The item on the ground under the cursor. */
  hoveredDrop: () => Drop | null;
  /** The boss being fought, if any. */
  boss: () => Actor | null;
  lanterns: () => LanternEntry[];
  level: Level;
  emit: (cmd: Command) => void;
}

const ORB = 112;
const LIQUID = 92;
const SLOT = 60;
const GAP = 10;
/** Space under the skill bar, so it reads as a panel rather than the edge of the window. */
const BAR_MARGIN = 18;
/** Room inside the panel: at the sides, above the icons, and below them for the labels. */
const PAD_X = 14;
const PAD_TOP = 12;
const PAD_BOTTOM = 28;
const FONT = 'Georgia, serif';
/** The warmth bar, lying along the top of the skill bar. */
const WARMTH_H = 14;
const BOSS_W = 460;
/** The line of experience under the skill bar. */
const XP_H = 8;

interface Slot {
  skill: SkillId | null;
  /** The button that opens the bag. */
  bag?: boolean;
  label: string;
}

const SLOTS: Slot[] = [
  { skill: 'iceShard', label: 'Left click' },
  { skill: 'frostNova', label: 'Right click' },
  { skill: 'blizzard', label: '1' },
  { skill: 'shatter', label: '2' },
  { skill: null, bag: true, label: 'Bag (I)' },
];

interface Orb {
  root: Phaser.GameObjects.Container;
  liquid: Phaser.GameObjects.Image;
  surface: Phaser.GameObjects.Image;
  text: Phaser.GameObjects.Text;
  shown: number;
}

/** Health and mana orbs, the skill bar, the targeted enemy, and the death screen. */
export class HudScene extends Phaser.Scene {
  private info!: HudData;
  private health!: Orb;
  private mana!: Orb;
  private bar!: Phaser.GameObjects.Container;
  private icons: (Phaser.GameObjects.Image | null)[] = [];
  private frames: Phaser.GameObjects.Rectangle[] = [];
  private labels: Phaser.GameObjects.Text[] = [];
  /** Level the skill bar was last drawn for. */
  private barLevel = 0;
  private xp!: Phaser.GameObjects.Container;
  private xpBack!: Phaser.GameObjects.Rectangle;
  private xpFill!: Phaser.GameObjects.Rectangle;
  private xpWidth = 0;
  private xpShown = 0;
  private xpBox = new Phaser.Geom.Rectangle();
  private levelBadge!: Phaser.GameObjects.Container;
  private levelText!: Phaser.GameObjects.Text;
  private menu!: GameMenu;
  private cooldowns!: Phaser.GameObjects.Graphics;
  private cooldownTexts: Phaser.GameObjects.Text[] = [];
  private tooltip!: Phaser.GameObjects.Container;
  private tooltipText!: Phaser.GameObjects.Text;
  private tooltipBack!: Phaser.GameObjects.Rectangle;
  private targetBox!: Phaser.GameObjects.Container;
  private targetName!: Phaser.GameObjects.Text;
  private targetFill!: Phaser.GameObjects.Rectangle;
  private bossBox!: Phaser.GameObjects.Container;
  private bossName!: Phaser.GameObjects.Text;
  private bossFill!: Phaser.GameObjects.Rectangle;
  private bossGhost!: Phaser.GameObjects.Rectangle;
  private bossShown = 1;
  private titleCard!: Phaser.GameObjects.Container;
  private titleText!: Phaser.GameObjects.Text;
  private subtitleText!: Phaser.GameObjects.Text;
  private hurt!: Phaser.GameObjects.Image;
  private hurtFlash = 0;
  private manaFlash = 0;
  private manaWarned = false;
  private death!: Phaser.GameObjects.Container;
  private deathShade!: Phaser.GameObjects.Rectangle;
  private deathHint!: Phaser.GameObjects.Text;
  private help!: Phaser.GameObjects.Text;
  private panel = new Phaser.Geom.Rectangle();
  private inventory!: InventoryPanel;
  private lanternMenu!: LanternMenu;
  private minimap!: Minimap;
  private notReadyFlash: Partial<Record<SkillId, number>> = {};
  private frost!: Phaser.GameObjects.Image;
  private frostShown = 0;
  private warmth!: Phaser.GameObjects.Container;
  private warmthFill!: Phaser.GameObjects.Image;
  private warmthGlow!: Phaser.GameObjects.Rectangle;
  private warmthIcon!: Phaser.GameObjects.Image;
  private warmthWidth = 0;
  private warmthBox = new Phaser.Geom.Rectangle();
  private warnedCold = false;
  private warnedFreezing = false;
  private itemTip!: ItemTooltip;
  private coinBox!: Phaser.GameObjects.Container;
  private coinText!: Phaser.GameObjects.Text;
  private coinsShown = 0;
  private message!: Phaser.GameObjects.Text;
  private toldAboutBag = false;
  /** Frame on which the bag used a click, so the same click doesn't also send her walking. */
  private clickUsedOn = -1;

  constructor() {
    super('Hud');
  }

  create(data: HudData): void {
    this.info = data;
    this.hurtFlash = this.manaFlash = 0;
    this.manaWarned = false;
    makeTextures(this);

    this.hurt = this.add.image(0, 0, 'hud_hurt').setOrigin(0).setAlpha(0);
    this.frost = this.add.image(0, 0, 'hud_frost').setOrigin(0).setAlpha(0);
    this.frostShown = 0;
    this.warnedCold = this.warnedFreezing = false;
    this.health = this.makeOrb('hud_health');
    this.mana = this.makeOrb('hud_mana');
    this.makeBar();
    this.makeWarmthBar();
    this.makeXpBar();
    this.tooltipBack = this.add.rectangle(0, 0, 10, 10, 0x0b0f1c, 0.95).setStrokeStyle(1.5, 0xc9a45c).setOrigin(0.5, 1);
    this.tooltipText = this.add
      .text(0, -10, '', { fontFamily: FONT, fontSize: '14px', color: '#e6edf8', align: 'center', lineSpacing: 3, wordWrap: { width: 320 } })
      .setOrigin(0.5, 1);
    this.tooltip = this.add.container(0, 0, [this.tooltipBack, this.tooltipText]).setVisible(false).setDepth(10);

    this.targetName = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '17px', color: '#f1e9dc', stroke: '#0a0d18', strokeThickness: 4 }).setOrigin(0.5);
    this.targetFill = this.add.rectangle(-118, 20, 236, 9, 0xb3262e).setOrigin(0, 0.5);
    this.targetBox = this.add
      .container(0, 34, [this.add.rectangle(0, 20, 242, 15, 0x0b0e18, 0.85).setStrokeStyle(1, 0x6b5a3e), this.targetFill, this.targetName])
      .setVisible(false);

    this.bossName = this.add.text(0, -20, '', { fontFamily: FONT, fontSize: '22px', color: '#ffd9a0', stroke: '#1a0806', strokeThickness: 5 }).setOrigin(0.5);
    this.bossGhost = this.add.rectangle(-BOSS_W / 2, 4, BOSS_W, 14, 0xf0c070).setOrigin(0, 0.5);
    this.bossFill = this.add.rectangle(-BOSS_W / 2, 4, BOSS_W, 14, 0xc23a1e).setOrigin(0, 0.5);
    this.bossShown = 1;
    this.bossBox = this.add
      .container(0, 0, [this.add.rectangle(0, 4, BOSS_W + 8, 22, 0x0b0e18, 0.92).setStrokeStyle(2, 0xb8924e), this.bossGhost, this.bossFill, this.add.rectangle(0, 4, 2, 14, 0x0b0e18), this.bossName])
      .setVisible(false);
    this.titleText = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '40px', color: '#f3dfb0', stroke: '#0a0d18', strokeThickness: 7 }).setOrigin(0.5);
    this.subtitleText = this.add.text(0, 38, '', { fontFamily: FONT, fontSize: '21px', color: '#c9d4ec', stroke: '#0a0d18', strokeThickness: 5 }).setOrigin(0.5);
    this.titleCard = this.add.container(0, 0, [this.titleText, this.subtitleText]).setAlpha(0);

    this.deathShade = this.add.rectangle(0, 0, 10, 10, 0x05070f, 0.62).setOrigin(0);
    const title = this.add
      .text(0, -24, 'The night takes you', { fontFamily: FONT, fontSize: '42px', color: '#d8534e', stroke: '#12050a', strokeThickness: 7 })
      .setOrigin(0.5);
    this.deathHint = this.add.text(0, 30, 'Click to rise at the last lantern', { fontFamily: FONT, fontSize: '19px', color: '#e9ddc4', stroke: '#0a0d18', strokeThickness: 4 }).setOrigin(0.5);
    this.deathShade.setAlpha(0);
    this.death = this.add.container(0, 0, [title, this.deathHint]).setAlpha(0);

    this.help = this.add
      .text(0, 0, 'Left click: walk, or attack an enemy   ·   Right click: Frost Nova   ·   Shift + left click: attack on the spot   ·   M: map   ·   Esc: menu', {
        fontFamily: FONT,
        fontSize: '14px',
        color: '#d5deee',
        stroke: '#0a0f1e',
        strokeThickness: 3,
        align: 'center',
      })
      .setOrigin(0.5, 1);
    // The controls only need explaining once.
    if (this.registry.get('helpShown')) this.help.setAlpha(0);
    else this.tweens.add({ targets: this.help, alpha: 0, delay: 14000, duration: 2000 });
    this.registry.set('helpShown', true);

    this.itemTip = new ItemTooltip(this, data.defs.loot, 30);
    this.inventory = new InventoryPanel(this, data.player, data.defs, this.itemTip, data.emit, 20);
    this.minimap = new Minimap(this, data.level, data.player, 6);
    if (this.registry.get('bigMap')) this.minimap.toggle(true);
    this.notReadyFlash = {};
    this.lanternMenu = new LanternMenu(this, data.player, data.lanterns, data.level.key, data.emit, 18);
    this.coinText = this.add.text(-34, 0, '0', { fontFamily: FONT, fontSize: '19px', color: '#ffdf94', stroke: '#0a0d18', strokeThickness: 4 }).setOrigin(1, 0.5);
    this.coinBox = this.add.container(0, 26, [this.add.image(-16, 0, 'coin').setDisplaySize(26, 26), this.coinText]);
    this.coinsShown = data.player.inventory!.coins;
    this.toldAboutBag = !!this.registry.get('toldAboutBag');
    this.message = this.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: '17px', color: '#ffffff', stroke: '#0a0f1e', strokeThickness: 4, align: 'center' })
      .setOrigin(0.5, 1)
      .setAlpha(0);

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (this.menu.open) this.menu.onUp();
      else this.inventory.onUp(p);
    });
    this.menu = new GameMenu(
      this,
      {
        // While the menu is up, nothing in the world moves.
        onToggle: (open) => (open ? this.scene.pause(sceneFor(data.level)) : this.scene.resume(sceneFor(data.level))),
        onLeave: () => this.leaveGame(),
      },
      60,
    );
    this.input.keyboard?.on('keydown-I', () => this.toggleBag());
    this.input.keyboard?.on('keydown-M', () => this.toggleMap());
    this.input.keyboard?.on('keydown-ESC', () => {
      const busy = this.minimap.big || this.inventory.open || this.lanternMenu.open;
      if (this.menu.open || !busy) {
        this.menu.toggle();
        return;
      }
      if (this.minimap.big) this.toggleMap();
      this.inventory.toggle(false);
      this.lanternMenu.hide();
    });

    this.layout();
    if (data.level.subtitle || data.level.left > 0) this.announce(data.level.title, data.level.subtitle);
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));
  }

  private leaveGame(): void {
    const store = this.registry.get('save') as SaveStore;
    store.write();
    store.follow(null);
    this.scene.stop(sceneFor(this.info.level));
    this.scene.start('Title');
  }

  private onPointerDown(p: Phaser.Input.Pointer): void {
    if (this.menu.open) {
      if (p.button === 0) this.menu.onDown(p.x, p.y);
      return;
    }
    if (this.info.player.dead) return;
    if (p.button === 0 && SLOTS[this.slotAt(p.x, p.y)]?.bag && !this.inventory.holding) {
      this.toggleBag();
      return;
    }
    if (!this.inventory.holding && !this.inventory.contains(p.x, p.y) && this.lanternMenu.contains(p.x, p.y)) {
      this.clickUsedOn = this.game.loop.frame;
      if (p.button === 0) this.lanternMenu.onDown(p.x, p.y);
      return;
    }
    if (this.inventory.holding || this.inventory.contains(p.x, p.y)) this.clickUsedOn = this.game.loop.frame;
    else if (p.button === 0 && this.minimap.contains(p.x, p.y)) {
      this.clickUsedOn = this.game.loop.frame;
      this.toggleMap();
      return;
    }
    this.inventory.onDown(p);
  }

  private toggleMap(): void {
    if (this.menu.open) return;
    sounds.play('click');
    this.minimap.toggle();
    this.registry.set('bigMap', this.minimap.big);
  }

  /** Blink a skill that was asked for too early. */
  onNotReady(skill: SkillId): void {
    this.notReadyFlash[skill] = 1;
  }

  /** How far the open bag pushes the view aside, px. */
  get viewShift(): number {
    return this.inventory?.viewShift ?? 0;
  }

  private toggleBag(): void {
    if (this.info.player.dead || this.menu.open) return;
    sounds.play('bag');
    this.inventory.toggle();
    if (!this.toldAboutBag) this.message.setAlpha(0);
    this.toldAboutBag = true;
    this.registry.set('toldAboutBag', true);
  }

  /** A line of text above the skill bar that fades away. */
  say(text: string, color = '#ffffff', seconds = 2): void {
    this.tweens.killTweensOf(this.message);
    this.message.setText(text).setColor(color).setAlpha(1);
    // Sit above the help line while that's showing, however many lines it wraps to.
    if (this.help.alpha > 0.05) this.message.setY(Math.min(this.message.y, this.help.y - this.help.height - 6));
    this.tweens.add({ targets: this.message, alpha: 0, delay: seconds * 1000, duration: 500 });
  }

  /** A title across the screen: a new level, or the end of something. */
  announce(title: string, subtitle: string): void {
    this.tweens.killTweensOf(this.titleCard);
    this.titleText.setText(title);
    this.subtitleText.setText(subtitle);
    this.titleCard.setAlpha(0);
    this.tweens.add({ targets: this.titleCard, alpha: 1, duration: 500 });
    this.tweens.add({ targets: this.titleCard, alpha: 0, delay: 3200, duration: 900 });
  }

  onLevelUp(level: number, learned: SkillId[]): void {
    const { skills } = this.info.defs;
    const news = learned.map((id) => `You have learned ${skills[id].name}. Press ${SLOTS.find((s) => s.skill === id)?.label ?? '?'} to use it.`);
    this.announce(`Level ${level}`, news.join('\n'));
    this.tweens.add({ targets: this.levelBadge, scale: { from: this.levelBadge.scale * 1.8, to: this.levelBadge.scale }, duration: 600, ease: 'Back.easeOut' });
  }

  onLanternLit(l: Lantern): void {
    const first = this.info.lanterns().filter((o) => o.lantern.lit).length === 1;
    this.say(first ? `The ${l.name} lantern burns again\nYou will rise here if you fall. Light others to travel between them.` : `The ${l.name} lantern burns again`, '#ffe2a0', first ? 6 : 3);
  }

  openLanterns(lanternId: number): void {
    this.lanternMenu.show(lanternId);
  }

  onFrostbite(): void {
    this.frostShown = Math.min(1.25, this.frostShown + 0.3);
  }

  onPickup(item: Item): void {
    const color = this.info.defs.loot.rarities[item.rarity].color;
    this.say(this.toldAboutBag ? item.name : `${item.name}\nPress I to open your bag`, color, this.toldAboutBag ? 1.8 : 5);
  }

  /** True over the orbs, skill bar and bag, so clicks there don't send her walking. */
  covers(x: number, y: number): boolean {
    const inOrb = (o: Orb) => Phaser.Math.Distance.Between(x, y, o.root.x, o.root.y) < (ORB / 2) * o.root.scale;
    if (this.inventory.holding || this.inventory.contains(x, y) || this.lanternMenu.contains(x, y) || this.minimap.contains(x, y) || this.clickUsedOn === this.game.loop.frame) return true;
    if (this.menu.open) return true;
    return this.panel.contains(x, y) || this.xpBox.contains(x, y) || inOrb(this.health) || inOrb(this.mana);
  }

  onPlayerHurt(share: number): void {
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.3 + share * 3);
  }

  onNoMana(): void {
    this.manaFlash = 1;
  }

  update(time: number, delta: number): void {
    const dt = delta / 1000;
    const p = this.info.player;
    this.updateOrb(this.health, p.hp, p.maxHp, dt, time);
    this.updateOrb(this.mana, p.mana, p.maxMana, dt, time + 900);

    this.manaFlash = Math.max(0, this.manaFlash - dt * 2.4);
    // Changing a text's colour redraws it, so only do it when it changes.
    if (this.manaFlash > 0 !== this.manaWarned) {
      this.manaWarned = !this.manaWarned;
      this.mana.text.setColor(this.manaWarned ? '#ff9a8a' : '#e6f0ff');
    }
    this.mana.root.setRotation(Math.sin(time / 18) * this.manaFlash * 0.05);

    this.updateXp(dt);
    this.updateCooldowns();
    this.updateWarmth(dt, time);
    this.updateTooltip();

    if (p.dead && this.inventory.open) this.inventory.toggle(false);
    const pointer = this.input.activePointer;
    const ground = this.info.hoveredDrop();
    if (ground?.item) this.itemTip.show(ground.item, p, false, 'Click to pick up', pointer.x - 22, pointer.y - 60);
    else if (!this.inventory.overItem(pointer.x, pointer.y)) this.itemTip.hide();
    this.inventory.update(pointer);
    this.lanternMenu.update(pointer.x, pointer.y);
    this.menu.update(pointer.x, pointer.y);

    const coins = p.inventory!.coins;
    if (coins !== this.coinsShown) {
      this.coinsShown = coins;
      this.tweens.killTweensOf(this.coinBox);
      this.coinBox.setScale(1.25);
      this.tweens.add({ targets: this.coinBox, scale: 1, duration: 260, ease: 'Quad.easeOut' });
    }
    this.coinText.setText(String(coins));
    this.coinBox.setVisible(!this.inventory.open);
    this.minimap.setVisible(!this.inventory.open);
    this.minimap.update();
    for (const k of Object.keys(this.notReadyFlash) as SkillId[]) this.notReadyFlash[k] = Math.max(0, this.notReadyFlash[k]! - dt * 3.5);

    // Red edges when hurt, and a slow pulse when close to death.
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.8);
    const low = p.dead ? 0 : Phaser.Math.Clamp((0.35 - p.hp / p.maxHp) / 0.35, 0, 1);
    this.hurt.setAlpha(Math.min(1, this.hurtFlash * 0.8 + low * (0.35 + 0.2 * Math.sin(time / 260))));

    const boss = this.info.boss();
    this.bossBox.setVisible(!!boss);
    if (boss) {
      const f = boss.hp / boss.maxHp;
      if (f > this.bossShown) this.bossShown = f;
      this.bossShown += (f - this.bossShown) * (1 - Math.exp(-dt * 2.5));
      this.bossName.setText(boss.name);
      this.bossFill.setScale(f, 1).setFillStyle(boss.ai!.enraged ? 0xff6a20 : 0xc23a1e);
      this.bossGhost.setScale(this.bossShown, 1);
    }
    const focus = p.dead ? null : this.info.focus();
    const t = focus?.boss ? null : focus;
    this.targetBox.setVisible(!!t).setY(boss ? 96 : 34);
    if (t) {
      this.targetName.setText(t.name);
      const color = t.elite.length > 0 ? this.info.defs.elites.mods[t.elite[0]].color : '#f1e9dc';
      if (this.targetName.style.color !== color) this.targetName.setColor(color);
      this.targetFill.setScale(t.hp / t.maxHp, 1);
      this.targetFill.setFillStyle(t.frozen > 0 ? 0x4f9ee0 : 0xb3262e);
    }

    const fade = (o: { alpha: number }, want: number, rate: number) => (o.alpha += (want - o.alpha) * (1 - Math.exp(-dt * rate)));
    fade(this.death, p.dead && p.deadTime > 0.5 ? 1 : 0, p.dead ? 3 : 12);
    fade(this.deathShade, p.dead ? 1 : 0, p.dead ? 2 : 12);
    this.deathHint.setVisible(p.deadTime >= this.info.defs.player.respawnDelay);
  }

  private layout(): void {
    const { width: w, height: h } = this.scale;
    const s = Phaser.Math.Clamp(Math.min(w / 690, h / 560), 0.55, 1.1);
    const y = h - (ORB / 2 + 10) * s;
    const barWidth = SLOTS.length * (SLOT + GAP) - GAP + PAD_X * 2;
    const barHeight = SLOT + PAD_TOP + PAD_BOTTOM;
    const half = barWidth / 2 + ORB / 2 + 4;
    this.health.root.setPosition(w / 2 - half * s, y).setScale(s);
    this.mana.root.setPosition(w / 2 + half * s, y).setScale(s);
    this.bar.setPosition(w / 2, h - (BAR_MARGIN + PAD_BOTTOM + SLOT / 2) * s).setScale(s);
    this.panel.setTo(w / 2 - (barWidth / 2) * s, h - (BAR_MARGIN + barHeight) * s, barWidth * s, barHeight * s);
    this.hurt.setDisplaySize(w, h);
    this.frost.setDisplaySize(w, h);
    this.warmthWidth = barWidth;
    this.warmth.setPosition(w / 2 - (barWidth / 2) * s, this.panel.y - (WARMTH_H + 7) * s).setScale(s);
    this.warmthBox.setTo(this.warmth.x - 8 * s, this.warmth.y - 6 * s, (barWidth + 16) * s, (WARMTH_H + 12) * s);
    (this.warmth.getAt(0) as Phaser.GameObjects.Rectangle).setSize(barWidth, WARMTH_H);
    this.lanternMenu.layout();
    this.menu.layout();
    this.xpWidth = barWidth;
    this.xpBack.setSize(barWidth, XP_H);
    this.xp.setPosition(w / 2 - (barWidth / 2) * s, h - (BAR_MARGIN - 5) * s).setScale(s);
    this.xpBox.setTo(this.xp.x, this.xp.y - 4 * s, barWidth * s, (XP_H + 8) * s);
    this.levelBadge.setPosition(this.health.root.x, this.health.root.y + (ORB / 2 - 7) * s).setScale(s);
    this.targetBox.setX(w / 2);
    this.bossBox.setPosition(w / 2, 48).setScale(Math.min(1, (w - 40) / BOSS_W));
    this.titleCard.setPosition(w / 2, h * 0.26).setScale(Math.min(1, w / 560));
    this.deathShade.setSize(w, h);
    this.death.setPosition(w / 2, h * 0.42).setScale(Math.min(1, w / 520));
    this.inventory.layout(w, h - (ORB + 20) * s);
    const below = this.minimap.layout(w, Math.min(s, 1));
    this.coinBox.setPosition(w - 12, below + 20);
    this.message.setPosition(w / 2, h - (ORB + 76) * s).setWordWrapWidth(w - 40);
    this.help.setPosition(w / 2, h - (ORB + 34) * s).setWordWrapWidth(w - 40);
  }

  // -- Orbs -------------------------------------------------------------------------------------

  private makeOrb(key: string): Orb {
    const back = this.add.image(0, 0, 'hud_orb_back');
    const liquid = this.add.image(0, 0, key);
    const surface = this.add.image(0, 0, `${key}_top`);
    const glass = this.add.image(0, 0, 'hud_orb_glass');
    const text = this.add.text(0, 2, '', { fontFamily: FONT, fontSize: '17px', color: '#ffe9e4', stroke: '#0a0d18', strokeThickness: 4 }).setOrigin(0.5);
    const root = this.add.container(0, 0, [back, liquid, surface, glass, text]);
    return { root, liquid, surface, text, shown: 1 };
  }

  private updateOrb(o: Orb, value: number, max: number, dt: number, time: number): void {
    o.shown += (value / max - o.shown) * (1 - Math.exp(-dt * 9));
    const f = Phaser.Math.Clamp(o.shown, 0, 1);
    const top = LIQUID * (1 - f);
    o.liquid.setCrop(0, top, LIQUID, LIQUID - top);
    // The liquid's surface is as wide as the glass is at that height, and sloshes a little.
    const y = top - LIQUID / 2;
    const chord = Math.sqrt(Math.max(0, (LIQUID / 2) ** 2 - y * y)) * 2;
    o.surface
      .setVisible(f > 0.02 && f < 0.985)
      .setPosition(0, y)
      .setScale((chord - 2) / LIQUID, 1)
      .setRotation(Math.sin(time / 620) * 0.025);
    o.text.setText(String(Math.ceil(value)));
  }

  // -- Skill bar --------------------------------------------------------------------------------

  private makeBar(): void {
    this.icons = [];
    this.cooldownTexts = [];
    this.frames = [];
    this.labels = [];
    this.barLevel = 0;
    this.bar = this.add.container(0, 0);
    const width = SLOTS.length * (SLOT + GAP) - GAP;
    const panelY = (PAD_BOTTOM - PAD_TOP) / 2;
    this.bar.add([
      this.add.rectangle(0, panelY, width + PAD_X * 2, SLOT + PAD_TOP + PAD_BOTTOM, 0x1a2238, 0.94).setStrokeStyle(3, 0xb8924e),
      this.add.rectangle(0, panelY, width + PAD_X * 2 - 8, SLOT + PAD_TOP + PAD_BOTTOM - 8).setStrokeStyle(1, 0x6b5632),
    ]);
    const over: Phaser.GameObjects.GameObject[] = [];
    SLOTS.forEach((s, i) => {
      const x = -width / 2 + SLOT / 2 + i * (SLOT + GAP);
      const icon = this.add.image(x, 0, s.bag ? 'hud_bag' : 'hud_empty').setDisplaySize(SLOT, SLOT);
      this.bar.add(icon);
      this.icons.push(s.skill ? icon : null);
      const frame = this.add.rectangle(x, 0, SLOT, SLOT).setStrokeStyle(2, 0xe0b868);
      const label = this.add.text(x, SLOT / 2 + 12, s.label, { fontFamily: FONT, fontSize: '13px', color: '#f6e6bd' }).setOrigin(0.5);
      this.frames.push(frame);
      this.labels.push(label);
      this.bar.add(frame);
      over.push(label);
      const text = this.add.text(x, 0, '', { fontFamily: FONT, fontSize: '20px', color: '#ffffff', stroke: '#0a0d18', strokeThickness: 5 }).setOrigin(0.5);
      this.cooldownTexts.push(text);
      over.push(text);
    });
    this.cooldowns = this.add.graphics();
    this.bar.add(this.cooldowns);
    this.bar.add(over);
  }

  /** Unlock the skills she has learned by now. */
  private updateSkills(): void {
    const { level } = this.info.player;
    if (this.barLevel === level) return;
    this.barLevel = level;
    SLOTS.forEach((s, i) => {
      if (!s.skill) return;
      const at = this.info.defs.skills[s.skill].level;
      const known = level >= at;
      this.icons[i]!.setTexture(known ? `hud_${s.skill}` : 'hud_empty').setDisplaySize(SLOT, SLOT);
      this.frames[i].setStrokeStyle(2, known ? 0xe0b868 : 0x55597a);
      this.labels[i].setText(known ? s.label : `Level ${at}`).setColor(known ? '#f6e6bd' : '#8b8fae');
    });
  }

  // -- Experience -------------------------------------------------------------------------------

  private makeXpBar(): void {
    this.xpBack = this.add.rectangle(0, 0, 10, XP_H, 0x0b0f1c, 0.92).setOrigin(0).setStrokeStyle(1.5, 0x8a7040);
    this.xpFill = this.add.rectangle(1.5, 1.5, 1, XP_H - 3, 0xb79cff).setOrigin(0);
    this.xp = this.add.container(0, 0, [this.xpBack, this.xpFill]);
    this.levelText = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '15px', fontStyle: 'bold', color: '#ffe9b8' }).setOrigin(0.5);
    this.levelBadge = this.add.container(0, 0, [this.add.circle(0, 0, 14, 0x141a2e).setStrokeStyle(2.5, 0xd9b45e), this.levelText]);
    this.xpShown = -1;
  }

  private updateXp(dt: number): void {
    const p = this.info.player;
    const d = this.info.defs.player;
    this.updateSkills();
    this.levelText.setText(String(p.level));
    const f = p.level >= d.maxLevel ? 1 : p.xp / xpToNext(d, p.level);
    // A new level starts from empty again.
    if (this.xpShown < 0 || f < this.xpShown - 0.001) this.xpShown = this.xpShown < 0 ? f : 0;
    this.xpShown += (f - this.xpShown) * (1 - Math.exp(-dt * 6));
    this.xpFill.setSize(Math.max(0.01, (this.xpWidth - 3) * this.xpShown), XP_H - 3);
  }

  /** Which slot of the bar a point is on, or -1. */
  private slotAt(x: number, y: number): number {
    const s = this.bar.scale;
    return SLOTS.findIndex((_, n) => {
      const cx = this.bar.x + (n - (SLOTS.length - 1) / 2) * (SLOT + GAP) * s;
      return Math.abs(x - cx) < (SLOT / 2) * s && Math.abs(y - this.bar.y) < (SLOT / 2) * s;
    });
  }

  /** Name, cost and description of the skill under the cursor. */
  private updateTooltip(): void {
    const { x, y } = this.input.activePointer;
    const s = this.bar.scale;
    const i = this.info.player.dead || this.inventory.holding ? -1 : this.slotAt(x, y);
    const onWarmth = i < 0 && !this.inventory.open && !this.info.player.dead && this.warmthBox.contains(x, y);
    const onXp = i < 0 && !this.inventory.open && !this.info.player.dead && (this.xpBox.contains(x, y) || Phaser.Math.Distance.Between(x, y, this.levelBadge.x, this.levelBadge.y) < 16 * s);
    this.tooltip.setVisible(!this.menu.open && (i >= 0 || onWarmth || onXp));
    if (onXp) {
      const p = this.info.player;
      const d = this.info.defs.player;
      const g = d.perLevel;
      const progress = p.level >= d.maxLevel ? 'As high as it goes.' : `${p.xp} of ${xpToNext(d, p.level)} experience to level ${p.level + 1}.`;
      this.placeTooltip(`Level ${p.level}\n${progress}\nEach level: +${g.hp} health, +${g.mana} mana, +${g.damagePct}% damage.`, x, this.warmthBox.y - 6);
      return;
    }
    if (onWarmth) {
      this.placeTooltip('Warmth\nDrains in the cold. Stand by a fire, a lit lantern or a house to warm up.\nLow: you move slower and take more damage. Empty: the cold hurts you.', x, this.warmthBox.y - 6);
      return;
    }
    if (i < 0) return;
    const slot = SLOTS[i];
    let text = '';
    if (slot.bag) text = 'Belongings  (I)\nEverything you carry and wear.';
    if (slot.skill) {
      const d = this.info.defs.skills[slot.skill];
      const cost = [d.mana ? `${d.mana} mana` : 'No cost', d.cooldown ? `${d.cooldown} s cooldown` : ''].filter(Boolean).join('  ·  ');
      const known = this.info.player.level >= d.level;
      const hits = d.every ? ` every ${d.every} s for ${d.lasts} s` : '';
      text = `${d.name}  (${known ? slot.label : `learned at level ${d.level}`})\n${d.description}\n${damage(d, this.info.player)} damage${hits}  ·  ${cost}`;
    }
    this.placeTooltip(text, this.bar.x + (i - (SLOTS.length - 1) / 2) * (SLOT + GAP) * s, this.warmthBox.y - 6);
  }

  private placeTooltip(text: string, x: number, bottom: number): void {
    this.tooltipText.setText(text);
    const w = this.tooltipText.width + 24;
    this.tooltipBack.setSize(w, this.tooltipText.height + 20).setOrigin(0.5, 1);
    this.tooltip.setPosition(Phaser.Math.Clamp(x, w / 2 + 6, this.scale.width - w / 2 - 6), bottom);
  }

  // -- Warmth -----------------------------------------------------------------------------------

  private makeWarmthBar(): void {
    const back = this.add.rectangle(0, 0, 10, WARMTH_H, 0x0b0f1c, 0.92).setOrigin(0).setStrokeStyle(2, 0xb8924e);
    this.warmthFill = this.add.image(2, 2, 'hud_warm').setOrigin(0);
    this.warmthGlow = this.add.rectangle(0, 1, 5, WARMTH_H - 2, 0xfff3cf, 0.9).setOrigin(1, 0);
    this.warmthIcon = this.add.image(0, WARMTH_H / 2, 'flame').setScale(0.6).setOrigin(0.5, 0.62);
    this.warmth = this.add.container(0, 0, [back, this.warmthFill, this.warmthGlow, this.warmthIcon]);
  }

  private updateWarmth(dt: number, time: number): void {
    const p = this.info.player;
    const d = this.info.defs.warmth;
    const f = Phaser.Math.Clamp(p.warmth / d.max, 0, 1);
    const w = (this.warmthWidth - 4) * f;
    const key = p.cold ? 'hud_cold' : 'hud_warm';
    if (this.warmthFill.texture.key !== key) this.warmthFill.setTexture(key);
    this.warmthFill.setDisplaySize(Math.max(0.01, w), WARMTH_H - 4);
    // The tip glows while warming up, and the flame grows and shrinks with her warmth.
    this.warmthGlow.setX(2 + w).setAlpha(p.warming && f < 1 ? 0.6 + 0.4 * Math.sin(time / 90) : 0);
    this.warmthIcon
      .setScale(0.46 + f * 0.26 + (p.warming ? Math.sin(time / 110) * 0.04 : 0));
    // Tinting an orange flame blue makes it green, so fill it instead.
    if (p.cold) this.warmthIcon.setTintFill(0x8fd0ff);
    else this.warmthIcon.clearTint();

    // Frost creeps in from the edges as she gets cold.
    const want = p.dead ? 0 : Phaser.Math.Clamp((d.low * 1.5 - p.warmth) / (d.low * 1.5), 0, 1);
    this.frostShown += (want - this.frostShown) * (1 - Math.exp(-dt * 3));
    this.frost.setAlpha(Math.min(1, this.frostShown)).setVisible(this.frostShown > 0.01);

    if (p.dead) return;
    if (!p.cold) {
      if (p.warmth > d.low * 2) this.warnedCold = this.warnedFreezing = false;
    } else if (!this.warnedCold) {
      this.warnedCold = true;
      this.say('You are getting cold. Find a fire, a lit lantern or a house.', '#a8dcff', 4);
    } else if (p.warmth <= 0 && !this.warnedFreezing) {
      this.warnedFreezing = true;
      this.say('You are freezing to death!', '#8fd4ff', 4);
    }
  }

  private updateCooldowns(): void {
    const p = this.info.player;
    const g = this.cooldowns.clear();
    SLOTS.forEach((s, i) => {
      const icon = this.icons[i];
      if (!s.skill || !icon) return;
      const def = this.info.defs.skills[s.skill];
      if (p.level < def.level) {
        icon.clearTint();
        return;
      }
      const left = p.cooldowns[s.skill] ?? 0;
      icon.setTint((this.notReadyFlash[s.skill] ?? 0) > 0.35 ? 0xff7a6a : p.mana < def.mana ? 0x5a6ea8 : 0xffffff);
      if (left > 0) {
        // A shade that shrinks clockwise as the skill becomes ready.
        const f = left / def.cooldown;
        g.fillStyle(0x05070f, 0.72);
        g.fillPoints(clockShade(icon.x, 0, SLOT / 2, f), true);
      }
      this.cooldownTexts[i].setText(left > 0 ? (left >= 1 ? String(Math.ceil(left)) : left.toFixed(1)) : '');
    });
  }
}

/** A spell's damage with everything the player wears. */
function damage({ damage: [lo, hi], gear = 1 }: SkillDef, p: Actor): string {
  const s = p.stats;
  const k = 1 + s.damagePct / 100;
  return `${Math.round((lo + (s.weaponMin + s.coldDamage) * gear) * k)}–${Math.round((hi + (s.weaponMax + s.coldDamage) * gear) * k)}`;
}

/** The part of a square still covered when a clock hand has `f` of its turn left. */
function clockShade(cx: number, cy: number, half: number, f: number): Phaser.Math.Vector2[] {
  const edge = (a: number) => {
    const x = Math.sin(a);
    const y = -Math.cos(a);
    const k = half / Math.max(Math.abs(x), Math.abs(y));
    return new Phaser.Math.Vector2(cx + x * k, cy + y * k);
  };
  const start = (1 - Math.min(1, f)) * Math.PI * 2;
  const pts = [new Phaser.Math.Vector2(cx, cy), edge(start)];
  for (let corner = Math.PI / 4; corner < Math.PI * 2; corner += Math.PI / 2) if (corner > start) pts.push(edge(corner));
  pts.push(edge(Math.PI * 2 - 1e-4));
  return pts;
}

function makeTextures(scene: Phaser.Scene): void {
  const c = ORB / 2;
  canvasTexture(scene, 'hud_orb_back', ORB, ORB, (ctx) => {
    ellipse(ctx, c, c, c - 1, c - 1, linear(ctx, 0, 0, 0, ORB, [[0, '#a68a5a'], [0.5, '#57452c'], [1, '#2b2116']]));
    ellipse(ctx, c, c, c - 4, c - 4, '#1a1410');
    ellipse(ctx, c, c, LIQUID / 2 + 1, LIQUID / 2 + 1, radial(ctx, c, c, LIQUID / 2, [[0, '#1b2130'], [1, '#070911']]));
    // Notches in the frame
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ellipse(ctx, c + Math.cos(a) * (c - 4), c + Math.sin(a) * (c - 4), 1.7, 1.7, '#d9bd84');
    }
  });

  const liquids: [string, string, string, string, string][] = [
    ['hud_health', '#ff6a5c', '#b51d28', '#4c0712', '#ff9d8c'],
    ['hud_mana', '#6fc0ff', '#1c5fc4', '#08204f', '#b4e2ff'],
  ];
  const r = LIQUID / 2;
  for (const [key, light, mid, dark, top] of liquids) {
    canvasTexture(scene, key, LIQUID, LIQUID, (ctx) => {
      ellipse(ctx, r, r, r, r, radial(ctx, r, r * 0.75, r * 1.25, [[0, light], [0.45, mid], [1, dark]]));
    });
    canvasTexture(scene, `${key}_top`, LIQUID, 10, (ctx) => {
      ellipse(ctx, r, 5, r, 4.4, top);
      ellipse(ctx, r, 5.6, r * 0.92, 3.2, mid);
    });
  }

  canvasTexture(scene, 'hud_orb_glass', ORB, ORB, (ctx) => {
    ellipse(ctx, c, c, r, r, radial(ctx, c, c, r, [[0, 'rgba(255,255,255,0)'], [0.8, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.5)']]));
    ellipse(ctx, c - 10, c - 24, 20, 11, linear(ctx, 0, c - 36, 0, c - 12, [[0, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]));
  });

  canvasTexture(scene, 'hud_hurt', 512, 512, (ctx) => {
    ctx.fillStyle = radial(ctx, 256, 256, 362, [[0, 'rgba(170,10,20,0)'], [0.55, 'rgba(170,10,20,0)'], [0.82, 'rgba(160,10,20,0.5)'], [1, 'rgba(120,0,14,0.9)']]);
    ctx.fillRect(0, 0, 512, 512);
  });

  for (const [key, a, b, c] of [
    ['hud_warm', '#ffe08a', '#ff9a34', '#b8481a'],
    ['hud_cold', '#d8f3ff', '#62b4f0', '#24578f'],
  ]) {
    canvasTexture(scene, key, 32, 16, (ctx) => {
      ctx.fillStyle = linear(ctx, 0, 0, 0, 16, [[0, a], [0.45, b], [1, c]]);
      ctx.fillRect(0, 0, 32, 16);
    });
  }

  // Ice growing in from the edges of the screen
  canvasTexture(scene, 'hud_frost', 1024, 640, (ctx) => {
    const rng = new Rng(31);
    ctx.save();
    ctx.scale(1, 640 / 1024);
    ctx.fillStyle = radial(ctx, 512, 512, 724, [[0, 'rgba(170,220,255,0)'], [0.52, 'rgba(170,220,255,0)'], [0.78, 'rgba(176,222,255,0.28)'], [1, 'rgba(222,243,255,0.85)']]);
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.restore();
    ctx.lineCap = 'round';
    // Feathers of ice: a thin curved stem with barbs swept toward its tip, getting shorter along it.
    const feather = (x: number, y: number, angle: number, len: number, bend: number, depth: number) => {
      let a = angle;
      const steps = Math.max(4, Math.round(len / 7));
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        const x2 = x + (Math.cos(a) * len) / steps;
        const y2 = y + (Math.sin(a) * len) / steps;
        strokePoly(ctx, [[x, y], [x2, y2]], `rgba(240,250,255,${((0.5 + depth * 0.12) * (1 - t * 0.8)).toFixed(2)})`, (0.8 + depth * 0.5) * (1 - t * 0.6), false);
        if (depth > 0) for (const side of [-1, 1]) feather(x2, y2, a + side * 0.85, len * 0.36 * (1 - t) + 3, bend * side, depth - 1);
        x = x2;
        y = y2;
        a += bend / steps;
      }
    };
    for (let i = 0; i < 74; i++) {
      // Start on the rim and grow roughly inward, longest in the corners.
      const t = ((i + rng.next()) / 74) * (1024 + 640) * 2;
      const [x, y] = t < 1024 ? [t, 0] : t < 1664 ? [1024, t - 1024] : t < 2688 ? [t - 1664, 640] : [0, t - 2688];
      const corner = Math.pow(Math.abs(x / 1024 - 0.5) + Math.abs(y / 640 - 0.5), 2);
      feather(x, y, Math.atan2(320 - y, 512 - x) + rng.range(-0.55, 0.55), rng.range(26, 62) + corner * 95, rng.range(-0.9, 0.9), 2);
    }
  });

  const icon = (key: string, draw: (ctx: Ctx) => void) =>
    canvasTexture(scene, key, 96, 96, (ctx) => {
      ctx.fillStyle = radial(ctx, 48, 40, 70, [[0, '#3b629f'], [1, '#14224a']]);
      ctx.fillRect(0, 0, 96, 96);
      draw(ctx);
    });

  icon('hud_iceShard', (ctx) => {
    ctx.save();
    ctx.translate(48, 48);
    ctx.rotate(-Math.PI / 4);
    ctx.strokeStyle = 'rgba(120,200,255,0.5)';
    ctx.lineWidth = 3;
    for (const y of [-12, 0, 12]) {
      ctx.beginPath();
      ctx.moveTo(-44, y);
      ctx.lineTo(-18 - Math.abs(y), y);
      ctx.stroke();
    }
    fillPoly(ctx, [[42, 0], [14, -14], [-22, -8], [-34, 0], [-22, 8], [14, 14]], '#1767c0');
    fillPoly(ctx, [[40, 0], [14, -11], [-20, -6], [-30, 0], [-20, 6], [14, 11]], linear(ctx, 0, -12, 0, 12, [[0, '#f2fdff'], [0.5, '#86d8ff'], [1, '#2c8fe6']]));
    fillPoly(ctx, [[38, 0], [14, -7], [-18, -2], [14, 1]], '#ffffff');
    ctx.restore();
  });

  icon('hud_frostNova', (ctx) => {
    ctx.fillStyle = radial(ctx, 48, 48, 44, [[0, 'rgba(160,225,255,0.7)'], [0.6, 'rgba(90,170,240,0.2)'], [0.86, 'rgba(190,236,255,0.8)'], [1, 'rgba(90,170,240,0)']]);
    ctx.fillRect(0, 0, 96, 96);
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(48, 48);
      ctx.rotate((i * Math.PI) / 3);
      strokePoly(ctx, [[0, 0], [0, -34]], '#eefbff', 4, false);
      strokePoly(ctx, [[-8, -28], [0, -19], [8, -28]], '#eefbff', 3, false);
      strokePoly(ctx, [[-6, -16], [0, -9], [6, -16]], '#bfe8ff', 2.5, false);
      ctx.restore();
    }
  });

  icon('hud_blizzard', (ctx) => {
    ctx.fillStyle = radial(ctx, 48, 78, 46, [[0, 'rgba(190,232,255,0.75)'], [1, 'rgba(120,190,255,0)']]);
    ctx.fillRect(0, 0, 96, 96);
    for (const [x, y, k] of [[30, 34, 1], [56, 22, 0.8], [70, 48, 1.1], [44, 60, 0.75]]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI * 0.64);
      ctx.scale(k, k);
      strokePoly(ctx, [[-34, 0], [-12, 0]], 'rgba(170,220,255,0.55)', 3, false);
      fillPoly(ctx, [[20, 0], [4, -7], [-14, -3], [-14, 3], [4, 7]], linear(ctx, 0, -7, 0, 7, [[0, '#f4fdff'], [0.5, '#8bd8ff'], [1, '#2f8fe0']]));
      ctx.restore();
    }
    for (const [x, y] of [[16, 16], [80, 18], [18, 62], [84, 74], [60, 80], [34, 84]]) ellipse(ctx, x, y, 2.6, 2.6, '#f2fbff');
  });

  icon('hud_shatter', (ctx) => {
    ctx.fillStyle = radial(ctx, 48, 48, 42, [[0, 'rgba(255,255,255,0.95)'], [0.35, 'rgba(150,215,255,0.5)'], [1, 'rgba(90,170,240,0)']]);
    ctx.fillRect(0, 0, 96, 96);
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.translate(48, 48);
      ctx.rotate((i * Math.PI) / 4 + (i % 2 ? 0.12 : -0.08));
      const r = i % 2 ? 40 : 34;
      fillPoly(ctx, [[13, -2], [22, -8], [r, -1], [24, 7]], linear(ctx, 0, -8, 0, 8, [[0, '#f6feff'], [0.5, '#8fdcff'], [1, '#2b86da']]));
      strokePoly(ctx, [[13, -2], [22, -8], [r, -1], [24, 7]], '#123a78', 1.5);
      ctx.restore();
    }
  });

  icon('hud_bag', (ctx) => {
    // A red sack with a gold cord
    ctx.beginPath();
    ctx.moveTo(36, 34);
    ctx.bezierCurveTo(8, 48, 10, 86, 34, 86);
    ctx.lineTo(62, 86);
    ctx.bezierCurveTo(86, 86, 88, 48, 60, 34);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, 12, 0, 84, 0, [[0, '#6b1421'], [0.6, '#cc3a48'], [1, '#86202e']]);
    ctx.fill();
    ctx.strokeStyle = '#10131f';
    ctx.lineWidth = 3;
    ctx.stroke();
    fillPoly(ctx, [[34, 32], [28, 12], [40, 18], [48, 9], [56, 18], [68, 12], [62, 32]], '#b22f3e');
    strokePoly(ctx, [[34, 32], [28, 12], [40, 18], [48, 9], [56, 18], [68, 12], [62, 32]], '#10131f', 3, false);
    strokePoly(ctx, [[32, 34], [64, 34]], '#f0c25a', 7, false);
    strokePoly(ctx, [[56, 36], [62, 54]], '#f0c25a', 4, false);
    ellipse(ctx, 62, 57, 5, 5, '#f0c25a');
    strokePoly(ctx, [[26, 58], [24, 72]], 'rgba(255,190,190,0.5)', 4, false);
  });

  canvasTexture(scene, 'hud_empty', 96, 96, (ctx) => {
    ctx.fillStyle = radial(ctx, 48, 40, 70, [[0, '#262c44'], [1, '#141829']]);
    ctx.fillRect(0, 0, 96, 96);
    // A padlock: nothing here yet
    ctx.strokeStyle = '#5d6488';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(48, 42, 12, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#5d6488';
    ctx.fillRect(30, 42, 36, 28);
    ellipse(ctx, 48, 55, 4, 5, '#1a1f33');
  });
}
