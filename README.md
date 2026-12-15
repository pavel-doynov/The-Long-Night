# The Long Night

A Christmas-folklore action RPG in the style of Diablo. See [HANDOFF.md](HANDOFF.md) for the design and the milestone plan.

## Run

```
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # typecheck + production build
```

## Controls

- **Left click on the ground**: walk there. Hold to keep walking toward the cursor.
- **Left click on an enemy**: attack it with Ice Shard, walking into range first. Hold to keep attacking.
- **Shift + left click**: attack toward the cursor without moving.
- **Right click**: Frost Nova.
- **Left click on a present or item**: open it, or pick it up. Walking over a present opens it too, and coins are gathered by walking over them.
- **Left click on a lantern**: light it, or travel to another one you have lit.
- **Left click on stairs**: go up or down. The crypt entrance is the glowing hatch at the church door.
- **M**, or click the minimap: open or close the big map
- **I**: open or close the bag (Esc closes it). Click or drag items to move them, right click to wear or take off, drop them outside the window to leave them on the ground.
- **F3**: toggle the debug overlay (dev builds only).

Every game is laid out differently. Add `?seed=123` to the address to play a particular one again (the debug overlay shows the current seed).

## Layout

```
src/
  sim/        deterministic simulation: World (fixed 60 Hz step, command queue), enemy AI,
              movement, chill and freeze, items, inventory, stats, warmth, lanterns, the boss, levels (Session), seeded Rng
  systems/    pure logic: Grid, A* pathfinding, line of sight
  world/      map loading from data, random crypt floors
  data/       JSON: tiles, maps, skills, enemies, player, items, affixes, loot, warmth, crypt, elites, bishop
  render/     isometric math, canvas-drawn placeholder art, buildings, ground painter,
              lighting, fog/snow, depth sorting, the witch, enemies, loot and spell effects
  input/      turns mouse input into sim commands
  ui/         inventory window, item tooltips, lantern travel list
  scenes/     Phaser scenes (Boot, Overworld and Crypt on a shared PlayScene, Hud)
tests/        Vitest unit tests for the pure modules
```

Nothing under `sim/`, `systems/` or `world/` imports Phaser, so it can be tested and (later) run on a co-op host.
