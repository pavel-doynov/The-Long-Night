import Phaser from 'phaser';
import { COMBAT_DEFS, CRYPT, TILE_DEFS, VILLAGE_MAP } from '../data';
import { generateLootTextures } from '../render/itemArt';
import { loadCryptArt, loadSpriteArt, prepareSpriteArt } from '../render/spriteArt';
import { generateTextures } from '../render/textures';
import { browserStorage, SaveStore } from '../save';
import { Session, type SessionData } from '../sim/session';
import { sceneFor } from './PlayScene';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    const { width: w, height: h } = this.scale;
    this.add.text(w / 2, h / 2 - 30, 'Lighting the lanterns…', { fontFamily: 'Georgia, serif', fontSize: '18px', color: '#b9c8e6' }).setOrigin(0.5);
    const bar = this.add.rectangle(w / 2 - 140, h / 2 + 6, 1, 4, 0xffc36a).setOrigin(0, 0.5);
    this.add.rectangle(w / 2, h / 2 + 6, 284, 10).setStrokeStyle(1, 0xb8924e);
    this.load.on('progress', (p: number) => bar.setSize(Math.max(1, 280 * p), 4));
    loadSpriteArt(this);
  }

  create(): void {
    prepareSpriteArt(this);
    // The crypt's art comes in behind the title screen and the village.
    void loadCryptArt(this);
    generateTextures(this);
    generateLootTextures(this);
    const data: SessionData = { defs: COMBAT_DEFS, village: VILLAGE_MAP, tiles: TILE_DEFS, crypt: CRYPT };
    this.registry.set('data', data);

    // ?seed=123 goes straight into that particular game, and leaves the saved one alone.
    const asked = Number(new URLSearchParams(window.location.search).get('seed') ?? NaN);
    const seeded = Number.isInteger(asked) && asked >= 0;
    const store = new SaveStore(seeded ? null : browserStorage());
    this.registry.set('save', store);
    // The last chance to save when the tab is closed, reloaded or left.
    window.addEventListener('pagehide', () => store.write());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) store.write();
    });

    if (seeded) {
      const session = new Session(asked, data);
      this.registry.set('session', session);
      this.scene.start(sceneFor(session.current));
    } else this.scene.start('Title');
  }
}
