import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { OverworldScene } from './scenes/OverworldScene';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#070a12',
  scale: {
    mode: Phaser.Scale.RESIZE,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  // Right click is a skill (Frost Nova), so keep the browser menu out of the way.
  disableContextMenu: true,
  render: { antialias: true },
  scene: [BootScene, OverworldScene],
});
