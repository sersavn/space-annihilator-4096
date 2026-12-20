//! Fixed-step movement only. Positions use metres, velocities use metres per second.
#[cfg(not(target_arch = "wasm32"))]
use rayon::prelude::*;
use serde::Deserialize;

pub const HZ: u64 = 60;
pub const COUNT: usize = 4096;
#[derive(Deserialize)]
struct Scenario {
    simulation: Settings,
    features: std::collections::BTreeMap<String, bool>,
}
#[derive(Deserialize)]
struct Settings {
    ships: usize,
    world_size_km: u32,
    tick_rate_hz: u64,
    seed: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ship {
    pub id: u32,
    pub side: u32,
    pub position: [f32; 3],
    pub velocity: f32,
}

pub struct World {
    ships: Vec<Ship>,
    extent: f32,
    tick: u64,
}

impl World {
    pub fn movement() -> Result<Self, String> {
        Self::from_profile(include_str!("../config/match.toml"))
    }

    fn from_profile(profile: &str) -> Result<Self, String> {
        let scenario: Scenario = toml::from_str(profile).map_err(|e| e.to_string())?;
        let settings = scenario.simulation;
        if settings.ships != COUNT
            || settings.tick_rate_hz != HZ
            || settings.world_size_km != 50
            || scenario.features.get("movement") != Some(&true)
            || scenario.features.iter().any(|(k, v)| k != "movement" && *v)
        {
            return Err("Expected movement only, 4096 ships, 50 km and 60 Hz".into());
        }
        let extent = settings.world_size_km as f32 * 1000.;
        let ships = (0..COUNT as u32)
            .map(|id| formation(id, settings.seed))
            .collect();
        Ok(Self {
            ships,
            extent,
            tick: 0,
        })
    }

    pub fn ships(&self) -> &[Ship] {
        &self.ships
    }
    pub fn tick(&self) -> u64 {
        self.tick
    }

    pub fn step(&mut self) {
        let extent = self.extent;
        let advance = |ship: &mut Ship| {
            let z = &mut ship.position[2];
            *z += ship.velocity / HZ as f32;
            if *z >= extent * 0.5 {
                *z -= extent;
            }
            if *z < -extent * 0.5 {
                *z += extent;
            }
        };
        #[cfg(not(target_arch = "wasm32"))]
        self.ships
            .par_iter_mut()
            .with_min_len(256)
            .for_each(advance);
        #[cfg(target_arch = "wasm32")]
        self.ships.iter_mut().for_each(advance);
        self.tick += 1;
    }
}

// Stagger opposing lanes by half a pitch. Each wing keeps its own speed.
fn formation(id: u32, seed: u32) -> Ship {
    let side = id % 2;
    let sign = 1. - 2. * side as f32;
    let lane = id / 2 % 64;
    let rank = id / 128;
    let wing = lane / 8;
    let hash = seed.wrapping_add(wing).wrapping_mul(2654435761);
    let x = (lane as f32 - 31.5) * 420. + sign * 105. + (wing as f32 - 3.5) * 260.;
    let y = ((hash >> 24) as f32 - 128.) * 4.;
    let wedge = (lane as f32 % 8. - 3.5).abs() * 235.;
    let z = sign
        * (1750. + rank as f32 * 625. + (rank / 8) as f32 * 500. + wedge + (hash % 650) as f32);
    Ship {
        id,
        side,
        position: [x, y, z],
        velocity: -sign * (720. + (hash % 5) as f32 * 60.),
    }
}

// Local flight plane in metres. +X is starboard, -Z is forward at zero yaw.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Controls {
    pub thrust: bool,
    pub brake: bool,
    pub left: bool,
    pub right: bool,
}

#[derive(Default)]
pub(crate) struct Flight {
    pub controls: Controls,
    pub position: glam::DVec2,
    pub velocity: glam::DVec2,
    pub yaw: f64,
    tick: u64,
}

impl Flight {
    // Intact story Finch, measured via shipStats at the intercept.
    const POWER: f64 = 432_000.0 / 68_235.0 / 6.0;

