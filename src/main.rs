#![forbid(unsafe_code)]
#[cfg(not(target_arch = "wasm32"))]
mod desktop;
#[cfg(not(target_arch = "wasm32"))]
fn main() {
    desktop::run();
}
#[cfg(target_arch = "wasm32")]
fn main() {}
