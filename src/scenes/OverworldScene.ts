import Phaser from 'phaser';
import { COMBAT_DEFS, TILE_DEFS, VILLAGE_MAP } from '../data';
import { PlayerInput } from '../input/PlayerInput';
import { Atmosphere } from '../render/Atmosphere';
import { lerpColor } from '../render/canvas';
import { CombatFx } from '../render/CombatFx';
import { Culler } from '../render/Culler';
import { DepthSorter, Occluders } from '../render/DepthSorter';
import { DropView, stackLabels } from '../render/DropView';
import { createFrameWarmer, EnemyView } from '../render/EnemyView';
import { marginTreeAt, paintGround, VOID_COLOR } from '../render/GroundPainter';
import { depthAt, worldToScreen } from '../render/iso';
import { LanternView } from '../render/LanternView';
import { LightLayer, type Light } from '../render/LightLayer';
import { buildStructureArt } from '../render/structures';
import { LIGHT_HEIGHT, setAnchor, TREE_VARIANTS } from '../render/textures';
import { WitchView } from '../render/WitchView';
import { SIM_DT, World, type Actor, type Drop, type Lantern, type SimEvent } from '../sim/world';
import { loadMap, type LevelMap } from '../world/mapLoader';
import type { HudData, HudScene } from './HudScene';

/** Don't try to catch up more than this after a stall (tab in background etc.). */
const MAX_FRAME_TIME = 0.25;
/** Tiles of decorative forest drawn outside the playable map. */
const FOREST_MARGIN = 8;
/** The camera centre stays this many tiles inside the map edge. */
const CAMERA_INSET = 7;
/** Moonlight: what an unlit spot looks like. */
const AMBIENT = 0x6573a0;
/** Reach of the light she carries, px, before gear. */
const PLAYER_LIGHT = 130;
/** Time per frame spent preparing enemy art during the first seconds of play. */
const WARM_BUDGET_MS = 1.5;

const DEPTH = {
  ground: 0,
  footprint: 1,
  groundFx: 2,
  fog: 900_000,
  lights: 910_000,
  snow: 920_000,
  vignette: 930_000,
  bars: 940_000,
  text: 941_000,
  labels: 939_000,
  debug: 10_000_000,
};

export class OverworldScene extends Phaser.Scene {
  private map!: LevelMap;
  private world!: World;
  private player!: Actor;
  private witch!: WitchView;
  private controls!: PlayerInput;
  private fx!: CombatFx;
  private hud!: HudScene;
  private enemyViews = new Map<number, EnemyView>();
  /** Lantern sprites by tile, until their views take them over. */
  private shrineSprites = new Map<string, Phaser.GameObjects.Image>();
  private lanternViews: LanternView[] = [];
  private dropViews = new Map<number, DropView>();
  private warmFrames: ((budgetMs: number) => boolean) | null = null;
  private enemyBars!: Phaser.GameObjects.Graphics;
  private sorter!: DepthSorter;
  private occluders!: Occluders;
  private culler!: Culler;
  private lighting!: LightLayer;
  private atmosphere!: Atmosphere;
  private playerLight!: Light;
  private footprints: Phaser.GameObjects.Image[] = [];
  private footprintIndex = 0;
  private puffs!: Phaser.GameObjects.Particles.ParticleEmitter;
  private accumulator = 0;
  private lastX = 0;
  private lastY = 0;
  private camX = 0;
  private camY = 0;
  private lookX = 0;
  private viewShift = 0;
  private lookY = 0;
  private debugText?: Phaser.GameObjects.Text;
  private debugAt = 0;

  constructor() {
    super('Overworld');
  }

