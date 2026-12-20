#!/bin/sh
set -eu
cargo build --locked --release --target wasm32-unknown-unknown --lib
bindgen=${WASM_BINDGEN:-wasm-bindgen}
"$bindgen" --target web --out-dir dist --out-name engine \
    target/wasm32-unknown-unknown/release/annihilator_engine.wasm
cp web/index.html web/viewer.js dist/
mkdir -p dist/assets/ships dist/vendor
cp assets/ships/*.json dist/assets/ships/
cp -R web/hangar dist/
cp node_modules/three/build/three.core.js node_modules/three/build/three.module.js dist/vendor/
cp node_modules/three/examples/jsm/controls/OrbitControls.js node_modules/three/LICENSE dist/vendor/
