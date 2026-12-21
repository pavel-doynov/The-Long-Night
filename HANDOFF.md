# The Long Night: Project Handoff

> A Christmas-themed action RPG in the style of Diablo. This document is the design brief and the build plan. Read all of it before writing code.

---

## 0. First steps for Claude Code

1. **Confirm the tech stack with the user before scaffolding anything.** The default proposal is in section 7. If the user prefers another engine (Godot, Unity and so on), adapt the architecture and milestones to it and keep the design the same.
2. Confirm the scope: we are building the **Milestone 1 vertical slice** (section 8), not the full game.
3. Make a short plan, get a yes, then build milestone by milestone. Keep the game runnable after every milestone.
4. Keep this file in the repo root and update section 10 (Decisions log) when decisions change.

---

## 1. Pitch

For centuries Saint Nicholas kept **Krampus** chained in catacombs deep beneath his North Pole workshop. Each Christmas Eve the light of the holiday renewed the seal. This year the workshop's master toymaker made a deal with Krampus, and the seal broke. The toys and elves below were corrupted, the winter solstice night refuses to end, and darkness is spreading south.

The player starts in the south, in the last villages that still have light, and fights north through open outdoor regions and catacomb dungeons. The surface story (the darkness spreading) and the underground story (the descent beneath the workshop) both end at Krampus.

**Tone:** Dark folklore Christmas. Cozy elements (candlelight, presents, gingerbread) twisted into something eerie. Creepy rather than gory.

**Core loop (as in Diablo):** Explore → kill → loot → equip → get stronger → go deeper.

---

## 2. World structure

The world has four large **handcrafted outdoor regions**. Each one has several **procedurally generated dungeons** inside it.

| Region | Outdoors | Dungeons | Region boss |
|---|---|---|---|
| **1. The Hollow Vale** | Snowy farmland, market town, frozen rivers. Villages under attack, wolves, lantern shrines. | Church crypt, flooded mill cellar, smugglers' tunnel | **The Coal Bishop**, a corrupted priest made of burning coal (bottom of the crypt) |
| **2. The Pinewood Deep** | Dark foggy forest, lumber camps, witches' clearings. Limited vision, ambushes. | Root Warrens, cellars under the witch's hut, buried Yule shrine | **Frau Perchta**, the folklore witch |
| **3. The Shattered Peaks** | Mountains, glaciers, ruined monasteries. Blizzards, avalanches, ice bridges. | Frozen Monastery catacombs, wyrm caves, old dwarven mine | **The Frost Wyrm** |
| **4. The North Pole** | Ruined Santa's village, grey candy-cane forest, burning toy factories | **The Workshop Descent** (main mega-dungeon) | **The Tinker King**, then Krampus |

### The Workshop Descent (the final mega-dungeon)
1. **Workshop Floors:** Assembly lines, conveyor belts. Killer toys, possessed elves. Boss: the Tinker King, a giant clockwork monstrosity.
2. **Toy Vaults:** Endless halls of broken and rejected toys. Mimic presents that bite.
3. **Old Catacombs:** Ancient stone tombs of past guardians. Undead elves, skeletal reindeer.
4. **Chain Halls:** Krampus's prison. Huge chains, demonic architecture.
5. **The Long Night:** Krampus's realm. A frozen hellscape under a black sky. Final boss: **Krampus** (chains, birch rods, a basket-grab attack).

### Outdoors vs. catacombs: different by design

| | Outdoors | Catacombs |
|---|---|---|
| Main threat | Cold (warmth meter), open fights, roaming elites | Tight corridors, traps, ambushes, swarms |
| Lighting | Dim moonlight, firelight | Very dark; player light radius matters a lot |
| Layout | Handcrafted | Procedural, different every run |
| Rewards | Quests, merchants, shrines, world events | Dense loot, bosses, rare presents |

---

## 3. Classes

