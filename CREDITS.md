# Credits

## Code
- three.js (MIT) – rendering
- @dimforge/rapier3d-compat (Apache-2.0) – physics
- @playgama/bridge (MIT) – platform SDK

## 3D models & textures
All models (blocks, parts, animals, obstacles, scenery) are built procedurally
from primitives in `src/render/models.ts` / `src/world/*.ts`. Textures (wood grain,
stone speckles, foam, rubber) are drawn at runtime on a canvas in
`src/render/textures.ts`. No third-party art.

## Icons
Own SVG icon set in `src/ui/icons.ts`.

## Audio
All audio is CC0 (public domain). Files were converted to `.ogg` and `.mp3`
in `public/assets/audio/` and are listed in `manifest.json`.

| Files | Source | Author | License |
| ----- | ------ | ------ | ------- |
| `place_*`, `remove_*`, `hit_wood_*`, `hit_stone_*`, `hit_metal_*`, `break_*` | [Impact Sounds](https://kenney.nl/assets/impact-sounds) | Kenney | CC0 |
| `click_*`, `checkpoint_*` | [Interface Sounds](https://kenney.nl/assets/interface-sounds) | Kenney | CC0 |
| `rocket_*` | [Digital Audio](https://kenney.nl/assets/digital-audio) | Kenney | CC0 |
| `coin_*` | [RPG Audio](https://kenney.nl/assets/rpg-audio) | Kenney | CC0 |
| `chest_0`, `victory` | [Music Jingles](https://kenney.nl/assets/music-jingles) | Kenney | CC0 |
| `splash_*`, `waterfall_0`, `animal_fall_0` | [40 CC0 water / splash / slime SFX](https://opengameart.org/content/40-cc0-water-splash-slime-sfx) | rubberduck (OpenGameArt) | CC0 |
| `music_ride1`, `music_ride2`, `music_ride4` | [Chiptune Adventures](https://opengameart.org/content/4-chiptunes-adventure) | Juhani Junkala | CC0 |
| `music_menu`, `music_ride3` | [JRPG Music Pack #1 – Exploration](https://opengameart.org/content/jrpg-pack-1-exploration) | Juhani Junkala | CC0 |

## Store covers (`marketing/`)
Background art generated with an image model from our own prompt (Playgama 4.3.1
allows AI assets for a game that is not built entirely from them). Title lettering
set in "Lilita One" by Juan Montoreano (SIL Open Font License 1.1); the font is
only used to render the cover images and is not shipped with the game.
`marketing/make_covers.py` builds the three sizes (800×800, 1080×1920, 1920×1080).
