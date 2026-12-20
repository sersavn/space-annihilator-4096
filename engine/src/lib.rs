#![forbid(unsafe_code)]
//! Fixed-step rigid motion. No platform clock, game assets or graphics dependencies.
pub mod coordinates;
mod inertia;
pub mod movement;
pub mod timing;