  create(): void {
    this.accumulator = 0;
    this.footprints = [];
    this.enemyViews = new Map();
    this.dropViews = new Map();
    this.shrineSprites = new Map();
    this.map = loadMap(VILLAGE_MAP, TILE_DEFS);
    this.world = new World(this.map.grid, VILLAGE_MAP.seed, {
      defs: COMBAT_DEFS,
      sight: this.map.sight,
      lanterns: this.map.markers.lanterns,
      outdoors: { campfires: this.map.markers.campfires, houses: this.map.structures.filter((s) => s.kind === 'house') },
    });
    const [sx, sy] = this.map.markers.spawn;
    this.player = this.world.addPlayer(sx, sy);
    this.world.addPacks(this.map.spawns);
    this.lastX = sx;
    this.lastY = sy;

    this.cameras.main.setBackgroundColor(VOID_COLOR);
    this.sorter = new DepthSorter();
    this.occluders = new Occluders();
    this.lighting = new LightLayer(this, AMBIENT, DEPTH.lights);

    const timings: Record<string, number> = {};
    const timed = (name: string, fn: () => void) => {
      const t0 = performance.now();
      fn();
      timings[name] = Math.round(performance.now() - t0);
    };
    timed('ground', () => paintGround(this, this.map, TILE_DEFS, FOREST_MARGIN));
    timed('structures', () => this.buildStructures());
    timed('props', () => this.buildTileProps());
    timed('margin', () => this.buildForestMargin());
    timed('decor', () => this.buildDecor());
    // Everything placed so far is scenery that never moves.
    this.culler = new Culler();
    for (const o of this.children.list) if (o instanceof Phaser.GameObjects.Image && o.type === 'Image') this.culler.add(o);
    timed('player', () => this.buildPlayer());
    timed('atmosphere', () => (this.atmosphere = new Atmosphere(this, this.map.width, this.map.height, DEPTH)));

    const c = worldToScreen(sx, sy);
    this.camX = c.x;
    this.camY = c.y;
    this.lookX = this.lookY = 0;
    this.cameras.main.centerOn(c.x, c.y - 30);

    const depthFor = (x: number, y: number) => this.sorter.depthFor(x, y);
    this.fx = new CombatFx(this, this.lighting, depthFor, DEPTH, DEPTH.fog - 2);
    this.lanternViews = [...this.world.lanterns.values()].map(
      (l) => new LanternView(this, l, this.shrineSprites.get(`${Math.floor(l.x)},${Math.floor(l.y)}`)!, this.lighting, { ground: DEPTH.groundFx, label: DEPTH.labels + 1 }),
    );
    this.warmFrames = createFrameWarmer(this, [...new Set(this.map.spawns.map((s) => s.enemy))]);
    this.enemyBars = this.add.graphics().setDepth(DEPTH.bars);

    const hudData: HudData = {
      player: this.player,
      defs: COMBAT_DEFS,
      focus: () => this.controls.target ?? this.controls.hovered,
      hoveredDrop: () => (this.controls.hoveredDrop?.kind === 'item' ? this.controls.hoveredDrop : null),
      lanterns: this.world.lanterns,
      emit: (cmd) => this.world.enqueue(cmd),
    };
    this.scene.launch('Hud', hudData);
    this.hud = this.scene.get('Hud') as HudScene;
    this.events.once('shutdown', () => this.scene.stop('Hud'));

    this.controls = new PlayerInput(this, this.player, {
      pickEnemy: (x, y) => this.pickEnemy(x, y),
      pickDrop: (x, y) => this.pickDrop(x, y),
      pickLantern: (x, y) => this.lanternViews.find((v) => v.contains(x, y))?.lantern ?? null,
      overHud: (x, y) => this.scene.isActive('Hud') && this.hud.covers(x, y),
      emit: (cmd) => this.world.enqueue(cmd),
      onGroundClick: (x, y) => this.showClickMarker(x, y),
    });

    if (import.meta.env.DEV) {
      this.debugText = this.add
        .text(8, 8, '', { fontFamily: 'monospace', fontSize: '12px', color: '#9fb4d8' })
        .setScrollFactor(0)
        .setDepth(DEPTH.debug);
      this.input.keyboard?.on('keydown-F3', () => this.debugText?.setVisible(!this.debugText.visible));
      (window as unknown as { __tln: unknown }).__tln = { scene: this, world: this.world, player: this.player, timings };
    }
  }

