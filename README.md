# Skyward Rings

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/maelaozera/best-flight-game-20261220-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/maelaozera/best-flight-game-20261220-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

A complete island flight game in plain Canvas 2D — no build step, no network
requests, no libraries. You fly a red-and-cream tourer over a hand-built
island with hills, a harbour town, pine forests, a lighthouse and a grass
airfield, threading twelve golden rings in order before bringing her home to
land on the runway.

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` with any static
file server) and click **Take off**.

- **Mouse or arrow keys** — steer, climb and dive
- **A / D or Q / E** — bank left and right
- **W / S or Shift / Ctrl** — throttle up and down
- **C** — chase view / cockpit view with lit instruments
- **P or Esc** — pause · **R** — restart · **M** — mute · **H** — help

Watch the HUD: altitude and airspeed tapes, compass ribbon, fuel and
throttle gauges, a live minimap and a direction arrow to the active ring.
Fly too slowly and she stalls; run the tanks dry and you glide; land gently
on the strip after the final ring for fuel and time bonuses.

## What's inside

- `game/src/world.js` — one analytic height field shared by the terrain mesh
  and the crash model, plus deterministic trees, town houses and clouds.
- `game/src/render.js` — a small hand-rolled projector: quad-mesh terrain
  with fog, depth-sorted props, glowing ring gates, a detailed chase-view
  aeroplane, a full cockpit, and the HUD.
- `game/src/main.js` — flight model (energy, stall, fuel), ring scoring,
  landing and crash rules, title/pause/end screens, and deterministic
  `?shot=1..4` scenes used to capture the screenshots honestly.
- `game/src/audio.js` — procedural WebAudio: engine, wind, ring chimes,
  stall warning, touchdown and crash. No audio files.
- `main.ts` — copies `game/` and `screenshots/` to the output directory and
  writes `dossier.json` with the kit's `buildDossier`.

MIT licensed. Best score is kept in `localStorage` on your own device.
