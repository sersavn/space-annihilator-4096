#![forbid(unsafe_code)]

#[cfg(target_arch = "wasm32")]
#[path = "browser/browser.rs"]
mod browser;

mod player;
pub use player::Player;
pub use space_game::{flight, formation, simulation, sortie, Authority, Command, Controls, Pilot};