  update(time: number, delta: number): void {
    const dt = Math.min(delta / 1000, MAX_FRAME_TIME);
    this.controls.update(time);

    this.accumulator += dt;
    while (this.accumulator >= SIM_DT) {
      this.world.step();
      this.accumulator -= SIM_DT;
    }
    for (const e of this.world.drainEvents()) this.onSimEvent(e);
    const alpha = this.accumulator / SIM_DT;

    const a = this.player;
    const x = a.prevX + (a.x - a.prevX) * alpha;
    const y = a.prevY + (a.y - a.prevY) * alpha;
    const travelled = Math.hypot(x - this.lastX, y - this.lastY);
    this.lastX = x;
    this.lastY = y;
    const s = worldToScreen(x, y);
    const depth = this.sorter.depthFor(x, y);
    this.witch.setGuarded(a.guard > 0);
    this.witch.update(dt, s.x, s.y, depth, a.vel / a.speed, a.dirX, a.dirY, travelled);
    this.playerLight.x = x;
    this.playerLight.y = y;
    this.playerLight.radius = PLAYER_LIGHT * (1 + a.stats.lightRadius / 100);
    this.updateDrops(dt);
    for (const v of this.lanternViews) v.update(dt, this.controls.hoveredLantern === v.lantern);
    this.updateEnemies(dt, alpha);
    this.fx.updateShards(this.world.projectiles, alpha);

    this.updateCamera(dt, x, y);
    const cam = this.cameras.main;
    this.culler.update(cam.scrollX, cam.scrollY, cam.width, cam.height);
    this.occluders.update(new Phaser.Geom.Rectangle(s.x - 12, s.y - 78, 24, 74), depth, dt);
    this.atmosphere.update(dt, s.x, s.y - 40);
    this.lighting.render(time);

    // A few times a second is plenty, and redrawing text is slow.
    if (this.debugText?.visible && time - this.debugAt > 200) {
      this.debugAt = time;
      const p = this.controls.pointerWorld(this.input.activePointer);
      this.debugText.setText(
        `fps ${this.game.loop.actualFps.toFixed(0)}  tick ${this.world.tick}  objects ${this.children.length}\n` +
          `player ${a.x.toFixed(2)}, ${a.y.toFixed(2)}  speed ${a.vel.toFixed(2)}\n` +
          `cursor tile ${Math.floor(p.x)}, ${Math.floor(p.y)}  (F3 hides)`,
      );
    }
  }

  /** Ease toward the player with a little lookahead in the direction of travel. */
  private updateCamera(dt: number, x: number, y: number): void {
    const a = this.player;
    // The lookahead swings round slowly, so quick changes of direction don't throw the view about.
    const look = (a.vel / a.speed) * 1.1;
    const kl = 1 - Math.exp(-dt * 2.2);
    this.lookX += (a.dirX * look - this.lookX) * kl;
    this.lookY += (a.dirY * look - this.lookY) * kl;
    const { width: w, height: h } = this.map;
    const tx = Phaser.Math.Clamp(x + this.lookX, CAMERA_INSET, w - CAMERA_INSET);
    const ty = Phaser.Math.Clamp(y + this.lookY, CAMERA_INSET, h - CAMERA_INSET);
    const t = worldToScreen(tx, ty);
    const k = 1 - Math.exp(-dt * 5);
    this.camX += (t.x - this.camX) * k;
    this.camY += (t.y - this.camY) * k;
    this.viewShift += (this.hud.viewShift - this.viewShift) * (1 - Math.exp(-dt * 9));
    const shake = this.fx.shakeOffset(dt);
    this.cameras.main.centerOn(this.camX + this.viewShift + shake.x, this.camY - 30 + shake.y);
  }