    fn step(&mut self) {
        let dt = 1.0 / HZ as f64;
        let input = self.controls;
        // The 5 × 7.5 m hull gives yawFactor = min(1, 100 / (5² + 7.5²)) = 1.
        let turn = i32::from(input.right) - i32::from(input.left);
        self.yaw += turn as f64 * 1.2 * Self::POWER * dt;
        let previous = self.velocity;
        if input.brake {
            let speed = previous.length();
            let loss = 8.0 * Self::POWER * dt;
            self.velocity = if speed <= loss {
                glam::DVec2::ZERO
            } else {
                previous * (1.0 - loss / speed)
            };
        } else if input.thrust {
            let (sin, cos) = self.yaw.sin_cos();
            self.velocity += glam::DVec2::new(sin, -cos) * (6.0 * Self::POWER * dt);
        }
        self.position += (previous + self.velocity) * (dt / 2.0);
        self.tick += 1;
    }
}

pub(crate) enum Scene {
    Movement(World),
    Manual(Flight),
}

impl Scene {
    pub fn tick(&self) -> u64 {
        match self {
            Self::Movement(world) => world.tick(),
            Self::Manual(ship) => ship.tick,
        }
    }

    pub fn step(&mut self) {
        match self {
            Self::Movement(world) => world.step(),
            Self::Manual(ship) => ship.step(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn movement_and_wrap() {
        let mut world = World::movement().unwrap();
        assert_eq!(world.ships().len(), 4096);
        assert_eq!(world.ships().iter().filter(|s| s.side == 0).count(), 2048);
        let before = world.ships.clone();
        for _ in 0..60 {
            world.step();
        }
        for (a, b) in before.iter().zip(world.ships()) {
            assert_eq!(a.position[2] + a.velocity, b.position[2]);
            assert!(b.position.iter().all(|v| v.abs() < 25000.));
        }
        world.ships[0].position[2] = -24999.;
        world.ships[1].position[2] = 24999.;
        world.step();
        assert!(world.ships[0].position[2] > 24980.);
        assert!(world.ships[1].position[2] < -24980.);
    }
    #[test]
    fn reject_unsupported_features() {
        let bad = include_str!("../config/match.toml").replace("weapons = false", "weapons = true");
        assert!(World::from_profile(&bad).is_err());
    }
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn same_snapshot_across_pools() {
        let run = |n| {
            rayon::ThreadPoolBuilder::new()
                .num_threads(n)
                .build()
                .unwrap()
                .install(|| {
                    let mut world = World::movement().unwrap();
                    for _ in 0..120 {
                        world.step();
                    }
                    world.ships
                })
        };
        assert_eq!(run(1), run(6));
    }

    fn fly(ship: &mut Flight, ticks: u64) {
        for _ in 0..ticks {
            ship.step();
        }
    }

    #[test]
    fn finch_matches_manual_reference_at_60_hz() {
        // reference/helm.json, fixedSteps. Allow 1 nm and 1 nm/s for decimal rounding.
        let mut ship = Flight::default();
        ship.controls.thrust = true;
        fly(&mut ship, 42);
        assert!((-ship.velocity.y - 4.431743240273).abs() < 1e-9);
        assert!((-ship.position.y - 1.551110134095).abs() < 1e-9);
        ship.controls = Controls {
            brake: true,
            ..Default::default()
        };
        fly(&mut ship, 48);
        assert_eq!(ship.velocity, glam::DVec2::ZERO);
        assert!((-ship.position.y - 2.714735839379).abs() < 1e-9);
        assert_eq!(ship.tick, 90);
    }

    #[test]
    fn turning_preserves_momentum_and_brakes_stop_both_axes() {
        let mut ship = Flight::default();
        ship.controls.thrust = true;
        fly(&mut ship, 60);
        let velocity = ship.velocity;
        ship.controls = Controls {
            right: true,
            ..Default::default()
        };
        fly(&mut ship, 60);
        assert_eq!(ship.velocity, velocity);
        assert!((ship.yaw - 1.266212354364).abs() < 1e-9);
        ship.controls = Controls {
            thrust: true,
            ..Default::default()
        };
        fly(&mut ship, 60);
        assert!(ship.velocity.x > 0.0 && ship.velocity.y < velocity.y);
        ship.controls.brake = true;
        fly(&mut ship, 180);
        assert_eq!(ship.velocity, glam::DVec2::ZERO);
        let position = ship.position;
        fly(&mut ship, 1);
        assert_eq!(ship.position, position);
    }
}
