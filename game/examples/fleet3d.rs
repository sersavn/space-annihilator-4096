//! Headless 3D movement only. Run with cargo run -p space-game --release --example fleet3d.
#![forbid(unsafe_code)]
use glam::DVec3;
use space_core::{coordinates::WorldPosition, movement::Body};
use space_game::{fleet, simulation::COUNT, sortie::pilot_command};
use std::time::Instant;

fn main() {
    let mut ships: Vec<_> = (0..COUNT)
        .map(|i| {
            let centre = WorldPosition(DVec3::new(
                (i % 64) as f64 * 100.,
                0.,
                (i / 64) as f64 * 100.,
            ));
            let mut body = Body::new(centre, 51375., 486000.).unwrap();
            body.steer(i as f64 * 0.01, 0.2);
            body
        })
        .collect();
    let commands: Vec<_> = (0..COUNT)
        .map(|i| pilot_command(1, (i % 3) as i8 - 1, 1))
        .collect();
    let mut samples = Vec::with_capacity(600);
    for tick in 0..720 {
        let start = Instant::now();
        fleet::step(&mut ships, &commands).unwrap();
        if tick >= 120 {
            samples.push(start.elapsed().as_secs_f64() * 1000.);
        }
    }
    samples.sort_unstable_by(f64::total_cmp);
    assert!(ships
        .iter()
        .all(|b| b.pose().centre.0.is_finite() && b.target() > 0.));
    println!(
        "{COUNT} independent 3D bodies, CPU ms/tick p50 {:.4}, p95 {:.4}, p99 {:.4}",
        samples[299], samples[569], samples[593]
    );
}