  /** Turn what happened in the simulation into things to see. */
  private onSimEvent(e: SimEvent): void {
    const view = 'actorId' in e ? this.enemyViews.get(e.actorId) : undefined;
    switch (e.type) {
      case 'castStart': {
        const def = COMBAT_DEFS.skills[e.skill];
        this.witch.cast(def.kind === 'nova' ? 'raise' : 'thrust', def.windup / e.speed, def.duration / e.speed);
        break;
      }
      case 'shardHit':
        this.fx.shardHit(e.x, e.y);
        break;
      case 'nova':
        this.fx.nova(e.x, e.y, e.range, e.speed);
        break;
      case 'hit': {
        const s = worldToScreen(e.x, e.y);
        if (e.actorId === this.player.id) {
          this.fx.number(s.x, s.y - 100, e.amount, true);
          this.fx.shake(0.25 + e.amount / 60);
          this.witch.flinch();
          this.hud.onPlayerHurt(e.amount / this.player.maxHp);
        } else {
          view?.onHit();
          this.fx.number(s.x, s.y - (view ? view.art.middle * 2 + 8 : 50), e.amount, false);
          this.fx.shake(0.1);
        }
        break;
      }
      case 'freeze':
        if (view) this.fx.freeze(view.actor.x, view.actor.y, view.art.middle);
        break;
      case 'windup':
        view?.onWindup(e.seconds);
        break;
      case 'strike':
        view?.onStrike();
        break;
      case 'death':
        if (e.kind === 'player') {
          this.witch.setDead(true);
          this.fx.shake(0.6);
        } else if (view) {
          this.fx.burst(e.x, e.y, view.art.middle, view.actor.type === 'snowman');
          view.die();
          this.enemyViews.delete(e.actorId);
        }
        break;
      case 'respawn':
        this.witch.setDead(false);
        this.jumpToPlayer();
        break;
      case 'travel':
        this.jumpToPlayer();
        this.fx.ignite(this.player.x, this.player.y, 30, 2.5);
        this.hud.say(this.world.lanterns.get(e.lanternId)!.name, '#ffe2a0');
        break;
      case 'lanternLit': {
        const l: Lantern = this.world.lanterns.get(e.lanternId)!;
        this.fx.ignite(l.x, l.y, LIGHT_HEIGHT.shrine, 6);
        this.hud.onLanternLit(l);
        break;
      }
      case 'lanternUse':
        this.hud.openLanterns(e.lanternId);
        break;
      case 'frostbite': {
        const s = worldToScreen(this.player.x, this.player.y);
        this.fx.label(s.x, s.y - 100, String(e.amount), '#8fd4ff', 19);
        this.hud.onFrostbite();
        break;
      }
      case 'noMana':
        this.hud.onNoMana();
        break;
      case 'unwrapped':
        this.fx.unwrap(e.x, e.y, e.rarity);
        break;
      case 'coins': {
        const s = worldToScreen(e.x, e.y);
        this.fx.label(s.x, s.y - 26, `+${e.amount}`, '#ffd877', 16);
        break;
      }
      case 'pickup':
        this.hud.onPickup(e.item);
        break;
      case 'bagFull':
        this.hud.say('Your bag is full', '#ff9a8a');
        break;
      case 'alert':
      case 'unwrapStart':
        break; // sounds, in M1.7
    }
  }

  private updateEnemies(dt: number, alpha: number): void {
    if (this.warmFrames?.(WARM_BUDGET_MS)) this.warmFrames = null;
    const bars = this.enemyBars.clear();
    for (const a of this.world.actors.values()) {
      if (a.kind !== 'enemy') continue;
      let view = this.enemyViews.get(a.id);
      if (!view) {
        view = new EnemyView(this, a);
        this.enemyViews.set(a.id, view);
      }
      view.setHovered(this.controls.hovered === a || this.controls.target === a);
      view.update(dt, alpha, (x, y) => this.sorter.depthFor(x, y));
      if (a.hp >= a.maxHp) continue;
      const w = 34;
      const x = Math.round(view.x - w / 2);
      const y = Math.round(view.y - view.art.middle * 2 - 14);
      bars.fillStyle(0x080b14, 0.85).fillRect(x - 1, y - 1, w + 2, 6);
      bars.fillStyle(a.frozen > 0 ? 0x5fb4f2 : a.chill > 0 ? 0x7d6fd0 : 0xc9343a, 1).fillRect(x, y, (w * a.hp) / a.maxHp, 4);
    }
  }

