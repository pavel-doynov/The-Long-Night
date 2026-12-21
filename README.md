# The Long Night

A Christmas-folklore action RPG in the style of Diablo. See [HANDOFF.md](HANDOFF.md) for the design and the milestone plan.

## Run

```
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # typecheck + production build
npm run preview    # the production build, at http://localhost:4173/The-Long-Night/
```

## Publishing

The game is published on GitHub Pages by `.github/workflows/pages.yml`, which runs the tests, builds and deploys
on every push to `main` (it can also be started by hand from the Actions tab).

1. Push to `main`.
2. On GitHub, open Settings → Pages and set Source to **GitHub Actions** (only needed once).

The game is then at https://pavel-doynov.github.io/The-Long-Night/. Production builds use `/The-Long-Night/`
as their base path (set in `vite.config.ts`); `npm run dev` stays at `/`. GitHub Pages on a private repository
needs a paid plan (Pro, Team or Enterprise); on a free account the repository must be public.

## Controls

- **Left click on the ground**: walk there. Hold to keep walking toward the cursor.
- **Left click on an enemy**: attack it with Ice Shard, walking into range first. Hold to keep attacking.
- **Shift + left click**: attack toward the cursor without moving.
- **Right click**: Frost Nova.
- **1**: Blizzard where the cursor is (learned at level 2). **2**: Shatter, which blows up everything frozen in sight (level 3).
- **Left click on a present or item**: open it, or pick it up. Walking over a present opens it too, and coins are gathered by walking over them.
- **Left click on a lantern**: light it, or travel to another one you have lit.
- **Left click on stairs**: go up or down. The crypt entrance is the glowing hatch at the church door.
- **M**, or click the minimap: open or close the big map
- **Esc**: close a window, or open the menu (pauses the game; save and leave). Drag or click the sound bar to set the volume; click "Sound" to mute, and again to bring it back.
- **I**: open or close the bag. Click or drag items to move them, right click to wear or take off, drop them outside the window to leave them on the ground. The button under the bag drops all common items at her feet.
- **F3**: toggle the debug overlay (dev builds only).

The game saves by itself in the browser (one save, in `localStorage`), and the title screen offers to continue it.

Every game is laid out differently. Add `?seed=123` to the address to play a particular one again (the debug overlay shows the current seed). That skips the title screen and is never saved.

Most fight and loot sounds are recordings from Freesound, in `public/sounds/`; the rest are synthesised from recipes in `src/audio/recipes.ts`. To use a new recording, put the file in `public/sounds/`, add it to `SOUND_FILES` in `src/audio/Sounds.ts`, and give it a row in `public/sounds/CREDITS.md` (a test fails if one is missing; the title screen's Credits read that file). `tools/sounds/listen.html`, opened through the dev server, plays options side by side.

## Layout

```
src/
  sim/        deterministic simulation: World (fixed 60 Hz step, command queue), enemy AI,
              movement, chill and freeze, items, inventory, stats, warmth, lanterns, the boss,
              experience, places and saved games (Session), seeded Rng
  systems/    pure logic: Grid, A* pathfinding, line of sight
  world/      map loading from data, random crypt floors
  data/       JSON: tiles, maps, skills, enemies, player, items, affixes, loot, warmth, crypt, elites, bishop
  render/     isometric math, the rendered sprites (spriteArt) with art drawn in code as a fallback,
              buildings, ground painter, lighting, fog/snow, depth sorting, the witch and her gear,
              enemies, loot and spell effects
  audio/      recordings and synthesised sounds, each place's echo, and which event plays which
  input/      turns mouse and keys into sim commands
  ui/         inventory window, item tooltips, lantern travel list, minimap, menu
  scenes/     Phaser scenes (Boot, Title, Overworld and Crypt on a shared PlayScene, Hud)
  save.ts     writes the game to the browser every 10 s and when the tab closes
  credits.ts  the credits list, read from public/sounds/CREDITS.md
tools/sprites renders 3D models into the sprites in public/sprites: cast and monsters (characters),
              props, crypt, loot, items, houses (buildings) and title
tools/sounds  listen.html, for comparing recordings by ear
tests/        Vitest unit tests for the pure modules, and a bot that plays whole games to check the balance
```

F2 switches between the rendered sprites and the art drawn in code. To render them again, unpack the free
Quaternius packs (Modular Character Outfits - Fantasy, Universal Base Characters, Universal Animation Library,
Bestiary - Dungeon Monsters, Medieval Village MegaKit, Stylized Nature MegaKit, Fantasy Props MegaKit, Animal Pack
Vol. 2) and KayKit's Holiday Bits into `art-src/` (not in git), run
`node tools/sprites/serve.mjs`, open http://localhost:5180 and press a button
(or call `build('wolf')`, `build('village')`, `build('crypt')` and so on in the console). The witch's
gear is rendered one item at a time on top of her: `build('witch@helm_woolCap')` and so on, listed in `tools/sprites/gear.js`.

Nothing under `sim/`, `systems/` or `world/` imports Phaser, so it can be tested and (later) run on a co-op host.
