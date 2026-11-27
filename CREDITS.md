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
None yet. Add recorded `.ogg`/`.mp3` files to `public/assets/audio/`, list them in
`public/assets/audio/manifest.json` (e.g. `{ "coin": "coin.ogg", "menu": "menu.mp3" }`)
and record the source and license of every file here.

| File | Source | License |
| ---- | ------ | ------- |