  /** Cut straight to the player after she's been moved somewhere else. */
  private jumpToPlayer(): void {
    const c = worldToScreen(this.player.x, this.player.y);
    this.lastX = this.player.x;
    this.lastY = this.player.y;
    this.camX = c.x;
    this.camY = c.y;
    this.lookX = this.lookY = 0;
    this.cameras.main.fadeIn(420, 5, 8, 18);
  }

  private updateDrops(dt: number): void {
    const { drops } = this.world;
    for (const d of drops.values()) {
      let view = this.dropViews.get(d.id);
      if (!view) {
        view = new DropView(this, d, COMBAT_DEFS.loot, this.lighting, DEPTH.labels);
        this.dropViews.set(d.id, view);
      }
      view.update(dt, this.controls.hoveredDrop === d, (x, y) => this.sorter.depthFor(x, y));
    }
    for (const [id, view] of this.dropViews) {
      if (drops.has(id)) continue;
      view.destroy();
      this.dropViews.delete(id);
    }
    stackLabels([...this.dropViews.values()].map((v) => v.label));
  }

  private pickDrop(sx: number, sy: number): Drop | null {
    let best: DropView | null = null;
    for (const v of this.dropViews.values()) if (v.contains(sx, sy) && (!best || v.y > best.y)) best = v;
    return best?.drop ?? null;
  }

  private pickEnemy(sx: number, sy: number): Actor | null {
    let best: Actor | null = null;
    let bestD = 1;
    for (const v of this.enemyViews.values()) {
      const d = v.pickDistance(sx, sy);
      if (d < bestD) {
        bestD = d;
        best = v.actor;
      }
    }
    return best;
  }

  private buildStructures(): void {
    this.map.structures.forEach((s, i) => {
      const art = buildStructureArt(this, s, i);
      const p = worldToScreen(s.x, s.y);
      const depth = this.sorter.addStructure(s);
      const img = this.add.image(p.x, p.y, art.key).setOrigin(art.originX, art.originY).setDepth(depth);
      this.occluders.add(img, 0.05);
      for (const l of art.lights) {
        this.lighting.add({ ...l });
        if (l.z > 0) {
          // A little bloom on each lit window.
          const g = worldToScreen(l.x, l.y);
          this.add
            .image(g.x, g.y - l.z, 'light')
            .setTint(l.color)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setScale(0.14, 0.18)
            .setAlpha(0.55)
            .setDepth(depth + 0.02);
        }
      }
      if (art.chimney) {
        const c = worldToScreen(art.chimney.x, art.chimney.y);
        this.add
          .particles(c.x, c.y - art.chimney.z, 'puff', {
            lifespan: { min: 4000, max: 6500 },
            frequency: 260,
            speedY: { min: -26, max: -14 },
            speedX: { min: 2, max: 12 },
            scale: { start: 0.35, end: 1.8 },
            alpha: { start: 0.28, end: 0 },
            tint: 0x8790a6,
          })
          .setDepth(DEPTH.fog - 1);
      }
    });
  }

