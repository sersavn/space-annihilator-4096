#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
export WASM_BINDGEN=${WASM_BINDGEN:-target/setup/wasm-bindgen}
if [ ! -x "$WASM_BINDGEN" ]; then WASM_BINDGEN=wasm-bindgen; fi
WEB_DIST=target/rapier/site sh web/build.sh
