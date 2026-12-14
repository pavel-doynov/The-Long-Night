import Phaser from 'phaser';
import { TILE_DEFS, VILLAGE_MAP } from '../data';
import { PointerMoveInput } from '../input/PointerMoveInput';
import { depthAt, worldToScreen } from '../render/iso';
import { blockKey, groundKey } from '../render/textures';
import { Rng } from '../sim/rng';
import { SIM_DT, World, type Actor } from '../sim/world';
import { loadMap, type LevelMap } from '../world/mapLoader';

/** Don't try to catch up more than this after a stall (tab in background etc.). */
const MAX_FRAME_TIME = 0.25;
/** Tiles of decorative forest drawn outside the playable map. */
const FOREST_MARGIN = 6;

export class OverworldScene extends Phaser.Scene {
  private map!: LevelMap;
  private world!: World;
  private player!: Actor;
  private playerSprite!: Phaser.GameObjects.Image;
  private playerShadow!: Phaser.GameObjects.Image;
  private moveInput!: PointerMoveInput;
  private accumulator = 0;
  private debugText?: Phaser.GameObjects.Text;

  constructor() {
    super('Overworld');
  }

  create(): void {
    this.accumulator = 0;
    this.map = loadMap(VILLAGE_MAP, TILE_DEFS);
    this.world = new World(this.map.grid, this.map.id.length * 7919 + VILLAGE_MAP.seed);
    const [sx, sy] = this.map.markers.spawn;
    this.player = this.world.addPlayer(sx, sy);

    this.cameras.main.setBackgroundColor('#070a12');
    this.buildMap();
    this.buildPlayer();
    this.buildSnowfall();

    const cam = this.cameras.main;
    const { width: w, height: h } = this.map;
    // Keep the camera inside the forest margin (a few tiles in from its outer edge).
    const m = FOREST_MARGIN - 2;
    const left = worldToScreen(-m, h + m).x;
    const right = worldToScreen(w + m, -m).x;
    const top = worldToScreen(-m, -m).y;
    const bottom = worldToScreen(w + m, h + m).y;
    cam.setBounds(left, top, right - left, bottom - top);
    cam.startFollow(this.playerSprite, false, 0.15, 0.15, 0, 24);

    this.moveInput = new PointerMoveInput(
      this,
      this.player.id,
      () => this.player,
      (cmd) => this.world.enqueue(cmd),
      (x, y) => this.showClickMarker(x, y),
    );

    if (import.meta.env.DEV) {
      this.debugText = this.add
        .text(8, 8, '', { fontFamily: 'monospace', fontSize: '12px', color: '#9fb4d8' })
        .setScrollFactor(0)
        .setDepth(1e7);
      this.input.keyboard?.on('keydown-F3', () => this.debugText?.setVisible(!this.debugText.visible));
      (window as unknown as { __tln: unknown }).__tln = { scene: this, world: this.world, player: this.player };
    }
  }

  update(time: number, delta: number): void {
    this.moveInput.update(time);

    this.accumulator += Math.min(delta / 1000, MAX_FRAME_TIME);
    while (this.accumulator >= SIM_DT) {
      this.world.step();
      this.accumulator -= SIM_DT;
    }
    const alpha = this.accumulator / SIM_DT;
    this.renderPlayer(alpha);

    if (this.debugText?.visible) {
      const p = this.moveInput.pointerWorld(this.input.activePointer);
      this.debugText.setText(
        `fps ${this.game.loop.actualFps.toFixed(0)}  tick ${this.world.tick}\n` +
          `player ${this.player.x.toFixed(2)}, ${this.player.y.toFixed(2)}\n` +
          `cursor tile ${Math.floor(p.x)}, ${Math.floor(p.y)}  (F3 hides)`,
      );
    }
  }

  /** Purely visual forest around the playable area, so the map edge never shows a void. */
  private buildForestMargin(): void {
    const { width: w, height: h } = this.map;
    const rng = new Rng(VILLAGE_MAP.seed ^ 0x5eed);
    for (let y = -FOREST_MARGIN; y < h + FOREST_MARGIN; y++) {
      for (let x = -FOREST_MARGIN; x < w + FOREST_MARGIN; x++) {
        const v = rng.int(0, 255);
        const hasTree = rng.chance(0.8);
        if (x >= 0 && y >= 0 && x < w && y < h) continue;
        const c = worldToScreen(x + 0.5, y + 0.5);
        this.add.image(c.x, c.y, groundKey('snow', v)).setDepth(0);
        if (hasTree) {
          this.add
            .image(c.x, c.y, `tree_${v & 1}`)
            .setOrigin(0.5, 104 / 110)
            .setScale(0.9 + (v % 5) * 0.06)
            .setFlipX((v & 2) !== 0)
            .setTint(0xb8c2d6)
            .setDepth(depthAt(x + 0.5, y + 0.5));
        }
      }
    }
  }

