#!/bin/sh
set -eu
cargo build --locked --release --target wasm32-unknown-unknown --lib
bindgen=${WASM_BINDGEN:-wasm-bindgen}
"$bindgen" --target web --out-dir dist --out-name engine \
    target/wasm32-unknown-unknown/release/annihilator_engine.wasm
cp web/index.html web/viewer.js dist/
