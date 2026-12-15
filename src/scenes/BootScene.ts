import Phaser from 'phaser';
import { generateLootTextures } from '../render/itemArt';
import { generateTextures } from '../render/textures';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    generateTextures(this);
    generateLootTextures(this);
    this.scene.start('Overworld');
  }
}
