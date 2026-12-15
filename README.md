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

- **Left click**: walk there. **Hold left click**: keep walking toward the cursor.
- **F3**: toggle the debug overlay (dev builds only).

## Layout

```
src/
  sim/        deterministic simulation: World (fixed 60 Hz step, command queue), seeded Rng
  systems/    pure logic: Grid, A* pathfinding, line of sight
  world/      map loading from data
  data/       JSON: tile definitions, handcrafted maps
  render/     isometric math, canvas-drawn placeholder art, buildings, ground painter,
              lighting, fog/snow, depth sorting, the witch's animation
  input/      turns mouse input into sim commands
  scenes/     Phaser scenes (Boot, Overworld)
tests/        Vitest unit tests for the pure modules
```

Nothing under `sim/`, `systems/` or `world/` imports Phaser, so it can be tested and (later) run on a co-op host.