| Class | Role | Theme / skills |
|---|---|---|
| **Frost Witch** | Caster | Ice bolts, blizzards, freeze and shatter. **Build this class first.** |
| Nutcracker Knight | Tank / melee | Wooden shield block, crushing jaw strikes |
| Toymaker | Summoner | Clockwork soldiers, wind-up turrets, exploding jack-in-the-boxes |
| Reindeer Ranger | Ranged | Bow, reindeer companion, antler charge |
| Candlemonk | Support / holy | Warmth auras, healing light, bonus damage vs. demons |

### Frost Witch starter kit (for the slice)
- **Left click: Ice Shard.** A basic projectile. No cost.
- **Right click: Frost Nova.** An area burst that slows enemies. Mana cost and short cooldown.
- **Key 1: Blizzard.** Damage over time in a target area.
- **Key 2: Shatter.** Frozen enemies explode, dealing area damage.
- Status effect **Chilled** (slowed); enough stacks turn it into **Frozen** (stunned). Frozen enemies take bonus damage from Shatter.

---

## 4. Loot and items

Loot is the heart of the game, and the Christmas theme should show up most here.

- **Drops appear as wrapped presents.** The player clicks or walks over one to "unwrap" it with a short animation and sound. Rarity is shown by the wrapping:
  - Brown paper: **Common** (white text)
  - Red ribbon: **Magic** (blue text, 1–2 affixes)
  - Gold foil: **Rare** (yellow text, 3–5 affixes, generated name)
  - Glowing star paper: **Legendary** (orange text, unique effect)
- **Gold = chocolate coins.** The stash is a **stocking**.
- **Ornament sockets:** Gear can have 0–3 sockets. Example ornaments: glass bauble (+fire damage), silver star (+light radius), frozen pinecone (+freeze chance).
- **Item slots (slice):** weapon, helm, chest, gloves, boots, amulet, 2 rings.
- **Affix examples:** +damage, +attack speed, +max health, +mana, +cold damage, +chill chance, +light radius, +warmth retention, +movement speed.
- **Sets (later):** "Saint Nicholas's Regalia", "Krampus's Trophies".
- Item generation must be **data-driven**: base items, affixes and rarity weights live in data files (JSON or similar), not hard-coded.

---

## 5. Signature mechanics

1. **Warmth meter (outdoors only):** Drains slowly in the cold. Campfires, lit windows, shrines and some skills refill it. When it's low, the player moves slower and takes more damage. When it's at zero, the player takes damage over time.
2. **Light vs. dark:** Lantern shrines out in the world can be relit. A lit shrine makes the area around it safer (fewer spawns, warmth regenerates) and works as a **waypoint**.
3. **Lantern waypoints:** Fast travel between lit lanterns, including ones found deep in dungeons.
4. **Naughty/Nice meter (later):** Choices shift it. It unlocks different gear and endings.
5. **World events (later):** "The Wild Hunt rides tonight" and "Krampus's Night March" spawn hordes with big loot.
6. **Advent Rift (endgame, later):** A 24-floor dungeon with one modifier per floor. Floor 24 drops a "Christmas Morning" chest.
7. **Krampus's Basket (later):** Some elites grab the player. The player mashes a key to escape.

---

## 6. Enemies (for the slice)

| Enemy | Where | Behavior |
|---|---|---|
| Feral Snowman | Outdoors | Slow melee, takes heavy hits |
| Frost Wolf | Outdoors | Fast, attacks in packs of 3–5 (the village map has packs of 2–4) |
| Possessed Caroler | Crypt | Ranged "sonic" attack from a distance |
| Frost Ghoul | Crypt | Standard melee swarmer |
| Coal Imp | Crypt | Weak and fast, explodes in embers when it dies |
| **The Coal Bishop** (boss) | Bottom of the crypt | Phase 1: coal projectiles plus summons imps. Phase 2 (under 50% health): fire waves along the floor, moves faster. |

Enemies get **elite variants** with a name, glowing outline, 1–2 modifiers (e.g. *Frenzied*, *Burning*, *Frozen Aura*) and better loot.

---

## 7. Proposed tech stack (confirm with the user)

