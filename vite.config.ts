import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173 },
  build: {
    // Phaser alone is ~1.2 MB minified; don't warn about it.
    chunkSizeWarningLimit: 2000,
  },
});
