import Phaser from 'phaser';
import { soundOf } from '../audio/events';
import { sounds, type SoundName, type Space } from '../audio/Sounds';
import { COMBAT_DEFS } from '../data';
import { PlayerInput } from '../input/PlayerInput';
import { CombatFx } from '../render/CombatFx';
import { Culler } from '../render/Culler';
import { DEPTH } from '../render/depths';
import { DepthSorter, Occluders } from '../render/DepthSorter';
import { DropView, stackLabels } from '../render/DropView';
import { createFrameWarmer, EnemyView } from '../render/EnemyView';
import { ExitView } from '../render/ExitView';
import { worldToScreen } from '../render/iso';
import { LanternView } from '../render/LanternView';
import { LightLayer, type Light } from '../render/LightLayer';
import { LIGHT_HEIGHT, setAnchor } from '../render/textures';
import { artFor, toggleSpriteArt } from '../render/spriteArt';
import { WitchView, WORN } from '../render/WitchView';
import type { SaveStore } from '../save';
import type { Level, Session } from '../sim/session';
import { SIM_DT, type Actor, type Drop, type LevelTarget, type SimEvent, type World } from '../sim/world';
import type { HudData, HudScene } from './HudScene';

/** Sounds that stand in for another one at the same spot and moment: it isn't played as well. */
const COVERS: Partial<Record<SoundName, SoundName>> = { shardHit: 'thud' };
/** Don't try to catch up more than this after a stall (tab in background etc.). */
const MAX_FRAME_TIME = 0.25;
/** The camera centre stays this many tiles inside the map edge. */
const CAMERA_INSET = 7;
/** Time per frame spent preparing enemy art during the first seconds of play. */
const WARM_BUDGET_MS = 1.5;
const LEAVE_MS = 260;
/** How far outside an enemy a click still counts as on it, px. Wider once it's after you. */
const PICK_CALM = 8;
const PICK_FIGHT = 30;

/** How a kind of level looks overall. */
export interface Look {
  /** What an unlit spot looks like. */
  ambient: number;
  /** Beyond the edges of the level. */
  background: number;
  /** Reach (px, before gear), colour and strength of the light she carries. */
  light: { radius: number; color: number; intensity: number };
}

/**
 * Everything that's the same wherever you are: running the simulation, the player, enemies,
 * loot, spells, the camera, the HUD and moving between levels. Subclasses build the scenery.
 */
export abstract class PlayScene<L extends Level = Level> extends Phaser.Scene {
  protected session!: Session;
  private store!: SaveStore;
  protected level!: L;
  protected world!: World;
  protected player!: Actor;
  protected sorter!: DepthSorter;
  protected occluders!: Occluders;
  protected lighting!: LightLayer;
  protected fx!: CombatFx;
  protected hud!: HudScene;
  /** Lantern sprites by tile, placed with the scenery and then taken over by their views. */
  protected shrineSprites = new Map<string, Phaser.GameObjects.Image>();
  private witch!: WitchView;
  private controls!: PlayerInput;
  private enemyViews = new Map<number, EnemyView>();
  private lanternViews: LanternView[] = [];
  private exitViews: ExitView[] = [];
  private dropViews = new Map<number, DropView>();
  private warmFrames: ((budgetMs: number) => boolean) | null = null;
  private enemyBars!: Phaser.GameObjects.Graphics;
  private culler!: Culler;
  private playerLight!: Light;
  private footprints: Phaser.GameObjects.Image[] = [];
  private footprintIndex = 0;
  private puffs!: Phaser.GameObjects.Particles.ParticleEmitter;
  private leaving = false;
  private accumulator = 0;
  private lastX = 0;
  private lastY = 0;
  private camX = 0;
  private camY = 0;
  private lookX = 0;
  private lookY = 0;
  private viewShift = 0;
  private debugText?: Phaser.GameObjects.Text;
  private debugAt = 0;
  private wornVersion = -1;

