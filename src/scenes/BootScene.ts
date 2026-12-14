import Phaser from 'phaser';
import { TILE_DEFS } from '../data';
import { generateTextures } from '../render/textures';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    generateTextures(this, TILE_DEFS);
    this.scene.start('Overworld');
  }
}
