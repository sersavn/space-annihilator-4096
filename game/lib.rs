#![forbid(unsafe_code)]

#[path = "crew/crew.rs"]
mod crew;
#[path = "ships/fleet.rs"]
pub mod fleet;
#[path = "ships/flight.rs"]
pub mod flight;
#[path = "crew/interior.rs"]
pub mod interior;
pub mod scene;
#[path = "ships/simulation.rs"]
pub mod simulation;
#[path = "ships/sortie.rs"]
pub mod sortie;

pub use crew::{Authority, Pilot};
pub use flight::{Command, Controls};

#[cfg(test)]
#[path = "crew/interior_tests.rs"]
mod interior_tests;
