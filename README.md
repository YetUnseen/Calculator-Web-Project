# Highway Drive, web edition

A 3D highway driving game in the browser, on the real roads of Istanbul. It used to hide behind a calculator; now the page opens
straight into the game. Saves are kept in the browser under the address of the page, as before.

Open `index.html` in a browser, or on a Mac double-click `play.command`. Nothing needs installing: the built files in
`dist/` are committed, so the folder also deploys to a static host such as Vercel as it is.

`steam/` is a separate native edition in C++ and shares no code with this one.

There are two roads, chosen in Settings: the real D-100 through Istanbul, from Tuzla to Silivri, and an invented coast
highway with exits into cities. An exit just after Güzelyalı leads from the D-100 by Kurtköy to the Kuzey Marmara motorway
(O-7), which can be driven to its end at Akyazı. Settings also has the place to start from, the traffic, from an empty road to
rush hour.

The weather changes by itself unless one is picked: a day goes by with afternoon, sunset, night and sunrise, now and then rain, and
seldom snow (`WeatherCycle` in `src/data/weather.ts`). One goes over into the other within 45 seconds: light, clouds, wetness, grip and
pay (`View.changeWeather`, `mixLooks`). A save with a weather other than the first one keeps it.

Photo mode (O, or in the pause menu) lets the scene stand still while the camera goes round the car, with a choice of lens, place,
tilt and weather (`PhotoCamera`, `PhotoBar`). The picture is saved as a file, or shared on a phone.

The garage has a list of goals (`src/data/goals.ts`): distance, clean and close passes, driving without a scratch, crossing the
Bosphorus, toll gates and more, each in steps that pay at once. Progress is kept in the save; older saves start with the distance they
already have.

The first kilometre of each day pays a bonus that grows with every day in a row (`src/data/daily.ts`).

`Live` traffic is as busy as Istanbul is at the moment. `api/traffic.js`, deployed with the page, asks the city for its
traffic index every few minutes; no account or key is needed, and nothing about the player is sent. Without an answer, or
when the page is opened from disk, the game uses what is usual at that time of the week. Settings says which one it is.

The engine has to be started: one press of `Enter` (`Y` on a gamepad, Start on a touch screen), with either gearbox. The same key
switches it off again in a car that stands. Getting into another car stops it too; after a crash it runs again as soon as one starts over.

Menu, Controls lists every key and lets you change them. Among them: `W` `A` `S` `D` or the arrows to drive, `Space` for
the handbrake (button B on a gamepad), `1` for the drive mode, `G` for the garage and `I` for online rooms. Dragging with
the mouse or a finger turns the camera round the car, or looks around inside it; the right stick does the same, and a
double click brings the camera back. The map in the corner shows more of the road when it is clicked.

The drive modes are Comfort, Normal, Sport, Track and Drift. They change the engine's pull, the gearbox, steering, springs,
grip and how far the car may slide. Normal is the car as the garage describes it.

Every car shifts by itself. Whoever wants to do it changes to Paddles or Manual in the settings, or with `M`, in any car and at any
time. Only the manual gearbox brings a clutch and a stick, in the car as well as on the screen: hold the clutch (`Left Shift`, or the
third pedal on the left of a touch screen) and shift with `E` and `Q`, or move the stick on the screen straight into a gear (`GearStick`).
Saves with one of the manual versions that used to be for sale have the car itself instead, with its upgrades and paint; whoever owned
both has got the money for one of them back (`withoutManualVersions` in `src/save/saveData.ts`).

The other cars can be heard too (`src/audio/TrafficSound.ts`): the noise of their tyres as they go by, louder the faster they pass, and
the engine of whoever drives flat out. Each comes from its side, and the six loudest are heard at once.

Whoever comes to a toll gate at more than 70 km/h breaks the barrier, which flies the higher the faster the car is (`src/sim/fling.ts`).

On a phone, Menu, Controls has the steering (slider, arrows, wheel, or tilting the phone), automatic gas, the side to steer
on, size and visibility, which buttons are shown, and Move the controls, which lets you drag every part elsewhere.

The car goes where it is steered: let go of the keys and it drives straight on, whatever the road does. Steering sensitivity
sets how much a short tap or a little of the stick does, for every way to steer. Full lock stays the same.

The garage's Style tab changes how a car looks: paint, wheels, lamps, spoilers, stripes, windows, ride height, and a number
plate with your own text in the style of several countries.

Speed cameras stand in other places on every drive, and on some drives there are none: about one in five on the D-100, nearly half on
the motorway (`RoadFeatures` in `src/sim/roadFeatures.ts`). In an online room they are the same for everyone. Nothing in the car or
on the map tells of one ahead; only the signs beside the road do.

