import Phaser from 'phaser';
import { COMBAT_DEFS, CRYPT, TILE_DEFS, VILLAGE_MAP } from '../data';
import { generateLootTextures } from '../render/itemArt';
import { generateTextures } from '../render/textures';
import { Session } from '../sim/session';
import { sceneFor } from './PlayScene';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    generateTextures(this);
    generateLootTextures(this);
    // Every game is different, unless you ask for a particular one with ?seed=123.
    const asked = Number(new URLSearchParams(window.location.search).get('seed') ?? NaN);
    const seed = Number.isInteger(asked) && asked >= 0 ? asked : Math.floor(Math.random() * 1_000_000);
    const session = new Session(seed, { defs: COMBAT_DEFS, village: VILLAGE_MAP, tiles: TILE_DEFS, crypt: CRYPT });
    this.registry.set('session', session);
    this.scene.start(sceneFor(session.current));
  }
}