**Default proposal: a browser game.** It's quick to iterate on, needs no installs to play, and is easy for Claude Code to run and test.

- **TypeScript + Phaser 3 + Vite**
- **Isometric view** (2:1 diamond tiles) with click-to-move and pathfinding (A* on the tile grid)
- **Placeholder art first:** Simple shapes and colors, or free CC0 assets if the user provides them. Don't block on art.
- **Data-driven content:** `/data/*.json` for items, affixes, enemies, skills, loot tables.

**Alternative:** **Godot 4** (GDScript) is a good fit if the user wants a desktop game and a proper editor. Keep the same design and milestones.

### Suggested architecture (browser version)
```
src/
  main.ts                # Phaser game config
  scenes/                # Boot, Overworld, Dungeon, UI (overlay), GameOver
  systems/               # combat, loot, inventory, pathfinding, warmth, spawning, dungeon-gen
  entities/              # Player, Enemy, Projectile, Pickup (present)
  skills/                # IceShard, FrostNova, Blizzard, Shatter
  ui/                    # HUD (health/mana/warmth orbs), inventory, tooltips, skill bar
  data/                  # JSON: items, affixes, enemies, skills, lootTables
```

What was built differs in places; *Layout* in `README.md` shows it. Game logic lives in `src/sim/` (there are no `entities/` or `skills/` folders), the data in `src/data/`, and the saved game is a `Session` (decisions log, 2026-12-15).

Principles:
- Keep game logic separate from rendering where reasonable, so things like loot generation, damage math and dungeon generation can be unit-tested.
- One `GameState` object (player stats, inventory, gold, lit shrines, current zone) that can be saved to `localStorage`.
- Use a seedable random-number generator for dungeon generation and loot, so bugs can be reproduced.

---

## 8. Milestones

### Milestone 1: Vertical slice (the current goal)
A small piece of Region 1 that feels like Diablo.

**Status (2026-12-21):** M1.1 to M1.7 are all built; the decisions log says how each turned out. What's left is under *Final polish* below.

**M1.1 Movement and camera**
- Isometric tile map of a small village area, with the camera following the player
- Click-to-move with pathfinding around obstacles. Holding the mouse button keeps moving toward the cursor.

**M1.2 Combat**
- Frost Witch with Ice Shard and Frost Nova
- Feral Snowmen and Frost Wolves with basic AI (idle → chase → attack)
- Health and mana, health bars on enemies, floating damage numbers
- Player death leads to a respawn at the last lantern

**M1.3 Loot and inventory**
- Enemies drop presents according to the rarity rules, plus chocolate coins
- Unwrap interaction, then the item appears with colored name text
- Grid inventory, equip slots, hover tooltips that compare an item with what's equipped
- Equipped stats actually change the player's damage, health and so on

**M1.4 HUD**
- Health orb, mana orb, warmth bar, skill bar with cooldowns, gold counter

**M1.5 Warmth and shrines**
- Warmth drains outdoors and refills near campfires
- One lantern shrine that can be relit and becomes a waypoint

**M1.6 The church crypt**
- Crypt entrance in the village, with a transition to the dungeon scene
- Procedurally generated catacomb floors (rooms and corridors), **3 floors**, stairs down
- Darker lighting with a player light radius
- Crypt enemies: Ghouls, Carolers, Coal Imps, plus occasional elites
- Floor 3 ends in the **Coal Bishop** boss fight, which guarantees a Rare or better drop

**M1.7 Polish**
- Blizzard and Shatter skills, freeze and shatter combo
- Simple level-up system (XP, +stats on level-up)
- Save and load to localStorage
- Sound effects hooks (placeholders are fine)

**Definition of done for M1:** You can start in the village, fight outdoors, collect and equip loot, relight a shrine, enter the crypt, descend 3 procedural floors and kill the Coal Bishop. There are no console errors and it runs at a stable frame rate.

### Later milestones (don't start yet)
- M2: The rest of Region 1 (more dungeons, side quests, merchant, stash)
- M3: Regions 2–3, more enemy types, more skills, sockets and ornaments
- M4: Region 4 and the Workshop Descent, Krampus
- M5: More classes, Naughty/Nice meter, world events, Advent Rift endgame