Whoever hits a police car, or anything else in sight of one, is written up for reckless driving and pays for it.

Where there has been no speed camera for a while, the police stand on the shoulder and check papers (`src/sim/policeStop.ts`). An
officer waves the player out, and some of the others too. Pull over before the officer, stay in the car, and it takes a few seconds:
speed, damage, black windows or a missing number plate cost something, and whoever has done nothing wrong gets a little for the time
it took. Whoever drives on is chased. Pulling over ends that with a bigger ticket; getting out of sight, with one in the post that is
bigger still, unless there is no plate to read.

The other drivers are people (`src/sim/traffic.ts`): they drift in their lane, look at their phone and wake up again, forget their
indicator, think twice about a lane change, brake before a camera and behave near the police. They flash and blow the horn at whoever
blocks the fast lane, squeezes in or brakes for nothing, and say thank you with the hazard lights to whoever lets them in, which pays
a little. Somebody who is angry enough follows the player. Pull over, and they stop as well, drive back along the shoulder if they
have come too far, and walk up to the window. Beside some of the broken-down cars somebody is waiting for help: stop there for a
moment to give them a jump start.

Flashing the headlights at somebody in front makes them angrier with every flash. Most move over; a few pull onto the shoulder and get
out. Stop behind them and get out too (`J`, up on the D-pad, or the button on the screen), and it comes to a fight: punch, block and
dodge, seen from the side, with nothing on the screen but two health bars. Only an angry driver who has got out can be fought, nobody
can be called out of their car. Winning brings a little money and some streak, less right after another fight; losing costs a little,
and you wake up beside the car. Nobody bleeds, the loser sits down. Sometimes a passer-by calls the police. Once they are close there
are five seconds left to finish it. After that it costs a fine and the car: the police keep it until five kilometres are driven in a
plain old one. In online rooms there are no fights. `src/sim/traffic.ts` decides who gets angry, `src/sim/fight.ts` holds the rules of
a fight.

## Online rooms

`I`, or Online in the bar at the top, shows the rooms that are open. Everybody sees every room. Whoever creates one
decides about it: name, description, password, up to 15 drivers, road and starting place, traffic, grip, weather and how
often it changes, collisions, damage, gearbox, speed assist, cockpit view, upgrades, and which cars may be driven.
Drivers who do not own such a car are lent one. The host can change all of this while people are driving, and remove
drivers. A room closes when its last driver leaves; a few are always open.

Drivers near each other see the same traffic. It is worked out in the game of whoever among them was in the room first.

The rooms need a server, which keeps the list and passes on who is where. On Vercel that is `api/rooms.js`, which is
deployed together with the page, so nothing has to be set up; every deployment has rooms of its own. Vercel ends a
connection after five minutes, so the game opens the next one in time and the driver keeps the seat. Nothing is stored:
after a new deployment the rooms start afresh. If Vercel ever ran several copies of the server at once, because hundreds
of people were online, each copy would have its own list.

`node server/room-server.cjs` is the same server for any other machine with Node 20 or newer (port 8190, or the one in
`PORT`). On `localhost` the game uses that one, and `?rooms=wss://...` in the address of the page names another. Rooms do
not work when `index.html` is opened straight from disk.

## Working on it

Needs Node 22 or newer.

| Command | What it does |
|---|---|
| `npm install` | Fetches TypeScript, esbuild, three.js and the fonts |
| `npm run build` | Checks the types and writes `dist/`. Commit the result |
| `npm run dev` | Rebuilds `dist/` on every change |
| `npm test` | Unit tests: physics, traffic, money, saves, input, rooms |
| `npm run rooms` | Starts the room server on this computer |
| `npm run test:smoke` | Plays the game in Chromium. Needs Playwright |

One smoke test can be run by part of its name: `npm run test:smoke -- "gamepad"`. `AT_ONCE` sets how many pages are
open at a time (2 unless set). Without a graphics card each page keeps a processor busy, so the whole suite takes several
minutes.

## Where things are

