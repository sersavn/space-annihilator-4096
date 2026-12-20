#![forbid(unsafe_code)]
//! Fixed-step rigid motion. No platform clock, game assets or graphics dependencies.
#[path = "simulation/coordinates/coordinates.rs"]
pub mod coordinates;
#[path = "core/entity/entity.rs"]
pub mod entity;
#[path = "simulation/physics/hull.rs"]
pub mod hull;
#[path = "simulation/physics/inertia.rs"]
mod inertia;
#[path = "simulation/movement/movement.rs"]
pub mod movement;
#[path = "core/diagnostics/telemetry.rs"]
pub mod telemetry;
#[path = "core/time/timing.rs"]
pub mod timing;