  private buildTileProps(): void {
    const { width: w, height: h, tiles, variant } = this.map;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const def = TILE_DEFS[tiles[i]];
        if (!def.prop) continue;
        const v = variant[i];
        const c = worldToScreen(x + 0.5, y + 0.5);
        const depth = this.sorter.depthFor(x + 0.5, y + 0.5);
        const add = (key: string, anchor = key) => setAnchor(this.add.image(c.x, c.y, key), anchor).setDepth(depth);

        switch (def.prop) {
          case 'tree': {
            const k = v % 10 === 0 ? TREE_VARIANTS - 1 : v % (TREE_VARIANTS - 1);
            const img = add(`tree_${k}`, 'tree')
              .setScale(0.85 + (v % 7) * 0.04)
              .setFlipX((v & 32) !== 0);
            this.occluders.add(img);
            break;
          }
          case 'rock':
          case 'tomb':
          case 'crate':
          case 'barrel':
            add(def.prop).setFlipX((v & 1) !== 0);
            break;
          case 'well':
          case 'stall':
            this.occluders.add(add(def.prop), 0.1);
            break;
          case 'lamp': {
            this.occluders.add(add('lamp'), 0.3);
            const l = { x: x + 0.5, y: y + 0.5, z: LIGHT_HEIGHT.lamp };
            this.lighting.add({ ...l, color: 0xffdca6, radius: 180, intensity: 0.95, flicker: true });
            this.add
              .image(c.x, c.y - l.z, 'light')
              .setTint(0xffd590)
              .setBlendMode(Phaser.BlendModes.ADD)
              .setScale(0.22)
              .setAlpha(0.6)
              .setDepth(depth + 0.01);
            break;
          }
          case 'shrine': {
            const img = add('shrine_unlit');
            this.shrineSprites.set(`${x},${y}`, img);
            this.occluders.add(img, 0.3);
            break;
          }
          case 'campfire':
            this.buildCampfire(c.x, c.y, x + 0.5, y + 0.5, depth);
            break;
          case 'bridge':
            add('bridge').setDepth(DEPTH.footprint);
            break;
          case 'crypt':
            add('crypt').setDepth(DEPTH.footprint);
            this.lighting.add({ x: x + 0.5, y: y + 0.5, z: 0, color: 0xff4a20, radius: 80, intensity: 0.75, flicker: true });
            break;
        }
      }
    }
  }

  private buildCampfire(sx: number, sy: number, wx: number, wy: number, depth: number): void {
    this.add
      .image(sx, sy - 4, 'light')
      .setTint(0xff7a2a)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(1.5, 0.95)
      .setAlpha(0.3)
      .setDepth(DEPTH.groundFx);
    setAnchor(this.add.image(sx, sy, 'campfire'), 'campfire').setDepth(depth);
    const flames = [
      { dx: 0, s: 1, a: 1, add: false },
      { dx: -5, s: 0.65, a: 0.9, add: false },
      { dx: 5, s: 0.7, a: 0.9, add: false },
      { dx: 0, s: 0.75, a: 0.8, add: true },
    ];
    flames.forEach((f, i) => {
      const img = setAnchor(this.add.image(sx + f.dx, sy - 1, 'flame'), 'flame')
        .setScale(f.s)
        .setAlpha(f.a)
        .setDepth(depth + 0.01 * (i + 1));
      if (f.add) img.setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: img,
        scaleY: { from: f.s * 0.82, to: f.s * 1.18 },
        scaleX: { from: f.s * 1.06, to: f.s * 0.9 },
        duration: 150 + i * 37,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    });
    this.add
      .particles(sx, sy - 14, 'dot', {
        lifespan: { min: 900, max: 1700 },
        frequency: 110,
        speedY: { min: -70, max: -28 },
        speedX: { min: -14, max: 14 },
        scale: { start: 0.9, end: 0.2 },
        alpha: { start: 1, end: 0 },
        tint: [0xffb050, 0xff7a2a, 0xffe08a],
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(depth + 0.1);
    this.lighting.add({ x: wx, y: wy, z: LIGHT_HEIGHT.campfire, color: 0xffb878, radius: 320, intensity: 1, flicker: true });
  }

  /** Dense dark forest beyond the playable edge, fading into the night. */
  private buildForestMargin(): void {
    const { width: w, height: h } = this.map;
    for (let y = -FOREST_MARGIN; y < h + FOREST_MARGIN; y++) {
      for (let x = -FOREST_MARGIN; x < w + FOREST_MARGIN; x++) {
        if (x >= 0 && y >= 0 && x < w && y < h) continue;
        if (!marginTreeAt(this.map, x, y)) continue;
        const out = Math.max(-x, -y, x - (w - 1), y - (h - 1));
        const f = Math.min(1, out / FOREST_MARGIN);
        const v = Math.floor((((x * 73856093) ^ (y * 19349663)) >>> 0) % 997);
        const c = worldToScreen(x + 0.5, y + 0.5);
        const img = setAnchor(this.add.image(c.x, c.y, `tree_${v % (TREE_VARIANTS - 1)}`), 'tree')
          .setScale(0.9 + (v % 6) * 0.05)
          .setFlipX((v & 1) !== 0)
          .setTint(lerpColor(0xffffff, VOID_COLOR, Math.pow(f, 0.7) * 0.9))
          .setDepth(depthAt(x + 0.5, y + 0.5));
        if (out <= 3) this.occluders.add(img);
      }
    }
  }

  private buildDecor(): void {
    for (const d of this.map.decor) {
      const c = worldToScreen(d.x, d.y);
      setAnchor(this.add.image(c.x, c.y, d.kind), d.kind)
        .setFlipX((d.variant & 1) !== 0)
        .setScale(0.8 + (d.variant % 5) * 0.08)
        .setDepth(this.sorter.depthFor(d.x, d.y));
    }
  }

  private buildPlayer(): void {
    const c = worldToScreen(this.player.x, this.player.y);
    this.witch = new WitchView(this, c.x, c.y);
    this.witch.onStep = (side) => this.footstep(side);
    this.playerLight = this.lighting.add({ x: this.player.x, y: this.player.y, z: 40, color: 0xb4d2ff, radius: PLAYER_LIGHT, intensity: 0.6 }, true);

    for (let i = 0; i < 90; i++) {
      this.footprints.push(this.add.image(0, 0, 'footprint').setTint(0x56627e).setAlpha(0).setDepth(DEPTH.footprint));
    }
    this.puffs = this.add
      .particles(0, 0, 'puff', {
        emitting: false,
        lifespan: { min: 350, max: 650 },
        speed: { min: 8, max: 24 },
        angle: { min: 200, max: 340 },
        scale: { start: 0.18, end: 0.5 },
        alpha: { start: 0.5, end: 0 },
        tint: 0xe6eef8,
      })
      .setDepth(DEPTH.groundFx);
  }

  private footstep(side: -1 | 1): void {
    const a = this.player;
    const tile = this.map.tiles[Math.floor(a.y) * this.map.width + Math.floor(a.x)];
    if (tile === 'bridge' || tile === 'ice') return;
    const s = worldToScreen(this.lastX, this.lastY);
    const sdx = (a.dirX - a.dirY) * 32;
    const sdy = (a.dirX + a.dirY) * 16;
    const ang = Math.atan2(sdy, sdx);
    const px = -Math.sin(ang) * side * 3.5;
    const py = Math.cos(ang) * side * 3.5;
    const fp = this.footprints[this.footprintIndex];
    this.footprintIndex = (this.footprintIndex + 1) % this.footprints.length;
    this.tweens.killTweensOf(fp);
    fp.setPosition(s.x + px, s.y + py).setRotation(ang).setAlpha(tile === 'snow' || tile === 'field' ? 0.55 : 0.3);
    this.tweens.add({ targets: fp, alpha: 0, delay: 4000, duration: 9000 });
    this.puffs.explode(3, s.x + px, s.y + py);
  }

  private showClickMarker(x: number, y: number): void {
    const c = worldToScreen(x, y);
    [0, 90].forEach((delay) => {
      const ring = this.add
        .image(c.x, c.y, 'ring')
        .setTint(0x9fe3ff)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setScale(0.35)
        .setAlpha(0)
        .setDepth(DEPTH.groundFx);
      this.tweens.add({
        targets: ring,
        delay,
        scale: { from: 0.35, to: 0.75 },
        alpha: { from: 0.9, to: 0 },
        duration: 420,
        ease: 'Cubic.easeOut',
        onComplete: () => ring.destroy(),
      });
    });
  }
}