  protected abstract readonly look: Look;
  /** What you hear when nothing happens. */
  protected abstract readonly ambience: SoundName;
  /** What the place does to sounds in it: its echo. */
  protected abstract readonly space: Space;
  /** Sounds from this frame's events, played together once all of them are known. */
  private heardNow: { name: SoundName; x: number; y: number; rate: number }[] = [];
  /** What her steps sound like. Several, so the same one is never heard twice in a row. */
  protected abstract readonly steps: readonly SoundName[];
  private lastStep = 0;
  /** Place everything that never moves. */
  protected abstract buildScenery(): void;
  /** Weather, dust and so on. */
  protected abstract buildAir(): void;
  protected abstract updateAir(dt: number, x: number, y: number): void;
  /** Kinds of enemy that can appear here. */
  protected abstract enemyTypes(): string[];
  /** How clearly a footprint shows at a spot, 0 for not at all. */
  protected abstract footprintAlpha(x: number, y: number): number;

  create(): void {
    this.session = this.registry.get('session') as Session;
    this.store = this.registry.get('save') as SaveStore;
    this.store.write();
    sounds.ambience(this.ambience);
    sounds.space(this.space);
    this.level = this.session.current as L;
    this.world = this.level.world;
    this.player = this.session.player;
    this.accumulator = 0;
    this.leaving = false;
    this.viewShift = 0;
    this.footprints = [];
    this.footprintIndex = 0;
    this.enemyViews = new Map();
    this.dropViews = new Map();
    this.shrineSprites = new Map();
    const t0 = performance.now();
    // Compare the rendered art with the drawn art: the same spot is built again in the other style.
    this.input.keyboard?.on('keydown-F2', () => {
      if (this.leaving) return;
      toggleSpriteArt();
      this.scene.restart();
    });

    this.cameras.main.setBackgroundColor(this.look.background);
    this.sorter = new DepthSorter();
    this.occluders = new Occluders();
    this.lighting = new LightLayer(this, this.look.ambient, DEPTH.lights);
    this.buildScenery();
    // Everything placed so far is scenery that never moves.
    this.culler = new Culler();
    for (const o of this.children.list) if (o instanceof Phaser.GameObjects.Image && o.type === 'Image') this.culler.add(o);
    this.buildPlayer();
    this.buildAir();

    const depthFor = (x: number, y: number) => this.sorter.depthFor(x, y);
    this.fx = new CombatFx(this, this.lighting, depthFor, DEPTH, DEPTH.fog - 2);
    this.lanternViews = [...this.world.lanterns.values()].map(
      (l) => new LanternView(this, l, this.shrineSprites.get(`${Math.floor(l.x)},${Math.floor(l.y)}`)!, this.lighting, { ground: DEPTH.groundFx, label: DEPTH.labels + 1 }),
    );
    this.exitViews = [...this.world.exits.values()].map((e) => new ExitView(this, e, this.lighting, DEPTH.labels + 1, DEPTH.groundFx));
    this.prepareEnemies();
    this.enemyBars = this.add.graphics().setDepth(DEPTH.bars);
    this.world.drainEvents();

    const hudData: HudData = {
      player: this.player,
      defs: COMBAT_DEFS,
      focus: () => this.controls.target ?? this.controls.hovered,
      boss: () => [...this.world.actors.values()].find((a) => a.boss && a.ai!.awake) ?? null,
      hoveredDrop: () => (this.controls.hoveredDrop?.kind === 'item' ? this.controls.hoveredDrop : null),
      lanterns: () => this.session.lanterns(),
      level: this.level,
      emit: (cmd) => this.world.enqueue(cmd),
    };
    this.scene.launch('Hud', hudData);
    this.hud = this.scene.get('Hud') as HudScene;
    this.events.once('shutdown', () => this.scene.stop('Hud'));

    this.controls = new PlayerInput(this, this.player, {
      pickEnemy: (x, y) => this.pickEnemy(x, y),
      pickDrop: (x, y) => this.pickDrop(x, y),
      pickPlace: (x, y) => this.lanternViews.find((v) => v.contains(x, y))?.lantern ?? this.exitViews.find((v) => v.contains(x, y))?.exit ?? null,
      overHud: (x, y) => this.leaving || (this.scene.isActive('Hud') && this.hud.covers(x, y)),
      emit: (cmd) => this.world.enqueue(cmd),
      onGroundClick: (x, y) => this.showClickMarker(x, y),
    });
    this.jumpToPlayer();

    if (import.meta.env.DEV) {
      this.debugAt = 0;
      this.debugText = this.add
        .text(8, 8, '', { fontFamily: 'monospace', fontSize: '12px', color: '#9fb4d8' })
        .setScrollFactor(0)
        .setDepth(DEPTH.debug);
      this.input.keyboard?.on('keydown-F3', () => this.debugText?.setVisible(!this.debugText.visible));
      const buildMs = Math.round(performance.now() - t0);
      (window as unknown as { __tln: unknown }).__tln = { scene: this, session: this.session, world: this.world, player: this.player, buildMs };
    }
  }

