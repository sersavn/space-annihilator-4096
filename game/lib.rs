#![forbid(unsafe_code)]

#[path = "ships/blueprint.rs"]
mod blueprint;
#[path = "crew/crew.rs"]
mod crew;
#[path = "crew/deck.rs"]
mod deck;
#[path = "ships/fleet.rs"]
pub mod fleet;
#[path = "ships/flight.rs"]
pub mod flight;
#[path = "ships/flight_frame.rs"]
pub mod flight_frame;
#[path = "crew/interior.rs"]
pub mod interior;
pub mod scene;
#[path = "ships/simulation.rs"]
pub mod simulation;
#[path = "ships/sortie.rs"]
pub mod sortie;
#[path = "ships/world3d.rs"]
pub mod world3d;

pub use crew::{Authority, Pilot};
pub use flight::{Command, Controls};

#[cfg(test)]
#[path = "crew/interior_tests.rs"]
mod interior_tests;

#[path = "ships/formation.rs"]
pub mod formation;
#[cfg(test)]
#[path = "ships/world3d_tests.rs"]
mod world3d_tests;
