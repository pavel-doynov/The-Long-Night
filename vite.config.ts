import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  // GitHub Pages serves the game from /The-Long-Night/; dev and tests stay at /.
  base: command === 'build' ? '/The-Long-Night/' : '/',
  server: { port: 5173 },
  build: {
    // Phaser alone is ~1.2 MB minified; don't warn about it.
    chunkSizeWarningLimit: 2000,
  },
}));
