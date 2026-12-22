# Rewrite plan: Highway Drive (web edition)

Line numbers refer to the original code at commit `456a007`. The `steam/` folder is a separate
native C++ edition and is not touched by this work.

## 1. How the game works now

- **Disguise.** The page opens as a working calculator. Entering `190311` and pressing `=` unlocks
  the driving game. The *Calc* button (or `C`) hides the game again.
- **The game.** An endless highway drive in 3D (three.js r128). You steer a car through traffic,
  earn money for distance, speed, clean passes and near misses, dodge radar traps, take exits into
  five themed cities, and spend the money on 17 cars, 10 upgrade types and cosmetic parts. Enough
  damage ends the drive with a crash screen. Three crashes in a row unlock a secret truck.
- **Code.** Eleven classic scripts that talk through `window.*` globals, no build step. It runs
  from a static host (Vercel) and by opening `index.html` directly (`play.command`).

| File | Role | Lines |
|---|---|---|
| `js/main.js` | Everything glue: calculator, input, loop, camera, mirrors, HUD, garage, menus | 2994 |
| `js/highway.js` | Road, scenery, sky, weather, radar and hazard placement | 4003 |
| `js/vehicles.js` | Car models and the cockpit | 2993 |
| `js/traffic.js` | Traffic AI | 1828 |
| `js/fx.js` | Reflections, bloom, particles | 1269 |
| `js/physics.js` | Player car simulation, collisions | 1209 |
| `js/economy.js` | Cars, upgrades, money, save file | 1150 |
| `js/audio.js` / `js/radio.js` | Synthesised sound / YouTube radio | 987 / 643 |
| `js/cities.js` / `js/hardware.js` | Route and exits / quality tiers | 847 / 353 |

**Saved data** (both formats are kept): `highway_drive_save_v1` (money, cars, upgrades, looks,
distance) and `highway_radio_v1` (volume, presets).

## 2. Bugs

### Breaks the game
| # | Where | What happens |
|---|---|---|
| B1 | `main.js:875`, `:882` | Open the garage from the pause menu, close it: the game stays paused with no menu on screen. Confirmed in the browser. |
| B2 | `main.js:805`, `:843` | Switch to the calculator from the crash screen and come back: wrecked car, no crash screen. |
| B3 | `main.js:1533` | No touch controls at all. The game cannot be played on a phone. |
| B4 | `highway.js:656` with `hardware.js:69`, `:85` | The sky dome (radius 880) is larger than the view distance on the two lowest tiers (750 / 650), so a large flat hole shows in the sky. Every phone hits this. Confirmed. |
| B5 | `main.js:2637` | Time step follows the frame rate and is capped at 50 ms, so the game runs in slow motion below 20 fps. Confirmed: 9 s of full throttle covered about 43 m. |
| B6 | `main.js:1534` | Switching tab or losing focus does not pause. |
| B7 | `main.js:1616` | Modifier keys are ignored: Ctrl/Cmd+R restarts the drive and blocks the page reload. Same at `:1572`, where Ctrl+C in the calculator is swallowed. |

### Wrong behaviour
| # | Where | What happens |
|---|---|---|
| B8 | `economy.js:957` | Shoulder-driving streak penalty rounds to zero at 50 fps and up, so it never applies, and applies too fast at low frame rates. |
| B9 | `economy.js:614` | A damaged save can load `NaN` upgrade levels and spread them into the physics. |
| B10 | `economy.js` | No save when the page closes; up to 5 s of money is lost. |
| B11 | `main.js:131`, `:1245` | Restarting in rain or snow resets traffic without the weather, so it drives at dry-road speed. |
| B12 | `main.js:683` | Calculator: dividing by zero shows `0`; long results can overflow the display. |
| B13 | `main.js` | Units, camera, mirror, weather, graphics quality and mute are forgotten on reload. |
| B14 | `audio.js:955` | "Suspended" audio only turns the volume down; the audio engine keeps running (battery). |
| B15 | `audio.js` | Nothing stops the same sound effect stacking on itself. |
| B16 | `radio.js:479` | Previous track with a source that is not a preset picks index -1. |
| B17 | `radio.js:264` | A station that finishes loading after you switch to the calculator starts playing, which breaks the disguise. |
| B18 | `radio.js:226` | If YouTube is unreachable, the radio says "Loading…" forever and never retries. |
| B19 | `radio.js` | Clicking the video takes keyboard focus from the game, leaving the car uncontrollable. |
| B20 | `fx.js:354` | Edge smoothing is lost on the two highest tiers when bloom is on. |
| B21 | `hardware.js:43`–`60` | Lower tiers ignore the screen's real pixel ratio and can render *more* pixels than the screen has. |
| B22 | `hardware.js` | iPads identify as desktop computers and get the heaviest tier. |
| B23 | `highway.js` | Changing Graphics in the menu does not change shadows or foliage. |

