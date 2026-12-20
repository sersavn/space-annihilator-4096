//! Independent 3D bodies only. Inputs are a snapshot in stable ship order.
#[cfg(not(target_arch = "wasm32"))]
use rayon::prelude::*;
use space_core::{
    movement::{Body, MotionCommand, Throttle},
    timing::TickRate,
};

const ROLL_RATE: f64 = std::f64::consts::FRAC_PI_2;
const SIDE_SPEED: f64 = 5.;

pub fn pilot_command(throttle: i8, side: i8, roll: i8) -> MotionCommand {
    MotionCommand {
        throttle: match throttle.cmp(&0) {
            std::cmp::Ordering::Greater => Throttle::Burn,
            std::cmp::Ordering::Less => Throttle::Brake,
            std::cmp::Ordering::Equal => Throttle::Coast,
        },
        lateral_mps: side.signum() as f64 * SIDE_SPEED,
        roll_rad_per_sec: roll.signum() as f64 * ROLL_RATE,
    }
}

/// Advance a full tick or reject the input before any body moves.
pub fn step(ships: &mut [Body], commands: &[MotionCommand]) -> Result<(), &'static str> {
    step_at(ships, commands, TickRate::default())
}

pub fn step_at(
    ships: &mut [Body],
    commands: &[MotionCommand],
    rate: TickRate,
) -> Result<(), &'static str> {
    if ships.len() != commands.len() {
        return Err("Expected one command per ship");
    }
    #[cfg(not(target_arch = "wasm32"))]
    if ships.len() >= 1024 && rayon::current_num_threads() > 1 {
        ships
            .par_iter_mut()
            .zip(commands)
            .with_min_len(128)
            .for_each(|(ship, command)| ship.step_at(*command, rate));
        return Ok(());
    }
    for (ship, command) in ships.iter_mut().zip(commands) {
        ship.step_at(*command, rate);
    }
    Ok(())
}

#[test]
fn incomplete_tick_leaves_every_body_untouched() {
    let mut ships = vec![Body::new(Default::default(), 1., 5.).unwrap(); 2];
    let input = MotionCommand {
        throttle: Throttle::Burn,
        ..Default::default()
    };
    assert!(step(&mut ships, &[input]).is_err());
    assert!(ships.iter().all(|s| s.target() == 0.));
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[test]
fn independent_bodies_match_parallel_ticks() {
    use crate::simulation::COUNT;

    use glam::DVec3;
    use space_core::coordinates::WorldPosition;

    let mut serial: Vec<_> = (0..COUNT)
        .map(|id| {
            let mut body = Body::new(
                WorldPosition(DVec3::X * id as f64),
                5000. + id as f64,
                32000.,
            )
            .unwrap();
            body.steer(id as f64 * 0.01, 0.2);
            body
        })
        .collect();
    let mut parallel = serial.clone();
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(4)
        .build()
        .unwrap();
    let mut commands = vec![MotionCommand::default(); COUNT];
    for tick in 0..60 {
        let input = pilot_command(if tick < 30 { 1 } else { 0 }, 1, -1);
        for ship in &mut serial {
            ship.step(input);
        }
        commands.fill(input);
        pool.install(|| step(&mut parallel, &commands)).unwrap();
    }
    for (a, b) in serial.iter().zip(&parallel) {
        assert_eq!(a.pose().centre, b.pose().centre);
        assert_eq!(a.pose().velocity, b.pose().velocity);
        assert_eq!(a.pose().attitude, b.pose().attitude);
        assert_eq!(a.target(), b.target());
    }
}
