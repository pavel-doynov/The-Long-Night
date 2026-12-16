import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { CryptScene } from './scenes/CryptScene';
import { HudScene } from './scenes/HudScene';
import { OverworldScene } from './scenes/OverworldScene';
import { TitleScene } from './scenes/TitleScene';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#0b101c',
  scale: {
    mode: Phaser.Scale.RESIZE,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  // Right click is a skill (Frost Nova), so keep the browser menu out of the way.
  disableContextMenu: true,
  // On laptops with two graphics chips, ask for the fast one.
  render: { antialias: true, powerPreference: 'high-performance' },
  // Sounds are made and played by src/audio.
  audio: { noAudio: true },
  scene: [BootScene, TitleScene, OverworldScene, CryptScene, HudScene],
});

// Phaser polls for size changes and can miss one (seen when the window shrinks), leaving the
// canvas at its old size. Watch the container directly instead.
const container = document.getElementById('game')!;
new ResizeObserver(() => {
  if (!game.isBooted) return;
  game.scale.getParentBounds();
  game.scale.refresh();
}).observe(container);

if (import.meta.env.DEV) {
  // For debugging from the console (and automated checks).
  (window as unknown as { __game: Phaser.Game }).__game = game;
}
