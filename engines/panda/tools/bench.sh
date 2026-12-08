#!/bin/sh
# bench.sh <cdp-port> <mode-label>   runs every test ROM in real time (25 s) and flat out (turbo), saves screenshots + stats
PORT=$1; MODE=$2
T=$(cd "$(dirname "$0")" && pwd)
OUT="$(cd "$T/../../.." && pwd)/build/panda/results"
B="http://127.0.0.1:8767/web/index.html"
mkdir -p "$OUT"
run() {   # name rom extra-realtime-steps fscript turboFrames
  name=$1; rom=$2; steps=$3; fs=$4; tf=$5
  echo "=== $name ($MODE) realtime"
  /usr/local/bin/node "$T/drive.mjs" "$PORT" "$B?rom=/test-roms/$rom&dev=1&gl=1&persist=0&name=$name" "$OUT/$name-$MODE" "${steps}wait:20,stats,diag,shot:dev" 1500 900
  echo "=== $name ($MODE) player"
  /usr/local/bin/node "$T/drive.mjs" "$PORT" "$B?rom=/test-roms/$rom&persist=0" "$OUT/$name-$MODE" "${steps}wait:12,stats,shot:player" 1280 800
  echo "=== $name ($MODE) turbo $tf frames"
  /usr/local/bin/node "$T/drive.mjs" "$PORT" "$B?rom=/test-roms/$rom&dev=1&gl=1&persist=0&turbo=1&frames=$tf&fscript=$fs&name=$name-turbo" "$OUT/$name-$MODE-turbo" "waitresult:180,shot:turbo-end" 1500 900
}
D=devkitpro-examples
run hello-world      $D/graphics__printing__hello-world.3dsx   ""  ""  1800
run simple_tri       $D/graphics__gpu__simple_tri.3dsx         ""  ""  1800
run textured_cube    $D/graphics__gpu__textured_cube.3dsx      ""  ""  1800
run toon_shading     $D/graphics__gpu__toon_shading.3dsx       ""  ""  1800
run fragment_light   $D/graphics__gpu__fragment_light.3dsx     ""  ""  1800
run stereoscopic_2d  $D/graphics__gpu__stereoscopic_2d.3dsx    ""  ""  1800
run superhaxagon     SuperHaxagon.3dsx      "wait:10,press:A,"                                 "A:700"                          3000
run craftus          craftus_reloaded.3dsx  "wait:8,touch:80:195,wait:2,touch:240:160,"        "T:480:10:80:195,T:600:10:240:160" 3000