  update(time: number, delta: number): void {
    const dt = Math.min(delta / 1000, MAX_FRAME_TIME);
    this.controls.update(time);

    if (!this.leaving) {
      this.accumulator += dt;
      while (this.accumulator >= SIM_DT) {
        this.session.step(SIM_DT);
        this.accumulator -= SIM_DT;
      }
      for (const e of this.world.drainEvents()) {
        const to = this.session.handle(e);
        if (to) {
          this.leave(to);
          break;
        }
        this.onSimEvent(e);
      }
      this.playHeard();
    }
    this.store.tick(dt);
    const alpha = Math.min(1, this.accumulator / SIM_DT);

    const a = this.player;
    const x = a.prevX + (a.x - a.prevX) * alpha;
    const y = a.prevY + (a.y - a.prevY) * alpha;
    const travelled = Math.hypot(x - this.lastX, y - this.lastY);
    this.lastX = x;
    this.lastY = y;
    const s = worldToScreen(x, y);
    const depth = this.sorter.depthFor(x, y);
    this.witch.setGuarded(a.guard > 0);
    // What she wears shows on her
    const inv = a.inventory;
    if (inv && inv.version !== this.wornVersion) {
      this.wornVersion = inv.version;
      this.witch.wear(Object.fromEntries(WORN.map((slot) => [slot, inv.equipment[slot]?.base])));
    }
    this.witch.update(dt, s.x, s.y, depth, a.vel / a.speed, a.dirX, a.dirY, travelled);
    this.playerLight.x = x;
    this.playerLight.y = y;
    this.playerLight.radius = this.look.light.radius * (1 + a.stats.lightRadius / 100);
    this.updateDrops(dt);
    for (const v of this.lanternViews) v.update(dt, this.controls.hoveredPlace === v.lantern);
    for (const v of this.exitViews) v.update(dt, this.controls.hoveredPlace === v.exit);
    this.updateEnemies(dt, alpha);
    this.fx.updateShots(this.world.projectiles, alpha, dt);

    this.updateCamera(dt, x, y);
    const cam = this.cameras.main;
    this.culler.update(cam.scrollX, cam.scrollY, cam.width, cam.height);
    this.occluders.update(new Phaser.Geom.Rectangle(s.x - 12, s.y - 78, 24, 74), depth, dt);
    this.updateAir(dt, s.x, s.y - 40);
    this.lighting.render(time);

    // A few times a second is plenty, and redrawing text is slow.
    if (this.debugText?.visible && time - this.debugAt > 200) {
      this.debugAt = time;
      const p = this.controls.pointerWorld(this.input.activePointer);
      this.debugText.setText(
        `fps ${this.game.loop.actualFps.toFixed(0)}  ${this.level.key}  seed ${this.session.seed}\n` +
          `player ${a.x.toFixed(2)}, ${a.y.toFixed(2)}  speed ${a.vel.toFixed(2)}\n` +
          `cursor tile ${Math.floor(p.x)}, ${Math.floor(p.y)}  (F3 hides)`,
      );
    }
  }