### Final polish (asked for by the user, for later)
- ~~Equipment changes how she looks~~: done 2026-12-17, see the decisions log.
- **Better sounds for presents, attacks and fighting.** Done for every sound the user has asked about (2026-12-18); the rest are in the next items. The user finds the made-up ones too robotic, like the sound effects in AI-generated reels. Real recordings from Freesound now play in their place, picked by the user on `tools/sounds/listen.html` (open it through the dev server): the ice shard, its hit, Shatter, Frost Nova, enemies being hit, wolves snarling and howling, wolves and ghouls falling dead, unwrapping and coins. They're in `SOUND_FILES` in `src/audio/Sounds.ts`, with how loud each plays and which part of it. Every sound in the world now gets duller and carries more of the place's echo the further away it is (a short soft echo outdoors, a longer one in the crypt), so recordings sit in the scene instead of sounding pasted on. The witch being hit, an imp exploding and a ghoul spotting her now have recordings too. The carolers' singing stays made up (a rework to sing "ah" was tried and turned down). A caroler dying is now an airy magic whoosh. Both unwrapping sounds stay, taking turns; the hits are approved. The wolves play only the useful part of each recording, filtered (`band` in `SOUND_FILES`) so they sound heard through the wind. Levelling up, a snowman falling apart and lighting a lantern are recordings too. Every sound the user has asked about so far is done. The wind and footsteps are approved: leave them alone.
- ~~A credits screen~~: done 2026-12-18. The title screen's Credits button reads `public/sounds/CREDITS.md`, so a new recording only needs a row there; a test fails if one is missing.
- **Pick recordings for the sounds still made up**, when the user has time: the Coal Bishop's (toll, charge, coal volley, slam, fire wave, rage, death, summoning), Blizzard, freezing, and the no-mana and not-ready cues. Options go on the listening page as before.
- **Also still made up, and not asked about yet** (checked 2026-12-21; the user may be happy with some): her death and rising again, frostbite, the snowman's grumble and blow, the ghoul's and imp's claws, the imp's cackle and death, coal hitting her, the bells after unwrapping (one per rarity), picking up, the bag, menu clicks, "can't do that", lantern travel and the stairs. The carolers' singing stays made up by choice.

---

## 9. Constraints and notes

- **Original content only.** Use folklore figures (Saint Nicholas, Krampus, Frau Perchta, the Yule Cat, the Yule Lads, Jack Frost), which are public domain. **Don't** use trademarked or copyrighted Christmas characters (for example, no named film or TV characters, and no named reindeer from songs or specials). Generic reindeer, elves and snowmen are fine.
- Prioritize **feel**: responsive movement, satisfying hits (small screen shake, hit flash), satisfying present unwrapping.
- At the end of each sub-milestone, stop so the user can commit. Claude never commits (see section 10).
- When there are several reasonable choices, choose the simplest one, note it in section 10, and keep moving.

---

## 10. Decisions log

