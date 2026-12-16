import Phaser from 'phaser';
import { COMBAT_DEFS, CRYPT, TILE_DEFS, VILLAGE_MAP } from '../data';
import { generateLootTextures } from '../render/itemArt';
import { generateTextures } from '../render/textures';
import { browserStorage, SaveStore } from '../save';
import { Session, type SessionData } from '../sim/session';
import { sceneFor } from './PlayScene';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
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