  /** Fade out, move the player, and start the scene for wherever she is now. */
  private leave(to: LevelTarget): void {
    this.leaving = true;
    sounds.play(to.at === 'stairs' ? 'stairs' : 'travel');
    this.cameras.main.fadeOut(LEAVE_MS, 4, 6, 14);
    this.time.delayedCall(LEAVE_MS + 20, () => {
      this.session.go(to);
      const next = this.session.current;
      // Down the stairs before the crypt's art is in, she waits for it, rarely for long.
      const slow = this.time.delayedCall(250, () => this.hud.say('The way down is dark…', '#c9d4ec'));
      void artFor(next.kind).then(() => {
        slow.remove();
        this.scene.start(sceneFor(next));
      });
    });
  }

  /** Ease toward the player with a little lookahead in the direction of travel. */
  private updateCamera(dt: number, x: number, y: number): void {
    const a = this.player;
    // The lookahead swings round slowly, so quick changes of direction don't throw the view about.
    const look = (a.vel / a.speed) * 1.1;
    const kl = 1 - Math.exp(-dt * 2.2);
    this.lookX += (a.dirX * look - this.lookX) * kl;
    this.lookY += (a.dirY * look - this.lookY) * kl;
    const { width: w, height: h } = this.level.map;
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

  /** Cut straight to the player after she's been moved somewhere else. */
  private jumpToPlayer(): void {
    const c = worldToScreen(this.player.x, this.player.y);
    this.lastX = this.player.x;
    this.lastY = this.player.y;
    this.camX = c.x;
    this.camY = c.y;
    this.lookX = this.lookY = 0;
    this.cameras.main.centerOn(c.x, c.y - 30);
    this.cameras.main.fadeIn(420, 5, 8, 18);
  }

  /** Turn what happened in the simulation into things to see. */
  private onSimEvent(e: SimEvent): void {
    const view = 'actorId' in e ? this.enemyViews.get(e.actorId) : undefined;
    const heard = soundOf(e, this.player.id, view?.actor.type);
    if (heard) this.hear(heard.name, 'x' in e ? e : (view?.actor ?? this.player), heard.rate);
    if (e.type === 'lanternLit' || e.type === 'levelUp' || e.type === 'pickup' || e.type === 'bossDead') this.store.soon();
    switch (e.type) {
      case 'castStart': {
        const def = COMBAT_DEFS.skills[e.skill];
        this.witch.cast(def.kind === 'projectile' ? 'thrust' : 'raise', def.windup / e.speed, def.duration / e.speed);
        break;
      }
      case 'impact':
        this.fx.impact(e.kind, e.x, e.y);
        break;
      case 'nova':
        this.fx.nova(e.x, e.y, e.range, e.speed);
        break;
      case 'storm':
        this.fx.storm(e.x, e.y, e.radius, e.seconds);
        break;
      case 'shatter':
        this.fx.shatter(e.x, e.y, view?.art.middle ?? 24, e.radius);
        break;
      case 'levelUp':
        this.fx.levelUp(this.player.x, this.player.y);
        this.hud.onLevelUp(e.level, e.learned);
        break;
      case 'unknownSkill':
        this.hud.say(`You'll learn ${COMBAT_DEFS.skills[e.skill].name} at level ${COMBAT_DEFS.skills[e.skill].level}`, '#c9d4ec');
        break;
      case 'nothingFrozen':
        this.hud.onNotReady('shatter');
        this.hud.say('Nothing is frozen', '#a8dcff', 1.2);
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
          this.fx.number(s.x, s.y - (view ? view.top + 2 : 50), e.amount, false);
          this.fx.shake(0.1);
        }
        break;
      }
      case 'freeze':
        if (view) this.fx.freeze(view.actor.x, view.actor.y, view.art.middle);
        break;
      case 'windup':
        view?.onWindup(e.seconds);
        if (view && e.move) this.fx.telegraph(e.move, view.actor, e.seconds, COMBAT_DEFS.bishop, (x, y) => this.world.grid.isWalkablePoint(x, y));
        break;
      case 'strike':
        view?.onStrike();
        if (view && e.move === 'bash') this.fx.slam(view.actor.x + view.actor.dirX * 1.3, view.actor.y + view.actor.dirY * 1.3);
        break;
      case 'death':
        if (e.kind === 'player') {
          this.witch.setDead(true);
          this.fx.shake(0.6);
        } else if (view) {
          this.fx.burst(e.x, e.y, view.art.middle, view.actor.type);
          view.die((x, y) => this.world.grid.isWalkablePoint(x, y));
          this.enemyViews.delete(e.actorId);
        }
        break;
      case 'fuse':
        this.fx.fuse(e.x, e.y, e.radius, e.seconds);
        break;
      case 'blast':
        this.fx.blast(e.x, e.y, e.radius);
        break;
      case 'summon':
        this.fx.eruption(e.x, e.y);
        break;
      case 'bossWake':
        this.hud.announce(this.world.actors.get(e.actorId)!.name, '');
        this.fx.shake(0.7);
        break;
      case 'bossRage':
        this.hud.say('The Bishop burns with rage!', '#ff9a4a', 3);
        if (view) this.fx.blast(view.actor.x, view.actor.y, 3.2);
        break;
      case 'bossDead':
        this.fx.collapse(e.x, e.y);
        this.hud.announce('The Coal Bishop is ash', 'The church above falls silent');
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
        const l = this.world.lanterns.get(e.lanternId)!;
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
      case 'notReady':
        this.hud.onNotReady(e.skill);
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
        this.hud.say('Your bag is full\nOpen it (I) to drop the common items', '#ff9a8a');
        break;
      case 'alert':
      case 'unwrapStart':
      case 'leave':
      case 'rise':
        break; // only heard, or handled by the session
    }
  }

  /** Play a sound from a place in the world: quieter further off, and from the right side. */
  private hear(name: SoundName, at: { x: number; y: number }, rate = 1): void {
    this.heardNow.push({ name, x: at.x, y: at.y, rate });
  }

  /** Play what this frame's events sounded like, where they happened. */
  private playHeard(): void {
    const a = this.player;
    const heard = this.heardNow;
    this.heardNow = [];
    for (const h of heard) {
      // A sound that already says it: an ice shard's hit is the thud of the enemy it hit.
      const covered = Object.entries(COVERS).some(
        ([by, name]) => name === h.name && heard.some((o) => o.name === by && Math.hypot(o.x - h.x, o.y - h.y) < 1.5),
      );
      if (covered) continue;
      const side = (h.x - a.x - (h.y - a.y)) / 14;
      const d = Math.hypot(h.x - a.x, h.y - a.y);
      sounds.play(h.name, { pan: Phaser.Math.Clamp(side, -0.8, 0.8), gain: 1 / (1 + (d / 9) ** 2), rate: h.rate, distance: d });
    }
  }

  // -- Enemies ----------------------------------------------------------------------------------

  /** Forget art for enemies that don't live here, and start drawing it for those that do. */
  private prepareEnemies(): void {
    const types = this.enemyTypes();
    const keep = types.map((t) => `enemy_${t}_`);
    for (const key of this.textures.getTextureKeys()) {
      if (key.startsWith('enemy_') && !keep.some((k) => key.startsWith(k))) this.textures.remove(key);
    }
    this.warmFrames = createFrameWarmer(this, types);
  }

  private updateEnemies(dt: number, alpha: number): void {
    if (this.warmFrames?.(WARM_BUDGET_MS)) this.warmFrames = null;
    const bars = this.enemyBars.clear();
    for (const a of this.world.actors.values()) {
      if (a.kind !== 'enemy') continue;
      let view = this.enemyViews.get(a.id);
      if (!view) {
        view = new EnemyView(this, a, this.lighting);
        this.enemyViews.set(a.id, view);
      }
      view.setHovered(this.controls.hovered === a || this.controls.target === a);
      view.update(dt, alpha, (x, y) => this.sorter.depthFor(x, y));
      if (a.hp >= a.maxHp || a.boss) continue;
      const w = a.elite.length > 0 ? 50 : 34;
      const x = Math.round(view.x - w / 2);
      const y = Math.round(view.y - view.top - 4);
      bars.fillStyle(a.elite.length > 0 ? 0xc9973a : 0x080b14, 0.85).fillRect(x - 1, y - 1, w + 2, 6);
      bars.fillStyle(0x080b14, 1).fillRect(x, y, w, 4);
      bars.fillStyle(a.frozen > 0 ? 0x5fb4f2 : a.chill > 0 ? 0x7d6fd0 : 0xc9343a, 1).fillRect(x, y, (w * a.hp) / a.maxHp, 4);
    }
  }

  private pickEnemy(sx: number, sy: number): Actor | null {
    let best: Actor | null = null;
    let bestD = 1;
    for (const v of this.enemyViews.values()) {
      const fighting = v.actor.ai!.mode !== 'idle' && v.actor.ai!.mode !== 'return';
      const d = v.pickDistance(sx, sy, fighting ? PICK_FIGHT : PICK_CALM);
      if (d < bestD) {
        bestD = d;
        best = v.actor;
      }
    }
    return best;
  }

  // -- Loot -------------------------------------------------------------------------------------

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

  // -- The player -------------------------------------------------------------------------------

  private buildPlayer(): void {
    const c = worldToScreen(this.player.x, this.player.y);
    this.witch = new WitchView(this, c.x, c.y);
    this.witch.onStep = (side) => this.footstep(side);
    this.witch.setDead(this.player.dead);
    this.wornVersion = -1;
    this.playerLight = this.lighting.add({ x: this.player.x, y: this.player.y, z: 40, ...this.look.light }, true);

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
    this.lastStep = (this.lastStep + 1 + Math.floor(Math.random() * (this.steps.length - 1))) % this.steps.length;
    sounds.play(this.steps[this.lastStep], { rate: side < 0 ? 0.96 : 1.03 });
    const a = this.player;
    const strength = this.footprintAlpha(a.x, a.y);
    if (strength <= 0) return;
    const s = worldToScreen(this.lastX, this.lastY);
    const sdx = (a.dirX - a.dirY) * 32;
    const sdy = (a.dirX + a.dirY) * 16;
    const ang = Math.atan2(sdy, sdx);
    const px = -Math.sin(ang) * side * 3.5;
    const py = Math.cos(ang) * side * 3.5;
    const fp = this.footprints[this.footprintIndex];
    this.footprintIndex = (this.footprintIndex + 1) % this.footprints.length;
    this.tweens.killTweensOf(fp);
    fp.setPosition(s.x + px, s.y + py).setRotation(ang).setAlpha(strength);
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

  // -- Shared scenery ---------------------------------------------------------------------------

  /** Flames, embers and a warm glow. (sx, sy) is the base of the fire on screen. */
  protected buildFire(sx: number, sy: number, depth: number, size = 1): void {
    const flames = [
      { dx: 0, s: 1, a: 1, add: false },
      { dx: -5, s: 0.65, a: 0.9, add: false },
      { dx: 5, s: 0.7, a: 0.9, add: false },
      { dx: 0, s: 0.75, a: 0.8, add: true },
    ];
    flames.forEach((f, i) => {
      const scale = f.s * size;
      const img = setAnchor(this.add.image(sx + f.dx * size, sy, 'flame'), 'flame')
        .setScale(scale)
        .setAlpha(f.a)
        .setDepth(depth + 0.01 * (i + 1));
      if (f.add) img.setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: img,
        scaleY: { from: scale * 0.82, to: scale * 1.18 },
        scaleX: { from: scale * 1.06, to: scale * 0.9 },
        duration: 150 + i * 37 + Phaser.Math.Between(0, 30),
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    });
    this.add
      .particles(sx, sy - 13 * size, 'dot', {
        lifespan: { min: 900, max: 1700 },
        frequency: 110 / size,
        speedY: { min: -70, max: -28 },
        speedX: { min: -14, max: 14 },
        scale: { start: 0.9, end: 0.2 },
        alpha: { start: 1, end: 0 },
        tint: [0xffb050, 0xff7a2a, 0xffe08a],
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(depth + 0.1);
  }
}

/** Which scene shows a level. */
export function sceneFor(level: Level): string {
  return level.kind === 'village' ? 'Overworld' : 'Crypt';
}
