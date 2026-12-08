# engines/panda: Panda3DS in the browser (panda3ds-wasm)

A from-source WebAssembly build of the [Panda3DS](https://github.com/wheremyfoodat/Panda3DS) 3DS emulator, as done by
[panda3ds-wasm](https://github.com/gagarinyury/panda3ds-webxr) (GitHub repo `gagarinyury/panda3ds-webxr`, formerly
`panda3ds-wasm`). Guest ARM code is recompiled to WebAssembly at run time by a wasm32 backend for dynarmic, and the PICA200
GPU is drawn with WebGL2. Everything runs single-threaded on the page's main thread.

License: **GPL-3.0-or-later** (see `LICENSE`, copied unchanged from panda3ds-wasm). Credits: Panda3DS (wheremyfoodat and
contributors), dynarmic (merryhime, Azahar team), panda3ds-wasm (gagarinyury): the wasm32 JIT backend, the Emscripten
port, `web/web_main.cpp` and the web player `web/index.html`. Our own additions (`build.sh`, `serve.mjs`, `tools/`,
`patches/local-*`) are under the same license.

## What is here

| Path | What | Origin |
|---|---|---|
| `LICENSE` | GPL-3.0 text | panda3ds-wasm, unchanged |
| `patches/panda3ds-emscripten.patch` | Emscripten port of Panda3DS (`AlberWeb` target, GLES/WebGL2 fixes, kernel/FS/audio fixes) against Panda3DS `92e53d2` | panda3ds-wasm `20c5861`, unchanged |
| `patches/dynarmic-wasm32.patch` | the wasm32 JIT backend (`src/dynarmic/backend/wasm/`) against dynarmic `e77b1ba` | panda3ds-wasm `20c5861`, unchanged |
| `patches/local-panda3ds-0001-web-dir-and-libcxx-include.patch` | our two fixes (below) | ours |
| `web/web_main.cpp` | the C++ driver the page calls (`web_init`, `web_load`, `web_frame`, input, layout) | panda3ds-wasm `20c5861`, unchanged |
| `web/index.html` + icons/manifest | the web player (clean player + diagnostics layout) | panda3ds-wasm `20c5861`, unchanged |
| `scripts/` | upstream helper scripts for reference (`build-core.sh`, `serve-web.py`, `cdp-*.mjs`, `fetch-homebrew.py`, ...) and their `forks.md` | panda3ds-wasm `20c5861`, unchanged |
| `build.sh` | fetch + patch + build + stage | ours |
| `serve.mjs` | local server (COOP/COEP, Range, report sinks) on port 8767 | ours |
| `tools/` | Chrome DevTools Protocol drivers used for the measurements below | ours |

Why commit `20c5861` and not the repo HEAD (`52a57e0`): the last 9 commits of `panda3ds-webxr` replace `web/index.html`
with a three.js WebXR page loaded from unpkg, and that page calls `_web_set_3d_slider`, which is not in any published
`web_main.cpp` or patch. `20c5861` (18 Oct 2026) is the last commit with the 2D player that matches the published patches
and the README's "web player" description.

## Pinned sources

The project's docs say the core lives in the forks `gagarinyury/Panda3DS` (branch `wasm`) and `gagarinyury/dynarmic`
(branch `wasm32`). **Neither fork is public** (`git clone` gives "Repository not found"; they are not in the user's
repo list). The project also ships the full diff of both forks as generated patches (`scripts/regen-patches.sh`), so
we rebuild the same tree from upstream:

| Component | Repo | Commit |
|---|---|---|
| Panda3DS | https://github.com/wheremyfoodat/Panda3DS | `92e53d26b898eb89d865f8407460900a88e7c0fa` ("Add Linux aarch64 build (#839)", 3 Oct 2026) |
| dynarmic (submodule of the above) | https://github.com/azahar-emu/dynarmic | `e77b1ba0b7da7cbe93021b01a663acfe7c4dd516` |
| other Panda3DS submodules | as pinned by `92e53d2` | (e.g. SDL2 `f48a96a`, miniaudio `4a5b74b` 0.11.21, boost `ecfc47f`, cryptopp `4775a16`, fmt `e424e3f` 12.0.0) |
| panda3ds-wasm (patches, web player, scripts) | https://github.com/gagarinyury/panda3ds-webxr | `20c58616b7dc8247ec23a78989cc45c3f07f8917` |
| Emscripten | `~/emsdk` (shared, not re-activated) | emcc **7.0.1** (`ac0578743420bcbe9a4f77d0b6599c25f8d43702`) |
| CMake / Ninja | Homebrew | cmake 4.5.1, ninja |

Patch state: `panda3ds-emscripten.patch` was last regenerated in `6bf2686` (one commit before `20c5861`), so it matches
that player. It also changes `.gitmodules` to point dynarmic at the non-public fork; that is harmless because `fetch`
checks out submodules *before* applying the patch, but do not run `git submodule sync` in the patched tree.

## Build

```sh
cd /Users/shikharjoshi/Developer/web-3ds
engines/panda/build.sh fetch   # clone Panda3DS into third_party/Panda3DS, checkout 92e53d2, submodules, apply patches/
engines/panda/build.sh build   # emcmake + ninja into third_party/build-panda-wasm (sources ~/emsdk/emsdk_env.sh only)
engines/panda/build.sh stage   # copy AlberWeb.{js,wasm} + the player into build/panda/
node engines/panda/serve.mjs 8767
open "http://127.0.0.1:8767/web/index.html"   # clean player: open your own file
```

`build.sh all` does the three steps. `EMSDK=...` picks another emsdk, `JOBS=n` the parallelism,
`PANDA_SRC/PANDA_BUILD/PANDA_OUT` the directories. After `fetch`, the upstream-project state is staged in the git index
of both checkouts, so `git -C third_party/Panda3DS diff` shows only our local changes (that is how
`patches/local-panda3ds-*.patch` was made).

CMake flags (same as upstream `scripts/build-core.sh`, plus Ninja and our web dir):
`-DCMAKE_BUILD_TYPE=Release -DENABLE_VULKAN=OFF -DENABLE_METAL=OFF -DENABLE_DISCORD_RPC=OFF -DENABLE_LUAJIT=OFF
-DENABLE_RENDERDOC_API=OFF -DENABLE_FASTMEM=OFF -DENABLE_GIT_VERSIONING=OFF -DENABLE_WAYLAND=OFF -DENABLE_OPENGL=ON
-DOPENGL_PROFILE=OpenGLES -DDYNARMIC_USE_BUNDLED_EXTERNALS=ON -DPANDA_WASM_WEB_DIR=engines/panda/web`.
Link flags come from the patched `CMakeLists.txt` (`AlberWeb` target): `-sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=256MB
-sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=2MB -sFORCE_FILESYSTEM -lidbfs.js -sMIN/MAX_WEBGL_VERSION=2 --profiling-funcs`, no
pthreads.

Result:

| | |
|---|---|
| Clean build (fresh clone + patches, configure + 505 ninja steps, 15 cores) | **31 s** wall (174 s CPU). `fetch` (clone + all submodules) took 80 s |
| `AlberWeb.wasm` | 9,027,062 bytes (8.6 MiB), 2.5 MiB gzipped; keeps function names (`--profiling-funcs`) |
| `AlberWeb.js` | 133,016 bytes |
| Warnings | ~750 (deprecations in boost/toml11/etc.), no errors after the fix below |
| Reproducible? | A fresh fetch+build in another directory gave the same sizes; the wasm differs by ~570 bytes because absolute source paths (asserts/`__FILE__`) are embedded |

### Changes we had to make (all in `patches/local-panda3ds-0001-web-dir-and-libcxx-include.patch`)

1. **`src/core/renderer_gl/textures.cpp`: add `#include <vector>`.** The build failed with
   `no template named 'vector' in namespace 'std'` at line 251: the libc++ in Emscripten 7.0.1 no longer pulls
   `<vector>` in transitively. This was the only compile error.
2. **`CMakeLists.txt`: `PANDA_WASM_WEB_DIR` cache variable** (default `${CMAKE_SOURCE_DIR}/../web`, upstream's layout) so
   `AlberWeb` compiles `engines/panda/web/web_main.cpp` instead of requiring a `web/` directory next to the Panda3DS
   checkout. Not a bug fix, just our directory layout.

No changes to dynarmic, `web_main.cpp` or `index.html`. No other Emscripten version was needed (`~/emsdk-panda` was not
created).

## Serving

`node engines/panda/serve.mjs [8767]` serves `build/panda/` at `/` (the page is `/web/index.html`, it loads
`../build-core/AlberWeb.js`) and `test-roms/` at `/test-roms/`. It sends `Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Embedder-Policy: require-corp`, `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: no-store`,
answers `Range` requests with 206, and accepts the page's telemetry POSTs (`/live`, `/report`, `/report-png`) into
`build/panda/results/reports/` (the page only posts on `127.0.0.1`). `crossOriginIsolated` is `true` under it.

**The headers are not required by this build**: it has no pthreads and no `SharedArrayBuffer`; upstream deploys it to
Cloudflare Pages without COOP/COEP. They are there so the same server can host both engines. The page loads nothing
cross-origin, so COEP does not break it.

Useful URLs:
- `/web/index.html`: the clean player (open a file / drag & drop).
- `/web/index.html?rom=/test-roms/craftus_reloaded.3dsx`: boot a served file (fetch + stream into MEMFS; files over
  700 MB, or with `lazy=1`, are read lazily in 1 MB `Range` pieces).
- add `dev=1` for the diagnostics layout (fps, emulator ms, GPU ms, JIT stats, log); `turbo=1&frames=N` runs flat out
  and puts the result in `window.__result`; `persist=0` disables IndexedDB saves; `gl=0` uses the Null renderer and
  reads both framebuffers back to two 2D canvases.

## Test content

All open source, nothing commercial, no BIOS/firmware/keys:

| File (in `test-roms/`) | What | License / source |
|---|---|---|
| `devkitpro-examples/graphics__gpu__{simple_tri,textured_cube,toon_shading,fragment_light,stereoscopic_2d}.3dsx` | citro3d GPU samples | devkitPro 3ds-examples (Public Domain Mark), binaries from panda3ds-wasm `run/examples/` |
| `devkitpro-examples/graphics__printing__hello-world.3dsx` | libctru console hello world (CPU-drawn framebuffer) | same (panda3ds-wasm `run/ctr-hello.3dsx`) |
| `craftus_reloaded.3dsx` | Craftus Reloaded, a 3D voxel game (the heaviest test here) | MIT (put there by the Azahar agent; `test-roms/licenses/`) |
| `SuperHaxagon.3dsx` | Super Haxagon, 2D/3D vector game with music | GPL-3.0 (put there by the Azahar agent) |

`test-roms/devkitpro-examples/SOURCES.txt` has the hashes. devkitPro could not be used to build more examples (the
Docker daemon is not running and starting colima would change state outside the allowed directories).

## Measurements

Machine: Apple M5 Pro (15 cores), macOS 26.4, Google Chrome 157.0.8103.52, fresh `--user-data-dir` in the scratchpad.
WebGL renderer reported by the page: `ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro)` in both modes, i.e. **no
software GL fallback** even headless.

- **visible**: a normal Chrome window (`--use-angle=metal --enable-gpu`, plus `--disable-background-timer-throttling
  --disable-renderer-backgrounding --disable-backgrounding-occluded-windows`), 120 Hz display. Upstream's advice is to
  trust visible-window numbers for GPU cost.
- **headless**: `--headless=new --use-angle=metal --enable-gpu --ignore-gpu-blocklist`.

Each ROM ran three times per mode (`tools/bench.sh`): diagnostics layout for 20-30 s in real time; clean player for
12-20 s; then `turbo=1` for 1800/3000 frames. "emu ms" is the wall time of one `web_frame()` call (JIT + guest +
WebGL calls), averaged over the last 120 frames; "GPU ms" is `EXT_disjoint_timer_query_webgl2` per frame; "turbo fps"
is emulated frames per wall second with no frame limiter (higher = more headroom; the guest is idle in simple demos, so
those numbers are huge). Speed is the emulated frames per real second, target 59.8.

| ROM | Visible: speed / emu ms / GPU ms | Headless: speed / emu ms / GPU ms | Turbo fps (visible / headless) | Works? |
|---|---|---|---|---|
| hello-world | 60.5 / 0.15 / 0.09 | 60.8 / 0.18 / 0.10 | 2581 / 2593 | **Black screen with the GL renderer** (CPU-drawn console); correct with `gl=0` ("Hello World!", 520 lit px, Start exits) |
| simple_tri | 56.1-59.7 / 0.3-0.5 / 0.16 | 59.8-60.9 / 0.6-0.7 / 0.18 | 2196 / 2162 | yes |
| textured_cube | 60.1-60.5 / 0.3-1.0 / 0.15-0.19 | 56.3-57.1 / 0.75 / 0.19 | 2111 / 2151 | yes |
| toon_shading | 60.5-60.8 / 0.9-1.1 / 0.20 | 60.1-60.5 / 0.4-0.7 / 0.2 | 2070 / 2008 | yes |
| fragment_light | 59.9 / 0.9-1.1 / 0.18-0.25 | 60.0-60.5 / 0.3-0.8 / 0.18 | 2140 / 2101 | yes |
| stereoscopic_2d | 60.0-60.1 / 1.5-1.9 / 0.22-0.26 | 59.7-60.0 / 0.5 / 0.26 | 1473 / 1488 | yes |
| SuperHaxagon (title/menu, music) | 59.6-60.4 / 2.9-3.3 (max 14) / 0.22 | 59.0-59.6 / 2.0-2.2 / 0.24 | 985 / 935 | yes, audio level > 0 |
| Craftus Reloaded (title, then a new world) | 57.2-59.8 / 2.7-3.4 (max 6) / 0.45 | 59.7-60.1 / 2.7 / 0.48 | 679 / 646 | partly: see gaps |

Common to all: the first 1-10 frames take 80-220 ms each while the JIT compiles the first 1,000-3,000 blocks
("slow frames" 1-8 per run, labelled `jit` or `shader` by the page); 4-30 frames are dropped at boot ("late"); after
that every ROM holds 60 fps with the emulator using < 4 ms of the 16.7 ms budget. JIT: 1.6k-11k compiled blocks,
1.2-9 MB of generated wasm, compile cost 45-320 ms total. wasm memory stays at the initial 256 MB.

Nothing here is a heavy 3D load; upstream reports Super Mario 3D Land World 1-1 at 60 fps with 5.6-5.8 ms emulator time
and Mario Kart 7 at 6.6 ms in Chrome on an M-series Mac (their claim, not re-measured: no commercial games were used).

Input checked: keyboard/`press()` (Start exits hello-world; Y/B turn the Craftus camera), touch through
`Module._web_touch` and through **real mouse clicks on the canvas** (Craftus: "New World" then "Continue" opens the
software-keyboard applet, appID 0x401), circle pad via `_web_circle`. Loading checked three ways: `?rom=` URL, the
page's file input with a real file (`DOM.setFileInputFiles`, SuperHaxagon 22 MB), and a user `File` mounted lazily
through a `blob:` URL (see "Large files" below).

Screenshots (`build/panda/results/`, gitignored like the rest of `build/`):
`<rom>-visible-player.png` / `<rom>-headless-player.png` (clean player), `<rom>-{visible,headless}-dev.png`
(diagnostics), `<rom>-*-turbo-turbo-end.png`, `hello-world-headless-dev-null-renderer.png` (hello world via `gl=0`),
`craftus-visible-mouse-touch-{after-touch,in-world}.png`, `superhaxagon-visible-user-file-picker.png`,
`superhaxagon-visible-blob-lazy-player.png`. Raw logs: `bench-visible.log`, `bench-headless.log`.

## The engine's interface (for a custom frontend)

There is no JS API object or worker: the page *is* the frontend. It defines a global `var Module = {...}` before
loading the Emscripten glue `AlberWeb.js` (classic script, not modularized), then calls exported C functions.

**Startup** (`web/index.html`)
- `Module` config at `web/index.html:429-447`: `canvas` = the `#gl` canvas, `print/printErr/onAbort` hooks, `preRun`
  mounts IDBFS (`:436-441`), copies `env=` pairs into `Module.ENV` (`:442`), writes `/config.toml` (`:444`; renderer
  `opengl` or `null`, layout, `EnableShaderJIT = false`, audio on/off, `DSPEmulation = "HLE"`). `onRuntimeInitialized`
  (`:446`) stubs `_ma_device__on_notification_unlocked` and calls `start()`.
- `start()` (`:774`): sizes `#gl` and calls `Module._web_init(useGL, GLW, GLH)` (`:779`) which creates the WebGL2
  context on `#gl` itself (`web/web_main.cpp:54-77`: no alpha, depth+stencil, no AA, high-performance,
  `preserveDrawingBuffer` only with `env=GL_PRESERVE:1`). The emulator must create the context; don't call
  `getContext` first with other attributes.
- Boot a file: write it into MEMFS and call `Module.ccall('web_load', 'number', ['string'], [path])`
  (`web/web_main.cpp:79-83`; `bootRom` at `web/index.html:574`). The extension of `path` selects the loader.
  `bootRom` also writes a zero-filled 256 KB `/libsdl/Alber/rom/SDMC/3ds/dspfirm.cdc` (`:575-578`) so ndsp homebrew
  starts, and can copy extra SD files (`sd=url@dest`).
- From a user `File` (`:785-791`, also drag & drop `:794-802`): `loadRomBuffer(await file.arrayBuffer(), file.name)`
  (`:562`) writes it to `/rom.<ext>`. That holds the whole file in JS **and** MEMFS (2x the ROM size at peak).
- From a URL (`loadRomUrl`, `:634`): streams into a preallocated MEMFS file; above 700 MB (or `lazy=1`) it uses
  `loadRomLazy(url, size)` (`:610-632`), which replaces the MEMFS node's `contents` with a Proxy that fetches 1 MB pieces
  with **synchronous** `XMLHttpRequest` + `Range` and keeps an LRU of 160 pieces (`cache=`).

**Large files: user File without copying** (tested): `loadRomLazy(URL.createObjectURL(file), file.size)` works as is in
Chrome 157, because a synchronous XHR with `Range` on a `blob:` URL returns 206 (`tools/blob-lazy.js`; SuperHaxagon
booted and ran at 60 fps this way). One required change for a frontend: `loadRomLazy` takes the guest extension from the
URL, and a `blob:` URL has none, so it falls back to `.3dsx`; pass the extension in (e.g. `.3ds`) when you adapt it.
Sync XHR on the main thread is deprecated but still allowed; the reads happen inside `web_frame()` and stall the frame.

**Frame loop**: JS owns it. `tick()` (`:987`) runs `runFrame()` (`:951`) which calls `Module._web_frame()`
(`web/web_main.cpp:85-89`: publishes HID state, runs one emulated frame, returns 0 when the guest exits). Desktop uses a
timer pace, phones `requestAnimationFrame` (`:298`); fixed step `FRAME_MS = 1000/59.83` (`:310`), at most 3 frames per
tick, debt dropped (`:993-1009`). Everything (JIT compilation via `new WebAssembly.Module`, guest code, WebGL) runs on
the **main thread**; there is no worker and no OffscreenCanvas.

**Video**: **one canvas** (`#gl`, WebGL2). The core's own final blit draws both screens into it according to Panda's
screen layout: `web_layout(w, h, layout, topShare)` (`web/web_main.cpp:110-121`; layout 0 = top above bottom, 1 =
flipped, 2 = side by side, 3 = side by side flipped; `topShare` 0.5-0.8) sets the output size, and
`web_layout_rect(i)` (`:122`) returns the bottom screen's rectangle (x, y, w, h) in canvas pixels for touch mapping.
The page's `applyLayout()` (`web/index.html:277-295`) picks a layout per window shape and DPR. Native sizes: top
400x240, bottom 320x240; the defaults are a 400x480 (stacked, bottom centred at x 40) or 720x240 (side by side) canvas.
With `gl=0` the Null renderer is used and `web_screen(top)` (`web/web_main.cpp:124`, conversion at `:22-50`) returns a
pointer to an RGBA buffer (400x240 or 320x240) that the page copies into two 2D canvases (`draw()`,
`web/index.html:453-461`); that is the only path that shows CPU-drawn framebuffers.

**Input** (all on `Module`, call any time after `web_init`):
- `_web_key(mask, down)` (`web/web_main.cpp:92`): HID bits A=1, B=2, Select=4, Start=8, Right=16, Left=32, Up=64,
  Down=128, R=256, L=512, X=1024, Y=2048 (`web/index.html:489`; ZL/ZR bits exist in `include/services/hid.hpp`
  but are not wired; no C-stick, no Home button).
- `_web_circle(x, y)` (`:100`): -156..156 each axis, +y = up. The page maps arrow keys to both D-pad bits and the circle
  pad (`updateCirclePad`, `web/index.html:500`), the on-screen stick saturates at 60 % radius (`:526-536`), gamepads
  (standard mapping, left stick) are polled every 8 ms (`:882-889`).
- `_web_touch(x, y, down)` (`:96`): bottom-screen pixels 0..319 x 0..239; `down=0` releases. Mapping from pointer
  events through `web_layout_rect` is in `touchAt()` (`web/index.html:538-545`); release is delayed 50 ms so the
  guest's HID poll sees short taps (`:551-557`).
- State is latched; `web_frame()` publishes it once per frame (like the SDL frontend).

**Audio**: Panda's HLE DSP + miniaudio's Web Audio backend (a `ScriptProcessorNode` on the main thread, 32768 Hz). The
page hooks `createScriptProcessor` to find the `AudioContext`, resumes it on the first pointer/key event and keeps an
analyser for the level meter (`web/index.html:408-427`). Audio is off when `turbo=1` or `audio=0`. Measured: SuperHaxagon
shows a non-zero level (0.014-0.053 RMS) in both modes.

**Saves / persistence**: Panda keeps per-game data under `SDL_GetPrefPath` = `/libsdl/Alber/<rom file stem>/`
(`SaveData/`, `SDMC/`, ext save data). The player always names the guest file `/rom.<ext>`, so **every game shares
`/libsdl/Alber/rom/`**, and only that directory is mounted on IDBFS (`web/index.html:437`), synced every 4 s and on
`pagehide`/`visibilitychange`. A frontend should give each game a unique stem (title ID or file hash) and mount IDBFS on
`/libsdl/Alber`. **No save states** (Panda has none). Keys for encrypted dumps would be read from
`/libsdl/Alber/sysdata/aes_keys.txt` and `seeddb.bin` if present; the page never writes them (and we must not ship them).

**Formats** (`Emulator::loadROM`, `third_party/Panda3DS/src/emulator.cpp:254-264`, extension-based): `.3dsx`; `.elf`
/`.axf`; `.3ds`/`.cci` (NCSD); `.cxi`/`.app`/`.ncch` (NCCH). Not `.cia`, not `.zip`/`.7z`. Encrypted NCCH only with
user-supplied `aes_keys.txt` (and `seeddb.bin` for seeded titles); otherwise dumps must be decrypted. The page's file
input accepts `.3ds,.cxi,.cci,.3dsx,.elf`.

**Headers**: none required (no `SharedArrayBuffer`). Serve `.wasm` as `application/wasm`; serve ROM URLs with
`Range`/`HEAD` support if you want lazy loading. Memory: 256 MB initial, grows to 2 GB max (wasm32).

**Diagnostics you can read** (globals in the page): `frames`, `fpsNow`, `frameMs[]`, `gpuMs[]`, `presentHz`,
`hitchStats`, `mem()` (`web/index.html:451`), `Module.jit.impls[0]` (block count, bytes, flushes) and `Module.jit.t`
(JIT ms by phase, set by EM_JS code in `third_party/Panda3DS/third_party/dynarmic/src/dynarmic/backend/wasm/a32_interface.cpp`).

## Gaps, bugs and things to know

- **CPU-drawn framebuffers are black with the WebGL renderer.** libctru console apps (hello-world) and anything that
  writes pixels with the CPU show nothing on `#gl`; the same ROM is correct with `gl=0`. Panda's GL renderer only
  presents framebuffers it rendered itself. A frontend would need a fallback (e.g. `web_screen()` + texture upload when
  the guest presented a buffer the GPU never wrote).
- **Craftus Reloaded renders only partly**: the sky, sky clear colour and clouds draw, menus and in-world input work
  (touch opens the keyboard applet, a world gets created, the camera turns), but GUI sprites (logo, bottom-screen menu,
  inventory icons) and terrain are missing. The log shows `Zero-width texture copy`: Craftus uploads its textures
  smaller than 64 px with `C3D_SyncTextureCopy(..., 0, ..., 0, size, 8)`, which Panda's `RendererGL::textureCopy`
  drops (`third_party/Panda3DS/src/core/renderer_gl/renderer_gl.cpp:984-990`); larger textures go through display
  transfers. That explains at most part of it. Most likely a Panda core/renderer issue rather than the wasm JIT, but not
  compared with native Panda3DS.
- SuperHaxagon's bottom screen is black in our runs (not checked against real hardware whether it draws one).
- The player always mounts the game as `/rom.<ext>`, so saves of different games collide (see above).
- User files are read fully into memory (2x size at peak) unless you use the blob-URL lazy path.
- First seconds of every ROM: 80-220 ms frames while the JIT warms up; upstream reports 0.3-1 s hitches on new shaders
  in big games, and the first ~500 frames of big games stutter.
- No save states, no `.cia`, no C-stick/ZL/ZR/Home, no worker (the main thread is busy 1-4 ms per frame here, much more in
  big games).
- Upstream notes the five homebrew examples that stop on Panda `[FATAL]` (e.g. sockets), Smash Bros black screens,
  WebKit (Safari/iOS) slower in heavy 3D. We tested Chrome only.
- `web/index.html` still contains upstream's iOS-app bridges, probes, draw benchmark (`env=BENCH_DRAWS:1`) and replay
  tooling; a custom frontend only needs `Module` setup, `web_init/web_load/web_frame`, input and layout calls.