| Folder in `src/` | Holds |
|---|---|
| `start/` | The loading screen: fetches the game, builds it piece by piece and opens it |
| `game/` | The game's states (driving, paused, garage, crashed) and what ties the rest together |
| `sim/` | Driving, tyres, collisions, traffic, route, money. Knows nothing about drawing |
| `data/` | Cars, upgrades, weather and vehicle types |
| `save/` | The save file and its migration from older versions |
| `render/` | The picture: sky, light, reflections, mirrors, particles, camera, garage showroom, quality tiers |
| `world/` | Land, road, cities, trees, signs, water, and how each weather looks (`looks.ts`) |
| `vehicles/`, `cockpit/` | Car bodies, wheels, paint, interiors and instruments |
| `ui/` | Gauges, garage menu, settings, messages |
| `online/` | The connection to the room server, and where the others in a room are |
| `audio/`, `input/` | Engine recordings and the rest of the sound, keyboard, touch and gamepad |

### The cars

Each car you can drive is drawn after a real one, named in the garage and in `src/vehicles/designs/`. A design gives the
car's measured size, its outlines in metres, and draws its lamps, grilles, seams and windows; `blueprint.ts` turns it
into a body. Those with a file in `data/cars/` are modelled in Blender instead, measured from photographs: see below.
`src/cockpit/cabins.ts` describes the cabins: dashboard, screens, steering wheel and seats. The makers have nothing to do
with this game, and their badges are left out. What the instruments and the screen in the middle show is drawn in
`src/cockpit/screens.ts`: turn signals, speed limit and lamps where the rim of the wheel does not hide them, and beside the map
the streak, the money and the distance.

`src/cockpit/Arms.ts` moves the driver's hands: on the rim, and in cars with a stick to it and back for every gear. The gloves
and sleeves come from `python tools/blender/cabin_hand.py` (`1 bare` makes a hand without a glove instead, called `hand`), and
`node tools/cabin.mjs` packs them into `data/cabin.bin`.

Engines are recordings, looped at several engine speeds and blended while driving. They come from the same or a closely
related engine, not always from the very model. `src/audio/voices.ts` says which car uses which; authors and licences of
the recordings are in `data/sounds/CREDITS.md`. `tools/sounds/build.py` cut the loops, and `npm run build` packs them
into `dist/sounds.js`. Without that file the game makes its engine sounds itself. Settings has a slider for everything together, and
one each for the engine, the other cars, the road and the weather, and the horn and effects. From the driver's seat all engines are about
8 dB quieter than from outside (`CABIN_LEVEL` in `src/audio/audio.ts`).

The scripts in `tools/blender/` build those with Blender's Python module: `python tools/blender/build.py` writes the
models, and `node tools/cars.mjs` packs them into `data/cars/`, in full, light for traffic, and very simple for
far away. `npm run build` puts the simple versions into `dist/cars.js` and each full one into `dist/cars/`, fetched when that
car is driven or shown. `node tools/look.mjs` takes pictures of cars and places and measures what a frame costs.

### The D-100

`data/d100.bin` holds the line and height of the road, the land, 83,000 buildings, bridges and signs; `data/streets.bin`
holds 2,600 km of streets around it. `npm run build` packs both into `dist/d100.js`. `src/sim/d100.ts` reads them and
`src/world/Istanbul.ts` draws them.

Buses run on real İETT lines (`src/data/buses.ts`) and call at 49 stops (`src/sim/busStops.ts`), each on a side road of its own behind
an island. A bus only pulls in where its line stops. The names are those of real stops, close to where those are; which line calls where
is partly made up. Stops are on our side of the road only.

The game's road and its lanes (4.1 m, in `src/core/lanes.ts`) are wider than the real ones, so streets beside it are moved out, and
buildings that reached into a street are cut back. Most buildings have no height in the source data; theirs are estimated from their size and use. Shop
fronts, colours and rooms are invented.

The way to Akyazı is a second map of the same kind, `data/nma.bin` and `data/nma_streets.bin` (packed into `dist/nma.js`): 141 km
from the exit, with 10,300 buildings and 850 km of streets. It follows the real roads: the link from Pendik past Sabiha Gökçen airport
with its tunnel, a short piece of the O-4 at Kurtköy, then the O-7. Tunnels, viaducts and speed limits are where they really are. Both
maps are the same road up to the exit; who keeps right there changes from one to the other (`CityRouteController.checkExitCommit`).
The other exits of the motorway are only signs. Slopes are evened out to at most 5 %, and the road has the same lanes all the way,
which the link does not really have.

No road ends (`D100Map.carriedOn`). At Silivri, Tuzla and Akyazı the road turns round to its other side, and the whole way back is the
other carriageway of the same real road: the same houses, bridges and limits, with signs for that direction. The motorway's way back
comes onto the D-100 again where the exit left it, towards İstanbul, and the next time round that exit can be taken again. A road that
has been carried on goes on counting its metres, and is made of stretches of the two maps with a bend (`src/sim/bend.ts`) between
them. The four bends are made up, they are not real junctions. On the way from Silivri to Tuzla there are no bus stops
and there is no exit to the motorway; that is only on the way from Tuzla.

