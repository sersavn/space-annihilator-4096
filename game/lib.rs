#![forbid(unsafe_code)]

#[path = "crew/crew.rs"]
mod crew;
#[path = "ships/fleet.rs"]
pub mod fleet;
#[path = "ships/flight.rs"]
pub mod flight;
pub mod scene;
#[path = "ships/simulation.rs"]
pub mod simulation;
#[path = "ships/sortie.rs"]
pub mod sortie;

pub use crew::{Authority, Pilot};
pub use flight::{Command, Controls};
