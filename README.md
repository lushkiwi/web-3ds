# Clamshell (web-3ds)

A 3DS emulator in a web page, where you bring your own games. The game is read lazily from
the user's disk and never uploaded. It plays on a 3D model of the console, adapted from the
portfolio's `device.js`, or on two flat screens. Saves and save states stay in the browser.

The project ships no games, BIOS, firmware or keys. Users need decrypted dumps of games they
own, or homebrew.

## Status (2026-11-28)

| | |
|---|---|
| Engine | [Azahar](https://github.com/azahar-emu/azahar) libretro core compiled to WebAssembly, based on [gaemboy-3ds-web](https://github.com/DomenicoGonnelli/gaemboy-3ds-web). It uses the FastInterp ARM interpreter, a WebGL2 renderer drawing to an OffscreenCanvas in a worker, and pthreads on SharedArrayBuffer. |
| Speed (M5 Pro, Chrome) | Craftus Reloaded and SuperHaxagon run at a full 60 fps. Each frame takes 1–3 ms of emulator time out of the 16.7 ms budget. Commercial games are untested here because none are included, though upstream reports heavy titles near full speed on an M2 Pro. |
| Formats | Decrypted `.3ds` / `.cci` / `.cxi` / `.app`, and homebrew `.3dsx` / `.elf`. These don't work: encrypted dumps, `.cia`, and archives. The page explains why when one is picked. |
| Input | Keyboard (rebindable), gamepads (Standard layout, mapped by position), and mouse or touch on the bottom screen. You can also click the 3D console's own buttons and circle pad. On phones and tablets in flat view there are on-screen controls. |
| Saves | In-game saves go to IndexedDB, synced every 10 s, when the page is hidden, and when a game is closed. There are 3 save-state slots per game (F5 / F8 quick save and load slot 1). You can download all saves as a ZIP. |
| Browsers | Developed and tested in Chrome. Safari 17+ and Firefox should work but are untested. Phones get the flat view, but expect them to be slow. |

Verified in headless Chrome using the real Metal GPU:

- Booting games and running them at 60 fps.
- Touch, keyboard and on-screen buttons.
- Save states, the controls dialog, and closing one game and starting another.
- Both phone layouts.
- The production build behind `web/server.mjs`.

## Layout

```
engines/azahar/   the engine we ship: build scripts, patches on Azahar, C++ web frontend, worker JS (GPL-3.0)
engines/panda/    alternative engine, Panda3DS + ARM→WASM JIT (GPL-3.0); built and benchmarked, not used (see below)
web/              the app (Vite)
  index.html, src/app/       page, input, recent-games list, touch controls
  src/engine/azahar.js       small API over the engine worker (boot, input, touch, audio, save states)
  src/shell3d/               three.js console model + flat screens; maps pointers to touch coordinates
  shell-demo.html            test page for the shell
  scripts/stage-engine.sh    copies the built engine into web/public/engine/
  server.mjs                 production static server with the required headers
docs/research-notes.md      the original planning notes
third_party/, build/, test-roms/   (gitignored) sources, build output, open-source homebrew for testing
```

## Build and run

You need [emsdk](https://emscripten.org) in `~/emsdk` (tested with 7.0.1), CMake, Ninja,
Python 3 and Node 20+.

```sh
engines/azahar/scripts/fetch-azahar-full.sh   # pinned Azahar + submodules + our patches (~1 GB checked out)
engines/azahar/scripts/build.sh               # ~2.5 min clean, ~20 s relink; add --reconfigure after changing link flags
cd web && npm install
npm run engine                                # stage the engine into public/engine/
npm run dev                                   # http://localhost:5173 (COOP/COEP headers set)
npm run build && npm start                    # production build on http://localhost:8080
```

## Hosting

The page must be cross-origin isolated, or `SharedArrayBuffer` doesn't exist. Every response
needs these headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: same-origin
```

`.wasm` must also be served as `application/wasm`. `web/server.mjs` does all of this; with
Caddy it's a `header` block. COEP blocks third-party scripts that don't send CORP headers, so
keep the emulator on its own subdomain or path instead of inside the portfolio's page.
Building on GPL code means each deployment must offer its complete corresponding source; see
`engines/azahar/README.md`.

## Why Azahar and not Panda3DS-wasm

Both were built from source and run on the same homebrew.

- **Panda3DS-wasm** has a real ARM→WASM JIT and ran at 60 fps. But in Craftus most of the
  graphics were missing, and CPU-drawn homebrew showed black screens. It also runs entirely on
  the main thread and has no save states. Its public forks have also disappeared, so we rebuild
  it from patches.
- **Azahar-web** rendered everything correctly and has threads, lazy ROM reads, save states
  and cheats.

Panda's JIT is worth revisiting if Azahar's interpreter turns out too slow for heavy
commercial games. `engines/panda/README.md` has the numbers.

## Known gaps

- No pause button in the app, and no emulated HOME menu. The engine can pause (`Engine.setPaused`),
  but the app doesn't use it yet.
- One player and one touch point.
- No camera or microphone UI. The engine supports both, but the app doesn't expose them yet.
- No cheats UI. The engine supports cheats too.
- The 3D view shows the game through the worker's OffscreenCanvas placeholder. Chrome handles
  this well. If Safari ever shows blank screens in 3D, the flat view is the fallback.
- Without a browser that keeps file handles (Chromium does), a recent game has to be picked
  again to relaunch it.

## Legal

This project includes no ROMs, keys, BIOS, firmware or system files. It has no decryption or
circumvention tools, and no Nintendo logos. Emulation code is GPL; see `engines/*/LICENSE`.
Nintendo 3DS is a trademark of Nintendo; this project isn't affiliated with Nintendo.
