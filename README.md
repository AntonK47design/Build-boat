# Raft Rescue

3D raft builder: build a boat from blocks, steer it down a dangerous river and bring
animal passengers safely to the harbor. Built from the Game Design Document
(Phase 1 MVP + most of Phase 2: worlds 1–4, retention features, singleplayer).

Play: https://antonk47design.github.io/Build-boat/ (deployed by `.github/workflows/deploy.yml` on every push to the branches listed there)

Stack: Three.js · Rapier (WASM, loaded as a real .wasm file via vite-plugin-wasm) · TypeScript · Vite · Playgama Bridge.

## Run

```bash
npm install
npm run dev        # local dev server
npm run build      # type-check + static build into dist/
npm run preview    # serve dist/
```

Add `?mockads` to the URL to simulate rewarded ads outside a platform.
Add `?newplayer` to start as a brand-new player: the saved game is wiped every time the page loads with it (also on reload).

`dist/` is the upload archive: `index.html`, `playgama-bridge.js` (loaded first,
bundled locally) and `playgama-bridge-config.json` sit side by side.

## What is in the MVP

| Area | Status |
| ---- | ------ |
| Build mode | Grid with face snapping, block budget (40 at start), placing a block you don't own buys it, block bar shows prices, boat stats (HP, steering, power, seats), 7 ready-made boats with 'buy & build', 3 save slots, live float meter, touch preview, mirror, rotate, undo, eraser, paint |
| Blocks | Wood, Plank, Foam, Stone, Rubber, Metal, Ice (slides off rocks), Gold (+1 % gold each, max 10 %), Obsidian (fireproof) + Seat, Rudder, Motor, Rocket, Balloon, Magnet, Cannon (auto-fires at crocodiles/floes), Shield (absorbs 50 damage per section), Cage (3 animals that never fall out) |
| Ride | Per-block buoyancy, current along the river centre, drag, righting moment, steering (weak without rudder), motors, rockets (3 charges each), balloons, magnets |
| Size trade-off | Agility depends on mass, rudders and motors (light boats sidestep up to ~4x faster than a huge stone barge); heavy boats are steadier in rapids/whirlpools and take less impact damage. Build plate grows mostly in length/height (max 7 wide); every river gap is at least 7.8 m |
| Damage | `(impact speed − 3 m/s) × 8` per block, rubber halves it, waterfall landing damage, blocks break off and drift 3 s (max 30), destroyed seats drop their passenger |
| End of ride | Harbor / sunk (3 s under water) / destroyed (< 3 blocks) / stuck (< 1 m in 8 s); "Repair & continue" once per ride |
| World 2 Jungle | 10 sections with ramming crocodiles, logs swinging on lianas, whirlpools, waterfalls up to 6 m; unlocked at section 7 of world 1, switch worlds on the world map |
| World 3 Glacier | Drifting ice floes (cannon breaks them), icicles dropping from ice arches with a warning ring, slippery ice ramps that launch the boat, waterfalls up to 6 m |
| World 4 Volcano | Lava geysers (heat damage, set wood on fire), fireballs lobbed from the banks onto warning rings, sharp obsidian rocks (×1.5 impact damage), ice melts, burning blocks take damage over time |
| Start menu | Split screen: Adventure | Endless (portrait: top/bottom). Tap a half: it grows to full screen and the ride starts. Small bar for Build, Passengers, Goals, free crate; world chip in the top bar |
| Endless mode | 30 sections in blocks of 4 through all unlocked worlds (each section keeps its world look: water, banks, trees, rocks, landmarks, sky, music, heat), current +3.5 % per section, scored by distance with a best per world |
| Section set pieces | Every section has a name (shown at the checkpoint and in the HUD) and a bank landmark per world (stilt huts, temple ruins, igloos, obsidian spires); sections also get river islands (pick a lane), buoy slaloms (+3 gold per gate, +10 for a perfect run), bridges and canyon walls. A generator check guarantees a 6.2 m gap everywhere |
| Retention (Bridge) | Daily rewards (7-day streak: gold, wood, foam + rocket, chick trio, special colour), daily + weekly tasks, 10 achievements – via Bridge `dailyRewards`, `tasks`, `achievements`, hidden where unsupported |
| World 1 | 10 hand-built sections (rocks, drifting logs, snags, rapids, 4 waterfalls, narrows, curves), checkpoint gates, coin trails, harbor with chest |
| Passengers | Penguin, Cat, Frog (jumps back aboard once per ride), Turtle (heavy, rarely falls), Chick trio, Golden hamster (rare chest find, doubles coins); seats are safe, deck animals give ×1.5 gold and fall off at 35°/45° tilt or hard hits, then paddle to shore |
| Economy | Gold sources and prices from the GDD, unlocks by section/harbor, shop (blocks, parts, upgrades: shipyard, block budget, hull, magnet range, chest luck) |
| Monetization | Interstitial only when returning to the dock from the result screen (not in the first 5 rides, then on every 3rd ride; never on 'Ride again' / 'Upgrade raft') and on world change; how often is left to the Bridge (minimum delay), no game-side timer; rewarded: Gold ×2, Repair & continue, Captain's crate (5 min cooldown), chest bonus – hidden when unsupported |
| Bridge | Loaded first, `initialize()` before engine, `platform.language`, storage only via Bridge (one key, read once), audio/pause events, `game_ready` once the dock is playable, analytics events from the GDD |
| UI | HTML/CSS overlay, own icon set, portrait + landscape, touch/mouse/keyboard, 44 px touch targets, English (German strings kept in `src/i18n/de.json`, disabled), settings (music, effects, vibration, graphics low/medium/high/auto) |
| Tutorial | 4 steps: hand on "Set sail", steering arrows, shop → buy 5 wood, place 3 blocks |
| Steering | Drag steering: press anywhere during a ride and drag left/right; the offset from the press point is the steering amount (full lock at ~12 % of the short screen side), past full lock the neutral point follows the finger so reversing reacts at once; release = straight. Keyboard A/D or arrows still work |
| Start & pace | Bridge initializes before anything of the game loads or shows; then save, engine chunks, physics, meta and audio load in parallel and the progress goes to `bridge.setGameLoadingProgress`. Brand-new players skip the start menu and go straight into the first ride. World 1 has a penguin floating in a life ring (pulsing gold circle, no collider) right after the dock until it has been rescued once (save flag penguinRescued): pass close by and it hops aboard (+15 gold). River current ×2.55 (was ×2.2), steering +14 %, damage threshold 3.4 m/s |
| World progression | Reaching a world's harbor for the first time: the harbor's button becomes "Sail to world N", which switches to the next world; the dock then shows a bubble under the world chip ("Welcome to World N… switch worlds here anytime"), the chip glows and the hand points at it until the world map is opened or a ride starts. Replays of a cleared world keep the old harbor buttons |
| First-ride onboarding | The very first ride (world 1) uses a fragile starter raft (×2.5 impact damage) so it breaks after ~20 s instead of ~50 s. Wrecks play a 1.8 s slow-motion moment with a banner that says why and what to do (tip per reason). The first wreck before the build tutorial gives the captain's gift: 10 stone blocks, usable right away. Result screen leads with "Upgrade raft" → build mode with stone selected, "+HP" pops per block, hand on "Set sail" when done. Until the player has built, the dock shows a "Your raft broke!" callout and Build glows. No interstitial after the first ride |