One does not have to go to the end of a road to turn round. Some exits lead over the road by a bridge and onto its other side
(`src/sim/exits.ts`). The junctions lie where the land leaves room for them; their ramps and bridges are made up.

| Driving | Exit | Where it comes out |
| --- | --- | --- |
| to the motorway | Sabiha Gökçen, after the airport tunnel | the way back, and with that the D-100 towards İstanbul |
| to Akyazı | Körfez, Akmeşe | the motorway back to İstanbul |
| back from Akyazı | Akmeşe, Dilovası, Kurtköy | the motorway towards Akyazı again, so that it can be driven as a loop |
| to Silivri | Pendik, Maltepe, Küçükçekmece, Kumburgaz | the D-100 back to Tuzla |
| to Tuzla | Mimarsinan, Merter, Pendik | the D-100 towards Silivri again |

Coming from the motorway one joins the D-100 towards İstanbul; for Tuzla one turns round at Pendik, four kilometres on. Whoever turns
round on the toll road pays for both ways at the gate.

Two toll plazas stand on the motorway, in both directions (`src/sim/tolls.ts`, `src/world/tollPlaza.ts`). One comes onto the toll road at
the first and pays at the second, by the distance driven: 600 for the whole way, which is what a car paid in lira from Kurnaköy to Akyazı
in July 2026 according to news sites; the official table was not checked. Whoever starts between the two owes the way there as well, and
whoever leaves the toll road by starting somewhere else pays for it then; the bill is kept in the save. Above 70 km/h the barrier is not open in time, it breaks and
costs 250. The real plazas are on the junctions beside the road; these were moved onto it. Traffic slows down for them and keeps its lane.

Beside both real roads stand posts with the kilometre of the map and a sign wherever the speed limit changes. The motorway also has
emergency phones every two kilometres and noise barriers where houses are near (`src/world/motorwayDetails.ts`); their places are made up.

Where the link road comes out of the tunnel below Sabiha Gökçen airport, planes that land there fly over the road, as they do on the real
approach to runway 24. The runway's position is from memory and the planes carry no airline's colours.

The land walls of the old city (`src/world/landWalls.ts`) follow the strip that the real houses and streets leave free between the
Golden Horn and Topkapı; the towers and the ruined parts are not copies of the real ones.

The city buses are in `src/data/buses.ts`: yellow and red ones, electric, articulated and with two decks, each on the stretch
where its line runs. The lines are real; the buses are drawn from imagination, and which kind runs on which line is partly made up.

The scripts that made the data are in `tools/d100/`. They are kept as a record: they need Python with pyarrow, shapely,
scipy and rasterio, and run from the top folder with a `work/` folder for downloads. `streets.py` runs last, on a fresh
`d100.bin` from `pack.py`. `check.ts` looks along the whole road for mistakes. With `ROAD=nma` set they make the map of the
motorway instead, which starts with `path_nma.py` and needs the finished `d100.bin`.

Map data © OpenStreetMap contributors, Overture Maps Foundation, under the Open Database License. Heights come from the
Terrain Tiles on AWS (SRTM and others), land cover from ESA WorldCover.

Apart from the cars from Blender, all shapes and textures of the cars, plants and buildings are made by code when
the game starts; there are no image files. The fonts are Barlow and Overpass, both under the SIL Open Font License.

The simulation runs at a fixed 60 steps a second whatever the frame rate, and drawing interpolates between steps. Quality
is chosen from the graphics card; it can be set by hand in Menu, Settings. At every level the game draws fewer pixels while it
runs below about 53 frames a second or single frames keep coming late, sharpens that picture, and tries more pixels again once
there is time to spare; a try that makes frames late ends after the third one (`render/quality.ts`). Only on Auto does it also
change the level. Shaders, textures and signs go to the graphics card while the game loads, not when they first come into sight. On dense screens the soft shadows in corners and the light in
the air are worked out for fewer pixels. Frame rate in the settings shows frames a second, the slowest frame, the processor's share
and the size of the picture.
Very low is only ever set by hand and meant for computers without a real graphics card. It keeps the full resolution and
everything on and along the road, but works out light in a much simpler way (`render/lite.ts`): no shadows, motion blur,
bloom or light in the air, no rooms behind the windows, simple models for cars further than 24 m away, fewer trees, and
fewer but thicker puffs of spray. At every level, cars that neither the camera nor a mirror can see are not drawn.
