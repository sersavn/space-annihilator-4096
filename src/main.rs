#![forbid(unsafe_code)]
#[cfg(not(target_arch = "wasm32"))]
mod desktop;
#[cfg(not(target_arch = "wasm32"))]
mod session;
#[cfg(not(target_arch = "wasm32"))]
fn main() {
    use std::time::Duration;
    use winit::{
        dpi::PhysicalSize,
        event_loop::EventLoop,
        window::{Fullscreen, Window},
    };

    let duration = std::env::var("FLEET_SECONDS")
        .ok()
        .map(|s| Duration::from_secs(s.parse().expect("FLEET_SECONDS must be an integer")));
    let manual = std::env::args_os().any(|arg| arg == "--helm");
    let title = if manual {
        "Finch • W thrust / S brake / A D turn / P pilot / E seat"
    } else {
        "Annihilator • Movement"
    };
    let attrs = Window::default_attributes()
        .with_title(title)
        .with_inner_size(PhysicalSize::new(1920, 1080));
    let attrs = if std::env::var_os("FLEET_FULLSCREEN").is_some() {
        attrs.with_fullscreen(Some(Fullscreen::Borderless(None)))
    } else {
        attrs
    };
    let uncapped = std::env::var_os("FLEET_UNCAPPED").is_some();
    let mut app = desktop::App::new(attrs, duration, uncapped, manual);
    EventLoop::new()
        .expect("Create event loop")
        .run_app(&mut app)
        .expect("Run event loop");
}
#[cfg(target_arch = "wasm32")]
fn main() {}
