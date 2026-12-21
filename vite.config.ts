import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

/** Which build this is, shown small on the title screen: the day, the commit, and "+" if there were changes not yet committed. */
function buildStamp(): string {
  const day = new Date().toISOString().slice(0, 10);
  try {
    const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const changed = execSync('git status --porcelain', { encoding: 'utf8' }).trim() ? '+' : '';
    return `${day} · ${commit}${changed}`;
  } catch {
    return day;
  }
}

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the game from /The-Long-Night/; dev and tests stay at /. `vite preview` counts
  // as serving, but shows the build, so it needs the build's path too.
  base: command === 'build' || isPreview ? '/The-Long-Night/' : '/',
  server: { port: 5173 },
  define: { __BUILD__: JSON.stringify(buildStamp()) },
  build: {
    // Phaser alone is ~1.2 MB minified; don't warn about it.
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      output: {
        // Phaser gets a file of its own, whose name only changes when Phaser does, so after a game
        // update returning players' browsers download just the game's own (much smaller) file again.
        codeSplitting: { groups: [{ name: 'phaser', test: /[\\/]node_modules[\\/]phaser[\\/]/ }] },
      },
    },
  },
}));
