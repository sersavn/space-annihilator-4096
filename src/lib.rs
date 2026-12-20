#![forbid(unsafe_code)]

#[cfg(target_arch = "wasm32")]
mod browser;
mod telemetry;

mod player;
pub use player::Player;
pub use space_game::{flight, simulation, sortie, Authority, Command, Controls, Pilot};
