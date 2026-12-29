# Highway Drive, web edition

A working calculator that hides a 3D highway driving game. Enter `190311` and press `=`.

Open `index.html` in a browser, or on a Mac double-click `play.command`. Nothing needs installing: the built files in
`dist/` are committed, so the folder also deploys to a static host such as Vercel as it is.

`steam/` is a separate native edition in C++ and shares no code with this one.

## Working on it

Needs Node 22 or newer.

| Command | What it does |
|---|---|
| `npm install` | Fetches TypeScript, esbuild, three.js and the fonts |
| `npm run build` | Checks the types and writes `dist/`. Commit the result |
| `npm run dev` | Rebuilds `dist/` on every change |
| `npm test` | Unit tests: physics, traffic, money, saves, input, calculator |
| `npm run test:smoke` | Plays the game in Chromium. Needs Playwright |

One smoke test can be run by part of its name: `npm run test:smoke -- "gamepad"`. `AT_ONCE` sets how many pages are
open at a time (2 unless set). Without a graphics card each page keeps a processor busy, so the whole suite takes several
minutes.

## Where things are

| Folder in `src/` | Holds |
|---|---|
| `calculator/` | The calculator, and the loader that builds the game behind it |
| `game/` | The game's states (driving, paused, garage, crashed) and what ties the rest together |
| `sim/` | Driving, tyres, collisions, traffic, route, money. Knows nothing about drawing |
| `data/` | Cars, upgrades, weather and vehicle types |
| `save/` | The save file and its migration from older versions |
| `render/` | The picture: sky, light, reflections, mirrors, particles, camera, garage showroom, quality tiers |
| `world/` | Land, road, cities, trees, signs, water, and how each weather looks (`looks.ts`) |
| `vehicles/`, `cockpit/` | Car bodies, wheels, paint, interiors and instruments |
| `ui/` | Gauges, garage menu, settings, messages |
| `audio/`, `radio/`, `input/` | Synthesised sound, YouTube radio, keyboard, touch and gamepad |

All shapes and textures are made by code when the game starts; there are no model or image files. The fonts are Barlow
and Overpass, both under the SIL Open Font License.

The simulation runs at a fixed 60 steps a second whatever the frame rate, and drawing interpolates between steps. Quality
is chosen from the graphics card and lowered if the game runs slowly; it can be set by hand in Menu, Settings.
