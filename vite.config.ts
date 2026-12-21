import { defineConfig } from 'vite';

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the game from /The-Long-Night/; dev and tests stay at /. `vite preview` counts
  // as serving, but shows the build, so it needs the build's path too.
  base: command === 'build' || isPreview ? '/The-Long-Night/' : '/',
  server: { port: 5173 },
  build: {
    // Phaser alone is ~1.2 MB minified; don't warn about it.
    chunkSizeWarningLimit: 2000,
  },
}));