## Analytics (Bridge analytics, no external services)
Every event carries `t` (seconds since `game_ready`), `sess` (session number), `rides` and `new_player`.

| Event | When / fields |
| ----- | ------------- |
| `load_done` | `game_ready` sent; `ms` = load time |
| `session_tick` | at 15/30/60/120/180/300/600/900 s; `where` = current screen or modal (drop-off curve) |
| `screen_*`, `modal_*` | first time a screen / modal is opened in the session |
| `menu_pick` | start menu choice: adventure / endless |
| `first_ride_start`, `first_steer` | first ride of the session, first steering input (`after_s`) |
| `run_start` / `run_end` | GDD fields + duration, steer_pct, first_steer_s, hits, blocks_lost, boosts, pads, slalom_gates, coins, distance, ride_no, fragile (first-ride starter raft) |
| `stranded_rescued` | penguin picked up in the first seconds of a world 1 ride; `t` |
| `world_auto_switch` | moved on to the next world after its predecessor's first harbor; `world` |
| `gift_stone` | captain's stone gift handed out on the first wreck; `n`, `reason` |
| `result_action` | result screen button: build / again / dock / harbor; `reason` |
| `section_reached`, `world_unlocked`, `endless_start/end` | progress |
| `ad_offer`, `ad_click`, `rewarded` | rewarded offers shown, clicked, result |
| `tutorial_step` | tutorial progress |
| `build_enter`, `build_first_block`, `build_test`, `design_loaded`, `build_exit`, `item_bought` | build funnel and economy |
| `daily_claimed`, `task_claimed`, `settings_changed`, `pause` | retention and settings |
| `perf` | average fps over the first 10 s of riding, quality, dpr, screen size, desktop |
| `js_error` | uncaught errors (max 6 per session) |

## Not in this build
- Audio files (the GDD forbids generated sound; see `CREDITS.md`).
- Remote Config for prices (all values live in `src/config/data.ts`).
- Rest of Phase 2 (world 5 with Wings, leaderboards, more languages) and Phase 3 (river race).

## Controls

| Action | Touch | Mouse | Keyboard |
| ------ | ----- | ----- | -------- |
| Place block | tap face | left click | – |
| Remove block | eraser mode + tap | right click | X (eraser) |
| Rotate part | rotate button | middle click on part | R |
| Camera | drag | drag | Q / E |
| Zoom | pinch | wheel | + / − |
| Undo / mirror | buttons | buttons | Ctrl+Z / M |
| Set sail | button | button | Space |
| Steer | hold left/right half | hold left/right of boat | A / D, arrows |
| Rocket | Boost button | Boost button | Space |
| Pause | button | button | P |

## Code layout
`src/core` (game loop, modes, save) · `src/build` (blueprint, editor) · `src/sim`
(physics, boat) · `src/world` (river, level, obstacles) · `src/economy` ·
`src/ui` · `src/platform` (Bridge wrapper) · `src/audio` · `src/i18n` · `src/render`.

Blueprint format: `{ v: 1, blocks: [[x, y, z, typeId, rotation, colorId], …] }`.
