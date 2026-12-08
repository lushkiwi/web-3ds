#!/usr/bin/env bash
# Copies the built Azahar engine (engines/azahar/scripts/build.sh -> third_party/build-azahar-wasm)
# and its worker-side JS into web/public/engine/, where the page loads it from unbundled.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$ROOT/third_party/build-azahar-wasm/bin/Release"
[ -f "$BIN/gaemboy3ds.wasm" ] || BIN="$ROOT/build/azahar"
OUT="$ROOT/web/public/engine"
mkdir -p "$OUT"
cp "$BIN/gaemboy3ds.js" "$BIN/gaemboy3ds.wasm" "$OUT/"
for f in gaemboy3ds-worker.js gaemboy3ds-audio.js gaemboy3ds-rommirror.js gaemboy3ds-archive.js gaemboy3ds-microphone.js; do
  cp "$ROOT/engines/azahar/web/$f" "$OUT/"
done
cp "$ROOT/engines/azahar/LICENSE" "$OUT/LICENSE.txt"
echo "engine staged in $OUT ($(du -sh "$OUT" | cut -f1))"
