# Highway Drive, web edition

A working calculator that hides a 3D highway driving game. Enter `190311` and press `=`.

Open `index.html` in a browser, or on a Mac double-click `play.command`. Nothing needs installing: the built files in
`dist/` are committed, so the folder also deploys to a static host such as Vercel as it is.

`steam/` is a separate native edition in C++ and shares no code with this one.

There are two roads, chosen in Settings: the real D-100 through Istanbul, from Tuzla to Silivri, and an invented coast
highway with exits into cities. Settings also has the traffic, from light to rush hour, and the place to start from.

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
| `audio/`, `radio/`, `input/` | Engine recordings and the rest of the sound, YouTube radio, keyboard, touch and gamepad |

### The cars

Each car you can drive is drawn after a real one, named in the garage and in `src/vehicles/designs/`. A design gives the
car's measured size, its outlines in metres, and draws its lamps, grilles, seams and windows; `blueprint.ts` turns it
into a body. `src/cockpit/cabins.ts` describes the cabins: dashboard, screens, steering wheel and seats. The makers have
nothing to do with this game, and their badges are left out.

Engines are recordings, looped at several engine speeds and blended while driving. They come from the same or a closely
related engine, not always from the very model. `src/audio/voices.ts` says which car uses which; authors and licences of
the recordings are in `data/sounds/CREDITS.md`. `tools/sounds/build.py` cut the loops, and `npm run build` packs them
into `dist/sounds.js`. Without that file the game makes its engine sounds itself.

### The D-100

`data/d100.bin` holds the line and height of the road, the land, 83,000 buildings, bridges and signs; `data/streets.bin`
holds 2,600 km of streets around it. `npm run build` packs both into `dist/d100.js`. `src/sim/d100.ts` reads them and
`src/world/Istanbul.ts` draws them.

The game's road is wider than the real one, so streets beside it are moved out, and buildings that reached into a street
are cut back. Most buildings have no height in the source data; theirs are estimated from their size and use. Shop
fronts, colours and rooms are invented, and the 500T bus is drawn from imagination.

The scripts that made the data are in `tools/d100/`. They are kept as a record: they need Python with pyarrow, shapely,
scipy and rasterio, and run from the top folder with a `work/` folder for downloads. `streets.py` runs last, on a fresh
`d100.bin` from `pack.py`. `check.ts` looks along the whole road for mistakes.

Map data © OpenStreetMap contributors, Overture Maps Foundation, under the Open Database License. Heights come from the
Terrain Tiles on AWS (SRTM and others), land cover from ESA WorldCover.

All shapes and textures of the cars, plants and buildings are made by code when the game starts; there are no
model or image files. The fonts are Barlow
and Overpass, both under the SIL Open Font License.

The simulation runs at a fixed 60 steps a second whatever the frame rate, and drawing interpolates between steps. Quality
is chosen from the graphics card and lowered if the game runs slowly; it can be set by hand in Menu, Settings.
Very low is only ever set by hand and meant for computers without a real graphics card. It keeps the full resolution and
everything on and along the road, but works out light in a much simpler way (`render/lite.ts`): no shadows, motion blur,
bloom or light in the air, no rooms behind the windows, simple models for cars further than 24 m away, fewer trees, and
fewer but thicker puffs of spray. At every level, cars that neither the camera nor a mirror can see are not drawn.
