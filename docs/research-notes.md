# Research notes (2026-11-28, before the build)

> Historical. Written before any code existed; the "no browser port exists" findings were already out of date. See ../README.md for the current state.

Notes from a planning session on 2026-11-28, kept for a future session. Nothing
is built yet. The goal is an open-source 3DS emulator that runs in a web page,
where users bring their own legally dumped games. It ships no ROMs, keys, BIOS
or system files.

## Where things stand (as of Nov 2026)

- No browser 3DS emulator that plays commercial games exists, as far as a web
  search could find. EmulatorJS has no 3DS core.
- The working 3DS emulators are native apps:
  - **Azahar** (https://github.com/azahar-emu/azahar), which took over Citra's
    code. GPLv2+. Runs on Windows, Linux, macOS and Android.
  - **Panda3DS** (https://github.com/wheremyfoodat/Panda3DS): high-level
    emulation, C++, with a libretro core and Android builds.
- No Emscripten or WASM port of either was found (check their issue trackers
  for "emscripten" / "wasm" before starting).
- Citra was shut down in March 2024 as part of Nintendo's settlement with the
  Yuzu developers.
- Proof that a JIT can run in the browser:
  - v86 (x86 → WASM).
  - Flycast WASM (Dreamcast, 2026). It hit 60 FPS by generating fresh
    WebAssembly modules at runtime.
    https://www.generationamiga.com/2026/08/01/dreamcast-emulation-in-your-browser-flycast-wasm-hits-60-fps/

## Why it's hard (versus the DS, which already works on shikhar.bio)

- **CPU:** the DS has a 67 MHz ARM9 and a 33 MHz ARM7, and melonDS can
  interpret them fast enough. The 3DS has a much faster ARM11 (two cores, four
  on the New 3DS). Full speed natively relies on dynarmic, a JIT that only
  outputs x86-64 or ARM64 code. A browser can't use that code.
- **GPU:** the PICA200 has programmable shaders, which are translated to GLSL.
  WebGL2 is GLES 3.0 minus things the renderer uses (texture buffer objects
  for lighting and fog lookup tables, maybe more).
- **Threads:** these need SharedArrayBuffer, which needs COOP/COEP headers.
  COEP can break third-party scripts, so the emulator should live on its own
  page or subdomain.
- **Games:** carts are 1–4 GB, too big to load into memory like DS games. They
  must stay on disk and be read in pieces as needed.
- **Encryption:** retail dumps are often encrypted. Users would need decrypted
  dumps from their own console. Unverified: Azahar may have dropped support
  for encrypted games. Panda3DS may accept user-supplied keys.

## Recommended base: Azahar

- It reportedly still has the old Citra **interpreter** ("DynCom"), so a WASM
  build can run with no JIT, slowly. Verify this in the current source.
- It has a **GLES renderer** (Android), which is the closest thing to WebGL2.
- It has **hardware vertex shaders** (PICA shaders → GLSL on the GPU), which
  suit a browser.
- Panda3DS is smaller and easier to hack on, but its CPU depends on dynarmic.
  It wouldn't run in a browser at all until a WASM backend exists. It's worth
  revisiting once that exists.

## Plan

### Phase 0: a 1–2 day spike (do this first)

1. Build Azahar with Emscripten, using the interpreter CPU and a minimal
   WebGL2 path. Software rendering is OK for the spike if the GL port gets in
   the way.
2. Boot **open-source homebrew**, not a commercial game. For example, a
   devkitPro / libctru example built as `.3dsx`.
3. Measure the interpreter's speed in Chrome on a fast desktop (emulated
   frames per second against 60).

Decision rule:
- About 10–15% of full speed or better: a JIT backend could plausibly reach
  100%, so continue.
- About 2%: rethink the approach.

### Phase 1: porting (weeks)

- **Graphics:** GLES renderer → WebGL2. Replace texture buffers with 2D
  textures and check every extension in use.
- **Files:** OPFS for games and saves. Use sync access handles in a worker so
  reads stay on demand.
- **Audio:** HLE DSP to WebAudio (AudioWorklet).
- **Threads:** pthreads via SharedArrayBuffer. Serve with
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp` (or `credentialless`).
- **Input:** keyboard, gamepad, and the touch screen on the bottom screen.

### Phase 2: the real work (months)

- Write a **WebAssembly backend for dynarmic**. dynarmic already lifts ARM to
  its own intermediate form. The new part is turning that into WASM modules
  while the game runs:
  - Batch hot blocks into one module per compile (instantiating modules is
    slow).
  - Link blocks through a shared function table.
  - Use shared memory for guest RAM.
  - Let cold code fall back to the interpreter.
- Study v86's and Flycast WASM's JITs first.
- This would help other projects too: anything on dynarmic could use it.
  Consider contributing it upstream.

### What to expect

- 2D and lighter 3D games at full speed on a fast desktop.
- Heavy 3D games probably still slow.
- Phones out of reach for now.

## Staying legally clean (not legal advice)

- Ship no ROMs, keys, BIOS, system files or shared fonts. Use open
  replacements where they exist.
- Ship no decryption or circumvention tools. Users bring decrypted dumps
  of their own games.
- Don't use Nintendo names, logos or branding.
- Publish the full source under the GPL, which Azahar's licence requires
  anyway.
- Emulators themselves have held up in US courts (Sony v. Connectix,
  Sony v. Bleem). Yuzu was in trouble over how it was tied to piracy.

## If it ever plugs into the portfolio

The portfolio (`~/Developer/portfolio`) already has a shared game player.
Read these first:

- **`src/os/apps/player.js`:** the shared player.
  - A console is a descriptor: id, name, shelf, exts, buttons, maxSave,
    screens(meta), start(opts), attach(ctx).
  - It provides the shelf, IndexedDB storage, saves, save states, the HOME
    suspend menu, and key rebinding (Controls).
- **`src/os/apps/nds.js`, `src/os/apps/nds-emu.js`:** the DS. It's the closest
  model: two screens, a touch screen, and an EmulatorJS melonDS build driven
  through `Module.cwrap`.
- **`src/os/apps/player-store.js`:** the IndexedDB shelf, with games keyed by
  SHA-256.
  - A 3DS version would need OPFS instead, because of the game sizes.
- **`src/os/keymap.js`:** keyboard bindings for each console.
- **Hosting:** Railway, served by Caddy. Adding COOP/COEP would affect the whole
  site, which is another reason to give the emulator its own path or subdomain.
