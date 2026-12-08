# engines/azahar: Azahar 3DS emulator as WebAssembly (from gaemboy-3ds-web)

This directory holds our copy of the web port from
[gaemboy-3ds-web](https://github.com/DomenicoGonnelli/gaemboy-3ds-web) by Domenico Gonnelli,
licensed GPL-3.0-or-later (see `LICENSE` and `CREDITS.md`, both kept unchanged). The port is
Azahar's libretro core plus a small C++ frontend, compiled with Emscripten. The CPU is Azahar's
FastInterp ARM11 interpreter, which upstream Azahar already ships; the patch only fixes it for
wasm32. Rendering is WebGL2 in a worker on an OffscreenCanvas, and threads are pthreads over
SharedArrayBuffer.

The upstream README and Italian dev notes are kept as `UPSTREAM-README.md` and
`UPSTREAM-DEV-NOTES-it.md`. `UPSTREAM.txt` records where each file came from.

## Pinned sources

| What | Pin |
|---|---|
| gaemboy-3ds-web (scripts, patches, frontend, web) | `6b6285edbf145073247a43fd7cbe7ad1497e483f` (2026-11-19) |
| Azahar | `11eceda5e0e682a1f44e396bf954a1b9137097ca` (master, 2026-11-12), in `scripts/fetch-azahar-full.sh` |
| Submodules | pinned by that Azahar commit: boost `6a85c31`, cryptopp `8d92d78`, dds-ktx `c3ca8fe`, enet `2662c0d`, faad2 `216f00e`, fmt `e424e3f`, inih `5cc5e2c`, libressl `88b8e41`, libretro-common `7fc7fee`, lodepng `0b1d9cc`, microtar `5c8004c`, nihstro `f4d8659`, soundtouch `9ef8458`, teakra `3d697a1`, xxHash `e626a72`, zstd `f8745da`, compatibility_list `17ff420` |
| robin-map | tag `v1.4.1` (normally bundled by dynarmic, which isn't built for wasm) |
| Emscripten | **7.0.1** (`ac0578743420bcbe9a4f77d0b6599c25f8d43702`), the `latest` already active in `~/emsdk`. No older SDK was needed. |
| Host | cmake 4.5.1, ninja/make from `/opt/homebrew/bin`, Apple M5 Pro (15 cores) |

## Build (exact steps)

```sh
cd /Users/shikharjoshi/Developer/web-3ds
engines/azahar/scripts/fetch-azahar-full.sh   # -> third_party/azahar-full (gitignored), applies all 3 patches
engines/azahar/scripts/build.sh               # -> third_party/build-azahar-wasm, then copies to build/azahar/
python3 engines/azahar/scripts/serve.py 8766  # http://localhost:8766/ with COOP/COEP/CORP headers
```

`build.sh` sources `${EMSDK:-~/emsdk}/emsdk_env.sh` and prints the emcc version it used. It does
not run `emsdk activate`. CMake is configured only on the first run. After you change
`LINK_FLAGS`/`CFLAGS` in `build.sh`, run `build.sh --reconfigure`, or the change is silently
ignored. `serve.py` serves `build/azahar/` and serves `/homebrew/<name>` from `test-roms/`. The
page's "Demo" buttons use that path.

- Clean fetch + configure + full build: **2 min 22 s wall** (657 s user) on the M5 Pro. A relink
  after `--reconfigure` takes 19 s.
- Output in `build/azahar/`: `gaemboy3ds.wasm` **10,888,061 B** (10.4 MiB; 4.1 MB gzip -9),
  `gaemboy3ds.js` 554,988 B, plus the page/worker/worklet files from `web/`.
- Only warning: `-pthread + ALLOW_MEMORY_GROWTH may run non-wasm code slowly`. Upstream gets it too.
- `git apply` prints `unable to rmdir 'externals/libressl'`. This is harmless: `azahar.patch`
  contains a `-dirty` submodule hunk.
- Unit tests for the page helpers: `node --test engines/azahar/tests/*.test.mjs` (14/14 pass).

## Changes we made (versus upstream gaemboy-3ds-web @ 6b6285e)

1. **Paths** for this repo layout. `scripts/fetch-azahar-full.sh`, `scripts/build.sh`:
   `ROOT=engines/azahar/../..`. The build dir is `third_party/build-azahar-wasm` and the output
   (dist) is `build/azahar`. `scripts/serve.py`: `DIST=build/azahar`, homebrew from `test-roms/`.
   `build.sh` now logs `emcc --version`.
2. **New `patches/web3ds-libcxx-includes.patch`** (applied by `fetch-azahar-full.sh` after the
   upstream patches). The libc++ in Emscripten 7.x no longer pulls in headers transitively, so 5
   files failed to compile. The patch adds one `#include` each:
   `src/common/web_util.cpp` (`<cstdlib>`), `src/network/artic_base/artic_base_client.h`
   (`<vector>`), `src/common/hash.h` (`<type_traits>`), `src/video_core/pica/shader_setup.h`
   (`<algorithm>`), `externals/httplib/httplib.h` (`<exception>`).
3. **`FS.filesystems` removal** (Emscripten 6.0.13 removed it). The page failed at boot with
   `Cannot read properties of undefined (reading 'WORKERFS')`. The fix is in two places:
   `build.sh` adds `WORKERFS,IDBFS` to `EXPORTED_RUNTIME_METHODS`, and
   `web/gaemboy3ds-worker.js:607-614` uses `m.WORKERFS ?? FS.filesystems?.WORKERFS` (same for
   IDBFS).
4. Removed `scripts/deploy-pages.sh`, which pushed to the gh-pages branch.
5. Added `scripts/bench-chrome.mjs` and `scripts/iotest-chrome.mjs`, the Chrome automation used
   for the measurements below. They need `puppeteer-core@24` installed somewhere; point
   `PUPPETEER_DIR` at it and `SCRATCH` at a temp dir.

6. **English-only engine strings.** Every user-visible or logged Italian string is now plain
   English in `web/gaemboy3ds-worker.js`, `gaemboy3ds-rommirror.js`, `gaemboy3ds-archive.js` and
   `frontend/gaemboy3ds_web.cpp` (`gaemboy3ds-microphone.js` and `gaemboy3ds-audio.js` had none).
   This covers worker errors, command `response` errors, the `warning` message, log lines, the
   `saved` reasons (`request`, `periodic`, `game switch`, `delete state`, ...) and the
   shared-state `message`. Load failure is now `Could not load the game: <core message>`, with
   `unrecognized file format.` when the core gave no reason. A failed WebGL2 context is now
   `Could not create a WebGL2 context. Enable hardware acceleration or use the software
   renderer.` The core's own messages were already English (`src/citra_libretro/citra_libretro.cpp`).
   An encrypted dump gives `Could not load the game: This ROM is encrypted and must be decrypted
   before use with Azahar.` A random-bytes file gives `Could not load the game: Failed to load ROM
   metadata.` The old UI (`gaemboy3ds-page.js`, `index.html`, css) is still Italian and not shipped.
   `scripts/bench-chrome.mjs` drives that old page, so its `in esecuzione` match still applies.
7. **The OPFS ROM mirror is opt-in.** The boot message takes `keepCopy` (boolean). The worker
   calls `openRomMirror` only when `data.keepCopy === true`. Otherwise no mirror is opened,
   created or read, not even an existing complete copy, and every read goes to the picked file.
   Verified: with a 40 MB file, `keepCopy: false` left OPFS empty; `keepCopy: true` created
   `gaemboy-rom-mirror/<key>.bin` and `.map`.

`patches/azahar.patch` (2,679 lines), `patches/libressl.patch` and the rest of the web files are
unchanged. After these changes the relink took 13.5 s; `gaemboy3ds.wasm` is 10,887,972 B.

## Measurements (2026-11-28, Chrome 157, Apple M5 Pro, macOS)

Method: `bench-chrome.mjs` starts Chrome with a fresh `--user-data-dir`, `--use-angle=metal
--enable-gpu --ignore-gpu-blocklist`, in new headless mode (puppeteer `headless: true`), or with
`--visible` in a normal window. It boots the ROM through the page's real `<input type=file>`
(a user `File`, read lazily through WORKERFS). It then samples the page's own diagnostics once a
second. FPS is `emu_fps`, the `retro_run()` calls per wall-clock second, measured in the worker.
Speed is FPS / 59.83. "frame ms" is the time `retro_run()` itself takes; the 60 fps budget is
16.7 ms. The headless runs did **not** fall back to SwiftShader: WebGL reported `ANGLE (Apple,
ANGLE Metal Renderer: Apple M5 Pro)`. Nothing else heavy ran during the measurements.

| ROM | Renderer | Mode | Phase | FPS avg (min–max) | Speed | frame ms |
|---|---|---|---|---|---|---|
| Craftus Reloaded 0.3 | WebGL2 | headless | title/menu | 59.8 (59.6–60.0) | 100% | 1.1 |
| | | | 3D world, idle | 59.8 (59.5–60.0) | 100% | 1.9 |
| | | | 3D world, walk + turn | 59.7 (59.2–60.0) | 100% | 3.4 |
| | | | unthrottled | 945 | 1580% | 1.0 |
| Craftus Reloaded 0.3 | WebGL2 | visible window | 3D world, idle / walking | 59.9 / 59.8 | 100% | 1.7 / 2.2 |
| | | | unthrottled | 2231 | 3729% | 0.4 |
| Craftus Reloaded 0.3 | Software (`?sw`) | headless | title/menu | 49.4 (45.5–50.4) | 83% | 20.8 |
| | | | 3D world | 34.1 (31.2–35.6) | 57% | 28.4 |
| Super Haxagon 3.9.1 | WebGL2 | headless | title / level select / in game | 59.8 / 59.7 / 59.8 | 100% | 0.8 / 2.2 / 1.1 |
| Super Haxagon 3.9.1 | Software (`?sw`) | headless | title / in game | 59.8 / 59.7 | 100% | 12.1 / 11.8 |

- Boot: from the file pick to more than 30 frames running took about 1.1 s in headless and 1.4 s
  visible. `retro_load_game` itself took 50–150 ms.
- Audio: Super Haxagon produced audio continuously (about 38.7 s of samples in a 40 s run, with
  6–23 ms buffered in the ring). Craftus has no audio, which is expected.
- Input was exercised and worked. Touch: tapping "New World", then "Continue", on the bottom
  screen created a world. Buttons: in Haxagon, A started a level and Left steered. In Craftus,
  the D-pad moved the hotbar selection, the C-stick tilted the camera, and X plus the Circle Pad
  walked.
- The "unthrottled" numbers are inflated by Azahar skipping idle time while every guest thread
  waits for vblank. They show how little per-frame overhead there is; they are not CPU headroom
  for retail games.
- Large-file lazy reads: `iotest-chrome.mjs` with `?args=--io-selftest` on a sparse 3.5 GB file
  passed 14/14 marker reads. Those reads were at offsets up to 3.4 GB, using both seek+read and
  pread. The run took 0.5 s, so nothing was loaded into memory.

Screenshots and full JSON (stats timeline, page log, console) are in
`build/azahar/results/` (gitignored with `build/`). Examples:
`craftus-webgl2-headless-world-after-dpad-cstick.png`, `craftus-webgl2-visible-world-loaded.png`,
`craftus-software-headless-world-loaded.png`, `haxagon-webgl2-headless-in-game.png`.
Test ROMs are in `test-roms/` (with licenses in `test-roms/licenses/`):
`craftus_reloaded.3dsx` (MIT, from github.com/RSDuck/craftus_reloaded release 0.3) and
`SuperHaxagon.3dsx` (GPL-3.0, from github.com/RedTopper/Super-Haxagon release 3.9.1).

## Engine interface (for a custom frontend)

**Threads and ownership.** The page creates one module worker,
`new Worker('./gaemboy3ds-worker.js', {type:'module'})` (`web/gaemboy3ds-page.js:257`). The
worker hosts the Emscripten module; its `main()` and frame loop run in the worker. The core's
pthreads come from a pool of `navigator.hardwareConcurrency + 8` workers (`scripts/build.sh:20`).
Each worker runs one game: to switch games, reload the page
(`web/gaemboy3ds-page.js:812-823`), because the canvas was transferred.

**Boot with a user File.** Send
`worker.postMessage({type:'boot', file, extraArgs, keepCopy, canvas: offscreen}, [offscreen])`
(`web/gaemboy3ds-page.js:349-363`). `file` is a `File`/`Blob`, and `offscreen` comes from
`canvas.transferControlToOffscreen()`. Leave out `canvas` and add `'--sw'` for the software
renderer. The worker (`web/gaemboy3ds-worker.js:561-655`) then does the following:
- Computes a game key: SHA-256 of the size plus 9 samples of 128 KB (`:339`).
- Mounts the file read-only with WORKERFS at `/rom/<name>` (`:611`). Reads go through a
  replacement `read` that fetches aligned 1 MB blocks with `FileReaderSync` and keeps a 64-block
  LRU cache (`:137`, `:214-264`).
- Only if `keepCopy === true` (change 7), and only for files of 32 MB or more: copies the ROM
  into OPFS (`gaemboy-rom-mirror/<key>.bin`) in the background with `gaemboy3ds-rommirror.js`.
  Later sessions with `keepCopy: true` read from that copy (`:144-213`). Without `keepCopy` no
  OPFS storage is touched.
- Passes `argv = ['/rom/<name>', ...extraArgs]` (`:602`).
- Replies `{type:'ready', memory, state, stateSize, cameraBuffer, storageError, romName, romSize}`
  (`:633`). `memory` is the shared `WebAssembly.Memory`, and `state` is the pointer to the
  `SharedState` struct.

Other worker messages: `logs` (batched lines, every 250 ms), `perf` (per-second GL, file and tick
breakdown), `saved`, `warning`, `error`, `response`.

A load failure does not post `error`. `ready` still arrives, then `status` becomes 3 and
`message` holds the reason, for example `Could not load the game: Failed to load ROM metadata.`
The `error` message is for worker-side failures such as the module failing to start.

**Shared state (the control and stats surface).** The `SharedState` struct is defined at
`frontend/gaemboy3ds_web.cpp:55-83`. The page reads its byte offsets at
`web/gaemboy3ds-page.js:4-10`, and its size must be 360 (`:16`). Read and write it with
`Atomics` on an `Int32Array(memory.buffer)`. Fields and offsets:
- `status` (+0): 0 boot, 1 loading, 2 running, 3 error.
- `frameSeq` (+4), `fbWidth` (+8), `fbHeight` (+12), `fbPtr` (+16): software frames only.
- `throttle` (+20): 1 paces to 60 fps; 0 runs flat out.
- `buttons` (+24), `pointerX` (+28), `pointerY` (+32), `pointerDown` (+36).
- `analogLX` (+40), `analogLY` (+44); `analogRX` (+332), `analogRY` (+336).
- `framesTotal` (+48), `audioFrames` (+52).
- Floats: `lastFrameMs` (+56), `avgFrameMs` (+60), `emuFps` (+64), `loadMs` (+68).
- `messageSeq` (+72), then `message` (+76, 256-byte UTF-8 string).
- Audio ring: `audioRingPtr` (+340), `audioRingFrames` (+344), `audioWrite` (+348),
  `audioRead` (+352), `audioDropped` (+356).

There is no pause or reset call. The only speed control is `throttle`.

**Video.** One canvas, 400×480 (`web/index.html:45`), with the libretro "default" layout
(`frontend/gaemboy3ds_web.cpp:443`):
- The top screen is 400×240 at y 0–239.
- The bottom screen is 320×240 at x 40–359, y 240–479; the bars to its left and right are black.

In WebGL2 mode the worker owns the OffscreenCanvas. It creates the GL context on `#canvas`
(`frontend/gaemboy3ds_web.cpp:770-793`) and draws straight into it, so the page does nothing per
frame. The browser presents a frame each time the worker yields: the frame loop posts itself a
MessageChannel message and sleeps until a 16.715 ms deadline (`:448`, `:456-496`). In software
mode, the page copies the RGBA buffer at `fbPtr` into a 2D canvas with `putImageData`
(`web/gaemboy3ds-page.js:412-429`).

Other layouts and resolutions are core options you can pass as `extraArgs`, for example
`--opt=citra_layout_option=side_by_side|large_screen|single_screen` or
`--opt=citra_resolution_factor=N` (parsed at `frontend/gaemboy3ds_web.cpp:732-740`). However,
the frontend ignores `SET_GEOMETRY` and never resizes the canvas. If you use them, you must size
the canvas yourself; this is untested.

**Input.** Each `requestAnimationFrame`, the page writes into the shared state
(`web/gaemboy3ds-page.js:394-410`):
- `buttons` is a bitmask of libretro joypad ids: B0 Y1 Select2 Start3 Up4 Down5 Left6 Right7 A8
  X9 L10 R11 ZL12 ZR13 Home14 (`:20`).
- The default keyboard map (`:21-29`) is X=A, Z=B, S=X, A=Y, Q/W=L/R, E/R=ZL/ZR, Enter=Start,
  Backspace=Select, arrows=D-pad. IJKL is the Circle Pad and TFGH the C-stick.
- Gamepad mapping is at `:31`.
- The circle pad (`analogLX/LY`) and C-stick (`analogRX/RY`) take values in -0x7fff..0x7fff.
  Y grows downwards.
- Touch is the libretro pointer. `pointerX/Y` are in -0x7fff..0x7fff across the whole 400×480
  frame, plus `pointerDown`. The core maps the point onto the bottom screen when it falls inside
  it (`:1058-1068`). For a 3DS touch point (tx, ty), use
  `pointerX = ((40+tx)/400*2-1)*0x7fff` and `pointerY = ((240+ty)/480*2-1)*0x7fff`.
- The core reads input in `InputStateCb` (`frontend/gaemboy3ds_web.cpp:396-435`). Only port 0
  and a single touch are supported.

**Audio.** The core writes stereo s16 at 32728 Hz into a 16384-frame ring in wasm memory
(`frontend/gaemboy3ds_web.cpp:374-392`). When the ring is full, it drops the newest frames. On
the page:
1. `audioCtx.audioWorklet.addModule('gaemboy3ds-audio.js')`
2. `new AudioWorkletNode(ctx, 'gaemboy3ds-audio', {outputChannelCount:[2]})`
3. `port.postMessage({type:'init', buffer: memory.buffer, state, srcRate:32728, ringPtr, ringFrames})`
   (`web/gaemboy3ds-page.js:226-247`)

The worklet resamples linearly and keeps latency under 150 ms (`web/gaemboy3ds-audio.js`). The
microphone uses the same pattern in reverse (`microphone-buffer` message; `:891-935`), and the
camera writes into a shared RGBA buffer (`:947-1002`).

**Saves and persistence.**
- Paths and storage: the libretro save and system directories are under `/gaemboy/3ds/`
  (`frontend/gaemboy3ds_web.cpp:301-306`). `/gaemboy/3ds/saves` is an IDBFS mount (IndexedDB).
  The emulated SD card is at `.../saves/Azahar/sdmc`; the worker writes an empty
  `3ds/dspfirm.cdc` placeholder there so libctru homebrew starts audio (`web/gaemboy3ds-worker.js:11`).
- Syncing to IndexedDB happens every 10 s (`:12`), when the page sends `{type:'sync'}`, and on
  `pagehide`.
- Save states, cheats and backup go through
  `{type:'command', id, action, ...}` → `{type:'response', id, ok, result|error}`
  (`:466-535`). Actions: `slots`, `save-state`/`load-state`/`delete-state` with `{slot: 1..3}`
  (stored at `saves/web-states/<gameKey>/slot-N.gb3dsstate`), `cheats`, `add-cheat`,
  `toggle-cheat`, `delete-cheat`, `export-saves` (returns a ZIP Blob), and `sync-saves`.
- Exported C functions: `_gb3ds_save_state_file` / `_gb3ds_load_state_file`
  (`frontend/gaemboy3ds_web.cpp:575-613`). A shader cache is also stored in `saves/`.

**Required headers.** Every response needs `Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin`
(`scripts/serve.py`). `.wasm` must be served as `application/wasm`. `web/coi-sw.js` is a
service-worker fallback for hosts that cannot set headers.

**URL options (their page).** None are required.
- `?sw`: software renderer.
- `?cpu=25..400`: CPU clock percent.
- `?shaders=sync` and `?stream=ring`: GL troubleshooting.
- `?args=a,b`: raw extra argv, for example `--io-selftest` or `--opt=key=value`.
- `?mute`; `?demo` / `?demo=3d`: boots `homebrew/SuperHaxagon.3dsx` or
  `homebrew/craftus_reloaded.3dsx`.

The page's build-time asset version is `?v=26` on its imports.

## Gaps and bugs seen

- The old UI (`gaemboy3ds-page.js`, `index.html`) is still Italian, and `bench-chrome.mjs`
  matches its status text `in esecuzione`. The engine's own strings are English (change 6).
- There is no pause, reset, or "load another game" without a page reload.
- The canvas size is hard-coded to 400×480 for GL, and core geometry changes are ignored.
- With `keepCopy: true`, ROMs of 32 MB or more are copied in full into OPFS and kept for later
  sessions; older copies are evicted LRU. That is several GB of browser storage per retail game.
  It is off by default (change 7). The 3.5 GB I/O test predates that and started such a copy.
- Each instance pre-spawns `hardwareConcurrency + 8` pthread workers (23 here) and reserves
  1 GB of initial shared memory (up to 4 GB). Upstream notes say iOS Safari can refuse that
  much memory.
- The frame loop paces itself with `sleep_until`, not with display vsync. In software mode, a
  heavy 3D title (Craftus world) runs at 57% speed even on an M5 Pro, so WebGL2 is the path
  that matters.
- `.cia` files are not loadable; `scripts/cia2cci.py` converts them offline. Encrypted retail
  dumps are rejected.
- The build is reproducible only against the pinned Azahar commit, and needs `--reconfigure`
  after you edit link flags. The patch set is large (2.7k lines, mostly in the GL renderer), so
  rebasing onto newer Azahar will take work.
