# Highway Drive — Native C++20 / SDL3 Steam Edition

Native C++20 desktop edition of **Highway Drive**, mirroring the web engine's 5 city districts, physical exit/on-ramp turns, predictive traffic AI, 17+1 vehicles, 3 transmissions, PBR/OpenGL visuals, procedural audio, and Steamworks integration.

## Prerequisites
- **macOS:** Xcode Command Line Tools (`clang++` with C++20) and SDL3 (`brew install sdl3 pkg-config`).
- **Windows / Linux / SteamOS:** CMake 3.20+, C++20 compiler, SDL3, and OpenGL development headers.
- **Optional Steamworks SDK:** Place Valve's `steamworks_sdk` under `steam/third_party/steamworks_sdk` to compile with `-DUSE_STEAMWORKS`.

## Build & Run (macOS Makefile)
```bash
cd steam
make
./build/HighwayDriveSteam
```

Run the headless C++ simulation test suite:
```bash
cd steam
make test
```

Build with Steamworks SDK enabled:
```bash
cd steam
make STEAMWORKS=1 STEAMWORKS_SDK=/path/to/sdk
```

## Build (Cross-Platform CMake)
```bash
cmake -S steam -B steam/build -DCMAKE_BUILD_TYPE=Release
cmake --build steam/build -j
ctest --test-dir steam/build --output-on-failure
```

To enable Steamworks SDK in CMake:
```bash
cmake -S steam -B steam/build -DUSE_STEAMWORKS=ON -DSTEAMWORKS_SDK_DIR=/path/to/sdk
```

## Steamworks Integration & Achievements
- `steam/steam_appid.txt` defaults to Valve's Spacewar test AppID (`480`); replace with your production Steam AppID before shipping.
- Without `USE_STEAMWORKS`, `hw::SteamBridge` runs cleanly in offline mode and persists local saves to `~/.highway_drive_steam_save.json`.
- Defined Achievements:
  - `ACH_FIRST_CITY`
  - `ACH_ALL_CITIES`
  - `ACH_SPEED_300`
  - `ACH_THREAD_NEEDLE`
  - `ACH_SLIPSTREAM_PRO`
  - `ACH_COLOSSUS_SECRET`
  - `ACH_CLEAN_10KM`

## SteamPipe Upload (VDF)
Update `appid` and Depot IDs in `steam/vdf/app_build.vdf`, `depot_build_macos.vdf`, and `depot_build_win64.vdf`, then upload via `steamcmd`:
```bash
steamcmd +login <steam_builder_account> +run_app_build "$(pwd)/steam/vdf/app_build.vdf" +quit
```