| Date | Decision | Why |
|---|---|---|
| 2026-12-14 | Combined story: Long Night (outdoors) + Corrupted Workshop (main dungeon) | User wanted both open world and catacombs |
| 2026-12-14 | Frost Witch is the first class | Most visually showy, good for the slice |
| 2026-12-14 | Tech stack: TypeScript + Phaser 3 + Vite | Fast iteration, runs in a browser, easy to test |
| 2026-12-14 | Scope: Milestone 1 only, playable by **2026-12-21** | User deadline. Cut polish (M1.7) before cutting the M1 definition of done |
| 2026-12-14 | Placeholder art drawn in code. *Later: replaced by rendered sprites on 2026-12-16; the drawn art stays as the F2 fallback* | Don't block on art. Swap in real assets after M1 |
| 2026-12-14 | Co-op "maybe later": simulation is deterministic and separate from input and rendering (input becomes commands, fixed-timestep sim, seeded RNG) | Keeps networking possible without a rewrite |
| 2026-12-14 | World units are tiles (tile x,y covers [x,x+1)×[y,y+1)); 64×32 iso diamonds; sim steps at a fixed 60 Hz and the renderer interpolates | Simple, deterministic, smooth at any frame rate |
| 2026-12-14 | Maps are handcrafted as JSON layers (rects, points, seeded scatter), not ASCII art | Easy to edit precisely, and still data-driven |
| 2026-12-14 | Releasing the mouse lets the player finish walking to the last target (Diablo-like) | Feels responsive without stopping dead |
| 2026-12-14 | M1.1 polish: placeholder art is drawn with canvas gradients at boot (`src/render/textures.ts`, `structures.ts`); texture keys stay stable so real sprites can replace them | Higher fidelity without blocking on art |
| 2026-12-14 | Night lighting is a screen-sized multiply layer (moonlight ambient + additive lights); fog, snow and vignette sit on top | Cheap, looks good, and the crypt's light radius (M1.6) can reuse it |
| 2026-12-14 | Buildings are multi-tile `structure` layers drawn as one sprite; `DepthSorter` lifts anything in front of a wall above the building; objects in front of the player fade | Iso sorting of big sprites can't be done with one number per object |
| 2026-12-14 | Movement has acceleration and arrival easing in the sim (deterministic); walk animation is render-only | Less stiff without breaking determinism |
| 2026-12-15 | The witch is drawn every frame from any angle (`src/render/witchArt.ts`) instead of a mirrored flat sprite. Real sprites would need 8 or more directions. *Later: rendered sprite sheets took over on 2026-12-16; this drawing is only the F2 fallback now* | Mirroring looked like a paper cut-out flipping over |
| 2026-12-15 | Falling snow hangs in the world, not on the screen; lights blend toward their colour instead of adding | Snow slid with the camera; added light bleached the ground white |
| 2026-12-15 | Combat rules live in `src/sim/` (world, ai, movement, status) and all numbers in `src/data/` (skills, enemies, player) | Testable, easy to tune, shared by co-op later |
| 2026-12-15 | Left click on an enemy walks into range and throws one Ice Shard; holding repeats. Shift attacks on the spot | Standard for the genre |
| 2026-12-15 | Chill stacks slow enemies; 6 stacks freeze them for 1.6 s (shard = 1, nova = 3). Built in M1.2 because the nova needs it; Shatter in M1.7 builds on it | Section 3 |
| 2026-12-15 | Wiped-out packs return after 75 s once the player is far away | Keeps the village worth fighting in and lets loot be tested |
| 2026-12-15 | Health and mana orbs and the skill bar (part of M1.4) were built with M1.2. Warmth bar and gold counter come with their systems | Combat can't be judged without them |
| 2026-12-15 | Presents open when clicked or walked over; the item then lies on the ground until it's clicked. Coins are gathered by walking over them | Section 4, with picking up kept deliberate so the bag doesn't fill with junk |
| 2026-12-15 | Items, affixes, legendaries, rarity weights and drop tables are data (`items.json`, `affixes.json`, `loot.json`). A legendary's effect is carried by a stat (extra shards, pierce, ...) | New loot needs no code unless it needs a new stat |
| 2026-12-15 | Loot has its own random stream, apart from combat | What drops never changes how a fight plays out |
| 2026-12-15 | A run of kills without a present makes the next one likelier, and the first kill of a game is certain to drop one | No long dry spells |
| 2026-12-15 | Armor lets through 60 / (60 + armor) of a hit; changing gear keeps the same share of health and mana | Never reaches immunity; swapping gear can't heal |
| 2026-12-15 | The warmth-retention affix waits for M1.5 and ornament sockets for M3. *Later: the affix came with M1.5 (gear can slow the loss by at most 75%); sockets still wait for M3* | They'd do nothing yet |
| 2026-12-15 | Performance is checked in Firefox as well as Chrome. Draw to render textures in one batch, round screen sizes to whole px, only restyle text when it changes, switch off scenery outside the view | Firefox ran at 17-60 fps: each light was drawn separately and the light surface was rebuilt every frame on scaled displays |
| 2026-12-15 | Warmth lasts about 110 s from full (*later: about 3 minutes, see 2026-12-16*). Campfires, lit lanterns and houses (not the church) give heat; the strongest one counts. Below 30%: 18% slower and 25% more damage taken. Empty: 3 damage a second, ignoring armor. Numbers in `warmth.json` | Cold should shape routes, not interrupt fights |
| 2026-12-15 | Three lanterns in the village instead of one | A waypoint needs somewhere to travel to |
| 2026-12-15 | Lighting or using a lantern makes it the place you rise after dying. Wiped-out packs don't return within 8 tiles of a lit one | Section 5: "a lit shrine makes the area around it safer" |
| 2026-12-15 | Heat reaches 4.8 tiles from campfires and 6.5 from lit lanterns (was 3.6 and 5). How fast warmth drains is to be balanced later. *Later: balanced on 2026-12-16* | User: drains fairly quickly, but not urgent |
| 2026-12-15 | A `Session` holds one playthrough: the player, and a `World` per level that stays as you left it. Levels are made on the first visit, all from one seed. `?seed=123` in the address replays a game | Bugs can be reproduced; saving (M1.7) has one thing to write |
| 2026-12-15 | Village and crypt scenes share `PlayScene`; each only builds its own scenery | One place for controls, combat, loot and HUD |
| 2026-12-15 | Crypt floors: rooms joined by the shortest network of corridors plus two loops; anything that can't be fully walked is thrown away and redone. First room is always safe | Tested on 450 random floors |
| 2026-12-15 | Crypt walls in front of the player are cut low instead of fading | Nothing hides the fight, and corridors stay readable |
| 2026-12-15 | Elites: Frenzied, Burning, Frostbound (from section 6); one guaranteed per crypt floor, rare outdoors. They always drop two presents | Worth hunting |
| 2026-12-15 | Bosses can't be frozen, only slowed 15%. The Bishop: coal volleys, imps, a staff slam; below half health he's faster and sends fire along marked lines | Freeze would trivialise him |
| 2026-12-15 | Crypt packs don't come back. It's warm underground. A lantern waits on the last floor | Progress sticks, and a death to the boss isn't a long walk |
| 2026-12-15 | Spells other than the basic attack are never swallowed: they cut in as soon as the shard is thrown, or wait up to 0.45 s | Right clicks during attacks were always lost |
| 2026-12-15 | Clicks within 30 px of an enemy that is fighting you count as on it (8 px if it hasn't noticed you). Ice Shard range 9 → 10.5 | Near misses made the player walk into melee |
| 2026-12-15 | The village is calm in the middle, with a few small packs at its edges | It's meant to be a safe place; revisit when the map grows |
| 2026-12-15 | Minimap in the corner, large see-through map on M. The crypt fills in by line of sight; the village is known from the start | Asked for by the user |
| 2026-12-15 | To check in M1.7: the player feels quite powerful by the end of the crypt, and warmth drains quickly. *Later: both done, see the 2026-12-16 balance row* | Playtest notes |
| 2026-12-15 | Frost Nova is cast on the move and doesn't interrupt walking or attacking; Ice Shard still takes a stand | The user uses it to get away from swarms |
| 2026-12-15 | What looks low is low: shots and sight pass over cut-down crypt walls, water, lamps and lanterns, for enemies too. The Bishop's floor fire doesn't climb walls | Half walls looked passable but blocked shots |
| 2026-12-15 | Attacking something out of reach walks to the nearest spot with a clear shot, not toward the enemy. Clicking water or a building goes to the near side | She used to cross the bridge to reach enemies on the other bank |
| 2026-12-16 | Blizzard is learned at level 2 and Shatter at level 3. Like Frost Nova, they don't interrupt walking. Shatter does nothing (and costs nothing) unless something is frozen; freezing lasts 2 s (was 1.6) so there's time to use it | Gives early levels a point, and the combo is: chill, freeze, shatter |
| 2026-12-16 | Each level: +8 health, +3 mana, +2% damage, and a full heal. Enemies she has outgrown give less. Highest level 20 | Simple, as section 8 asks. Numbers in `player.json` |
| 2026-12-16 | A save is the seed plus what has changed since (about 2 KB): enemies left, loot on the ground, lit lanterns, the explored map, and her things. Enemies are saved as type and home, so balance changes reach old saves. Fights start over after loading | Small enough to write every 10 s and when the tab closes. Raise `SAVE_VERSION` when old saves can't be read any more |
| 2026-12-16 | One save slot; a title screen with Continue and New game; Esc pauses. `?seed=` games are never saved | Browsers also need a click before they allow sound |
| 2026-12-16 | Sounds are synthesised from recipes (`src/audio/recipes.ts`), each replaceable by a file. *Later: from 2026-12-17 the main fight and loot sounds are recordings; the rest still use recipes* | Placeholders, like the art |
| 2026-12-16 | Balance: each floor down makes enemies 45% tougher (was 15%) and hit 32% harder (was 12%); the Bishop has 1600 health (was 780) and hits about two thirds harder (his own numbers and the deeper floor together). Warmth lasts about 3 minutes (was under 2). Checked with a bot that plays whole games (`tests/playthrough.test.ts`) | Playtest: she was too strong by the end of the crypt, and warmth drained quickly |
| 2026-12-16 | The whole game uses sprites rendered from 3D models (`tools/sprites`, shown by `src/render/spriteArt.ts`): characters, enemies, village, church, crypt, loot and title picture. Models by Quaternius and KayKit, plus parts built in code. The Frost Ghoul and the Coal Bishop are made from a free body model, so nothing was bought. F2 switches back to the art drawn in code, which also steps in when a file is missing. Raw models stay out of git (the Bestiary pack may not be redistributed) | No ready-made pack covers everything in one style; rendering gives any number of directions under one light |
| 2026-12-16 | The wolf's gallop and the Ghoul's lope place each foot by calculation (`tools/sprites/legs.js`): a planted foot moves back exactly as fast as the body moves forward, so nothing slides. Use it for any new creature with legs | Playtest: the Ghoul seemed to glide and the wolves were stiff |
| 2026-12-16 | All items are 3D models too, shown upright in the bag and lying on the ground when dropped | Playtest: drops looked low fidelity next to the new art |
| 2026-12-16 | Background loops keep a steady bed with shallow gusts on top; a test fails if one ever fades too far (`tests/audio.test.ts`) | Playtest: the wind dropped about 10 dB every 4 s and sounded as if it kept stopping |
| 2026-12-16 | An enemy killed on the run can have a `tumble` animation, and skids on at its own speed until it stops or meets a wall. Standing still it plays `death` | Playtest: wolves stopped dead, stood up straight, and only then fell |
| 2026-12-16 | Art files are requested by a fingerprint of their contents (`public/sprites/versions.json`, written by `tools/sprites/versions.mjs`), and a picture that doesn't fit its list of frames is drawn in code instead | A browser kept an old frame list and cut a new picture up with it |
| 2026-12-16 | The wind is faint, has no rumble, and its pitch drifts with slow gusts | Playtest: the first steady version had a low bed and felt far too strong; the next was so even that it sounded like a computer fan |
| 2026-12-17 | What she wears shows on her. Her body and each wearable item are separate sprite sheets with the same frames (`witch.json`, `witch@helm_woolCap.json` and so on, from `tools/sprites/gear.js`), drawn on top of each other: boots, then weapons and gloves that are behind her, then the coat, the hat, and weapons and gloves in front. Each item is photographed with her body hiding what it should, but not drawn; her body must be drawn first for that (`renderOrder` -1), or gear behind her paints over her. Only what she's wearing is loaded. Empty helm, weapon and chest slots show her own pointed hat, crystal staff and blue cape, so she looks like herself from the start. Her cape is a layer, not part of her body, so it can't poke out from under a new coat. Rings and amulets are too small to show | Asked for by the user. A sheet for every combination would be far too big |
| 2026-12-14 | **Claude does not commit.** The user makes every commit. This replaces "commit at the end of each sub-milestone" in section 9 | Keeps the GitHub contributors list clean |
| 2026-12-17 | Real recordings replace the made-up sounds the user picks, from Freesound, CC0 or CC BY only (CC BY needs a credit). Each plays only its useful part and is first set as loud as the sound it replaces (the loudest tenth of a second, weighted roughly like the ear), then adjusted by ear. Several for one sound take turns. Deaths stay well under the hits, and bass is kept down | The user found the made-up ones robotic |
| 2026-12-17 | Sounds in the world are played through a shared echo for the place (`Space` in `src/audio/Sounds.ts`), and duller with distance. A frame's sounds are played together, so one can stand in for another at the same spot: an ice shard's hit replaces the thud of the enemy it hits | Recordings sounded pasted on, and two hits at once sounded wrong |
| 2026-12-18 | Credits on the title screen: the art (Quaternius, KayKit; no credit required, given anyway), every recording, with the CC BY ones in full (title, author, licence, link) and a note that some are cut or filtered | CC BY needs it before the game is shared |
| 2026-12-18 | Gear sheets loaded while playing are decoded on a worker with ImageDecoder and handed over as bitmaps (`spriteArt.ts`). Loading them as images stalled the game 40–210 ms each time she put something new on: Firefox decodes on the page's thread for images and createImageBitmap, even from a worker | Found by a bot playing all of M1 |
| 2026-12-21 | Gloves are drawn one hand at a time: their sheet has "l/…" and "r/…" frames, each with its own behind-her flag, shown as two sprites from one picture | One layer for both hands put the far hand on top of her coat when she walked sideways |
| 2026-12-21 | The bag has a "Drop the N common items" button (command `dropRarity`): they go on the ground at her feet, so nothing is lost by a misclick, and the full-bag message points to it. No selling or salvaging until there's a merchant (M2) | In a bot playthrough the bag filled 23 times in under four minutes |
| 2026-12-21 | The crypt's art (imps, ghouls, carolers, the Coal Bishop, crypt props, about 9 MB) loads in the background once the game runs (`loadCryptArt`), one picture at a time; going down, or continuing a game saved there, waits for it if needed (`artFor`). The start load fell from about 31 MB to 22 MB; most of what's left is the witch (about 14 MB), needed at once | A shorter wait before the title screen, for when the game is online |
| 2026-12-21 | The game is published on GitHub Pages by `.github/workflows/pages.yml` on every push to `main`: it runs the tests, builds, and deploys. Builds and `npm run preview` use the path `/The-Long-Night/`; `npm run dev` stays at `/` | So the game can be shared as a link; a failing test stops a broken deploy |
| 2026-12-21 | Phaser is built into a file of its own, whose name only changes when Phaser does | After an update, returning players download only the game's own file (about 100 KB) again, not Phaser's 320 KB |
| 2026-12-21 | A moon favicon, a picture card for shared links (`public/og.jpg`), the build's day and commit in a corner of the title screen, and on devices without a mouse the title screen says the game is best played with one | Shared links look like a game; it's clear which build is live; phones can't play it |
| 2026-12-21 | The Esc menu's volume is a bar with a handle: drag it or click along it. Clicking "Sound" mutes, and clicking again brings back the last level chosen | Asked for by the user |
| 2026-12-21 | Publishing sprites rendered from the Bestiary pack (the Coal Imp's skin) is allowed: its Quaternius Asset License v1.0 counts any game or render made with the assets as a "Product" that may be published and sold without credit, and only forbids handing out the models and textures themselves. Those stay out of git (`art-src/`) | Checked before going public |

## 11. Open questions for the user
- Solo or with a team?
  - Not answered in words (2026-12-21). If it means co-op play: "maybe later", decided 2026-12-14. If it means who makes the game: so far the user alone makes every commit.
