#!/bin/sh
set -eu
out=$1
cargo build --manifest-path benchmarks/rapier/Cargo.toml --target-dir target/rapier --locked --release --lib --target wasm32-unknown-unknown
mkdir -p "$out/rapier"
"$WASM_BINDGEN" --target web --out-dir "$out/rapier" --out-name physics target/rapier/wasm32-unknown-unknown/release/fleet_rapier.wasm
cp benchmarks/rapier/index.html benchmarks/rapier/app.js benchmarks/rapier/worker.js benchmarks/rapier/catalog.mjs "$out/rapier/"
cp benchmarks/rapier/pilot*.js benchmarks/rapier/pilot.html "$out/rapier/"
