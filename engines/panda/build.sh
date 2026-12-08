#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# web-3ds: reproducible build of the panda3ds-wasm core (Panda3DS + dynarmic wasm32 JIT backend) and the web player.
#
#   engines/panda/build.sh fetch   # clone upstream Panda3DS + submodules at the pinned commits, apply patches/
#   engines/panda/build.sh build   # emcmake configure + build AlberWeb (needs emsdk; see EMSDK below)
#   engines/panda/build.sh stage   # copy the player + core into build/panda/
#   engines/panda/build.sh all     # all three
#
# Env: EMSDK (default ~/emsdk; only `emsdk_env.sh` is sourced, nothing is activated), JOBS (default: all cores),
#      PANDA_SRC / PANDA_BUILD / PANDA_OUT to override third_party/Panda3DS, third_party/build-panda-wasm, build/panda.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="${PANDA_SRC:-$ROOT/third_party/Panda3DS}"
BLD="${PANDA_BUILD:-$ROOT/third_party/build-panda-wasm}"
OUT="${PANDA_OUT:-$ROOT/build/panda}"

# Pinned commits (see README.md). The gagarinyury/Panda3DS `wasm` and gagarinyury/dynarmic `wasm32` forks named in the
# panda3ds-wasm docs are not public, so we rebuild their state from upstream + the generated patches the project ships.
PANDA_URL=https://github.com/wheremyfoodat/Panda3DS.git
PANDA_COMMIT=92e53d26b898eb89d865f8407460900a88e7c0fa      # "Add Linux aarch64 build (#839)", pins dynarmic e77b1ba
DYNARMIC_COMMIT=e77b1ba0b7da7cbe93021b01a663acfe7c4dd516   # azahar-emu/dynarmic, submodule of the commit above

fetch() {
  if [ ! -d "$SRC/.git" ]; then
    git clone "$PANDA_URL" "$SRC"
  fi
  git -C "$SRC" checkout -q "$PANDA_COMMIT"
  git -C "$SRC" submodule update --init --recursive --jobs 8
  [ "$(git -C "$SRC/third_party/dynarmic" rev-parse HEAD)" = "$DYNARMIC_COMMIT" ] || { echo "dynarmic is not at $DYNARMIC_COMMIT"; exit 1; }
  if git -C "$SRC" diff --cached --quiet && git -C "$SRC" diff --quiet; then
    git -C "$SRC" apply "$HERE/patches/panda3ds-emscripten.patch"
    git -C "$SRC/third_party/dynarmic" apply "$HERE/patches/dynarmic-wasm32.patch"
    # stage the upstream-project state so `git diff` in the checkouts shows only our local changes
    git -C "$SRC" add -A; git -C "$SRC/third_party/dynarmic" add -A
    for p in "$HERE"/patches/local-panda3ds-*.patch; do [ -f "$p" ] && git -C "$SRC" apply "$p"; done
    for p in "$HERE"/patches/local-dynarmic-*.patch; do [ -f "$p" ] && git -C "$SRC/third_party/dynarmic" apply "$p"; done
  else
    echo "Panda3DS checkout already has changes; not re-applying patches"
  fi
}

build() {
  # shellcheck disable=SC1091
  . "${EMSDK:-$HOME/emsdk}/emsdk_env.sh" >/dev/null 2>&1
  emcc --version | head -1
  emcmake cmake -S "$SRC" -B "$BLD" -G Ninja -DCMAKE_BUILD_TYPE=Release \
    -DENABLE_VULKAN=OFF -DENABLE_METAL=OFF -DENABLE_DISCORD_RPC=OFF -DENABLE_LUAJIT=OFF \
    -DENABLE_RENDERDOC_API=OFF -DENABLE_FASTMEM=OFF -DENABLE_GIT_VERSIONING=OFF -DENABLE_WAYLAND=OFF \
    -DENABLE_OPENGL=ON -DOPENGL_PROFILE=OpenGLES -DDYNARMIC_USE_BUNDLED_EXTERNALS=ON \
    -DPANDA_WASM_WEB_DIR="$HERE/web"
  cmake --build "$BLD" --target AlberWeb -j "${JOBS:-$(sysctl -n hw.ncpu 2>/dev/null || nproc)}"
  ls -l "$BLD/AlberWeb.js" "$BLD/AlberWeb.wasm"
}

stage() {
  mkdir -p "$OUT/build-core" "$OUT/web"
  cp "$BLD/AlberWeb.js" "$BLD/AlberWeb.wasm" "$OUT/build-core/"
  # the page loads ../build-core/AlberWeb.js, so it lives in web/ next to build-core/ (same layout as upstream)
  for f in index.html icon.svg manifest.webmanifest apple-touch-icon.png icon-192.png icon-512.png route-title.txt; do cp "$HERE/web/$f" "$OUT/web/"; done
  cp "$HERE/LICENSE" "$OUT/"
  ls -l "$OUT/build-core"
}

case "${1:-all}" in
  fetch) fetch ;;
  build) build ;;
  stage) stage ;;
  all) fetch; build; stage ;;
  *) echo "usage: $0 fetch|build|stage|all"; exit 2 ;;
esac
