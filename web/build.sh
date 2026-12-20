#!/bin/sh
set -eu
cargo build --locked --release --target wasm32-unknown-unknown --lib
bindgen=${WASM_BINDGEN:-target/setup/wasm-bindgen}
if [ ! -x "$bindgen" ]; then bindgen=${WASM_BINDGEN:-wasm-bindgen}; fi
out=${WEB_DIST:-dist}
"$bindgen" --target web --out-dir "$out" --out-name engine \
    target/wasm32-unknown-unknown/release/annihilator_engine.wasm
mkdir -p "$out/assets/ships" "$out/vendor" "$out/hangar"
mkdir -p "$out/config"
cp config/client.toml "$out/config/"
cp web/index.html web/performance.css "$out/"
cp assets/ships/*.json "$out/assets/ships/"
cp web/hangar/benchmark.html web/hangar/index.html web/hangar/style.css "$out/hangar/"
for folder in engine/platform/browser engine/platform/input engine/presentation/* game/ships; do
    for asset in "$folder"/*.js "$folder"/*.mjs "$folder"/*.json; do
        if [ -f "$asset" ]; then
            mkdir -p "$out/$folder"
            cp "$asset" "$out/$folder/"
        fi
    done
done
cp node_modules/three/build/three.core.js node_modules/three/build/three.module.js "$out/vendor/"
cp node_modules/three/examples/jsm/controls/OrbitControls.js node_modules/three/LICENSE "$out/vendor/"

WASM_BINDGEN="$bindgen" sh benchmarks/rapier/assets.sh "$out"