### Rough edges
- `main.js:1862`: every button drops keyboard focus when clicked, so the menus cannot be used by keyboard.
- Icon buttons have no labels and sliders have no names for screen readers. Modals are not announced and do not hold focus.
- Weather, transmission and camera keys do nothing while paused, with no feedback.
- Screens appear and vanish without transitions. The world is built in one blocking step.
- `main.js:73`, `:118`: duplicated setup. `main.js:8`: unused constant. Module-guard and Node-stub code nothing uses.

## 3. Performance problems

Measured in headless Chromium with software graphics, so frame rates are not comparable with a real
phone. CPU time, draw calls and bytes are.

| Baseline | Desktop 1280×720 | Phone 390×844, CPU slowed 4× |
|---|---|---|
| Game code per frame, average / 95th percentile | 1.28 / 2.1 ms | 6.95 / 10.9 ms |
| Draw calls per frame | about 1,800–1,950 | about 1,260–1,840 |
| Triangles per frame | about 78,000 | about 66,000–77,000 |
| Download, gzipped | 317 KB | 317 KB |
| Page load event (phone on 9 Mbit/s) | | 1,339 ms, longest block 1,636 ms |
| Unlock to drivable (same phone) | | 3,847 ms |

1. **Draw calls are the main problem.** Each car is about 57 separate meshes and about 30 cars are
   in the scene (`vehicles.js:698`). A mid-range phone wants a few hundred calls, not 1,900.
2. **A new car model is built every time traffic respawns** (`traffic.js:253`, `:365`): a stutter
   and garbage while driving.
3. **The whole road is rebuilt every frame** (`highway.js:2552`, `:2645`): 216 rows × 13 strips.
   All rows but one are the same shape as the frame before.
4. **Layout is forced every frame** (`main.js:2567`) by reading element sizes just after writing
   the HUD. This was the largest single item in the CPU profile (10%).
5. The HUD writes about 60 DOM properties per frame whether or not they changed (`main.js:2252`).
6. Radar, hazard, zone and exit lookups never change for a given stretch of road but are recomputed
   for every car on every step (`highway.js:339`–`412`, `cities.js:270`).
7. The full scene with effects is redrawn at full rate while paused, in the garage and after a crash.
8. three.js and all game code block the calculator from appearing.
9. City history grows forever and is scanned on every road lookup, so long drives get slower.

## 4. Plan

**Structure.** Source moves to ES modules in `src/`. A small dev-only bundler (esbuild) writes
committed classic scripts to `dist/`, so the game still opens by double-clicking `index.html` and
still deploys as static files with no build step. The calculator ships as its own tiny script and
the game loads behind it.

| Part | Decision | Why |
|---|---|---|
| `main.js` | **Rewrite** into calculator, state, loop, input, camera, mirrors, HUD, garage, menus, settings | One class owns everything; most bugs come from states it cannot represent |
| Game loop | **Rewrite** | Fixed 60 Hz steps with interpolated drawing |
| Input | **Rewrite** | One action map for keyboard, mouse and touch; remappable |
| Car models | **Refactor** | Same shapes, merged into a few meshes per car, pooled |
| Road | **Refactor** | Same geometry, rebuilt only when a new row appears |
| Route, radar, hazards | **Refactor** | Same results, cached |
| Physics, traffic AI, economy | **Refactor** | Feel and numbers stay; fix the bugs above |
| Audio, radio, effects, quality tiers | **Refactor** | Sound design and look stay |
| HTML / CSS | **Refactor** | Same look; add touch controls, focus, contrast, loading, transitions |

**Phases.** 2 Foundation, 3 Fixes, 4 Performance, 5 Polish, 6 Proof. One commit or more for each.

## 5. Defaults chosen

- Physics runs at 60 steps per second, which is what the original does on a 60 Hz screen, so the car feels the same.
- Losing the window's focus pauses the game, unless focus went to the radio's video.
- New settings are added to the existing save under a new key inside it; old saves load unchanged.
- The passcode, the calculator disguise and the page title stay as they are.