  private buildMap(): void {
    this.buildForestMargin();
    const { width: w, height: h, tiles, variant } = this.map;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const id = tiles[i];
        const def = TILE_DEFS[id];
        const v = variant[i];
        const c = worldToScreen(x + 0.5, y + 0.5);
        this.add.image(c.x, c.y, groundKey(id, v)).setDepth(0);

        const depth = depthAt(x + 0.5, y + 0.5);
        switch (def.prop) {
          case 'tree': {
            const s = 0.85 + (v % 7) * 0.05;
            this.add
              .image(c.x, c.y, `tree_${v & 1}`)
              .setOrigin(0.5, 104 / 110)
              .setScale(s)
              .setFlipX((v & 2) !== 0)
              .setDepth(depth);
            break;
          }
          case 'rock':
            this.add.image(c.x, c.y, 'rock').setOrigin(0.5, 22 / 28).setFlipX((v & 1) !== 0).setDepth(depth);
            break;
          case 'tomb':
            this.add.image(c.x, c.y, 'tomb').setOrigin(0.5, 31 / 34).setDepth(depth);
            break;
          case 'block': {
            const bh = def.block!.height;
            const key = blockKey(id, def.block!.windows ? v % 3 : 0);
            this.add.image(c.x, c.y, key).setOrigin(0.5, (16 + bh) / (32 + bh)).setDepth(depth);
            break;
          }
          case 'shrine':
            this.add.image(c.x, c.y, 'shrine_unlit').setOrigin(0.5, 78 / 80).setDepth(depth);
            break;
          case 'campfire':
            this.buildCampfire(c.x, c.y, depth);
            break;
        }
      }
    }
  }

  private buildCampfire(x: number, y: number, depth: number): void {
    const glow = this.add
      .image(x, y - 6, 'glow')
      .setTint(0xff8a3a)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(3.2, 2.2)
      .setAlpha(0.55)
      .setDepth(5);
    this.add.image(x, y, 'campfire').setOrigin(0.5, 18 / 28).setDepth(depth);
    const flame = this.add.image(x, y - 2, 'flame').setOrigin(0.5, 1).setDepth(depth + 0.1);
    this.tweens.add({ targets: flame, scaleY: { from: 0.85, to: 1.15 }, scaleX: { from: 1.05, to: 0.9 }, duration: 180, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.tweens.add({ targets: glow, alpha: { from: 0.45, to: 0.62 }, duration: 260, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  private buildPlayer(): void {
    const c = worldToScreen(this.player.x, this.player.y);
    this.playerShadow = this.add.image(c.x, c.y, 'shadow');
    this.playerSprite = this.add.image(c.x, c.y, 'witch').setOrigin(0.5, 67 / 72);
  }

  private renderPlayer(alpha: number): void {
    const a = this.player;
    const x = a.prevX + (a.x - a.prevX) * alpha;
    const y = a.prevY + (a.y - a.prevY) * alpha;
    const c = worldToScreen(x, y);
    const depth = depthAt(x, y);
    this.playerShadow.setPosition(c.x, c.y).setDepth(depth - 0.2);
    // Small walking bob so movement reads at a glance.
    const bob = a.moving ? Math.abs(Math.sin(this.time.now / 95)) * 2 : 0;
    this.playerSprite.setPosition(c.x, c.y - bob).setDepth(depth);
    // Screen-space horizontal direction is (dirX - dirY); face left or right.
    const sdx = a.dirX - a.dirY;
    if (Math.abs(sdx) > 0.05) this.playerSprite.setFlipX(sdx < 0);
  }

  private showClickMarker(x: number, y: number): void {
    const c = worldToScreen(x, y);
    const g = this.add.graphics({ x: c.x, y: c.y }).setDepth(5);
    g.lineStyle(2, 0x9fe3ff, 0.9);
    g.strokePoints(
      [
        { x: 0, y: -10 },
        { x: 20, y: 0 },
        { x: 0, y: 10 },
        { x: -20, y: 0 },
      ],
      true,
    );
    this.tweens.add({ targets: g, scale: 0.3, alpha: 0, duration: 380, ease: 'Quad.easeIn', onComplete: () => g.destroy() });
  }

  private buildSnowfall(): void {
    this.add
      .particles(0, 0, 'snowflake', {
        x: { min: -200, max: 2800 },
        y: -20,
        lifespan: 14000,
        speedY: { min: 22, max: 55 },
        speedX: { min: -22, max: 6 },
        scale: { min: 0.25, max: 0.9 },
        alpha: { min: 0.35, max: 0.85 },
        frequency: 45,
        quantity: 1,
      })
      .setScrollFactor(0)
      .setDepth(1e6);
  }
}
