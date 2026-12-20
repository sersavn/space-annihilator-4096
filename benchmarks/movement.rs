//! Headless throughput probe. No presentation or combat work is measured.
use annihilator_engine::simulation::World;
use std::time::Instant;

fn main() {
    let mut world = World::movement().expect("movement profile");
    let initial = world.ships().to_vec();
    assert_eq!(initial.len(), 4096);
    for _ in 0..120 {
        world.step();
    }
    let mut samples = Vec::new();
    for _ in 0..600 {
        let start = Instant::now();
        world.step();
        samples.push(start.elapsed().as_secs_f64() * 1000.);
    }
    assert_eq!(world.tick(), 720);
    assert_eq!(world.ships().len(), initial.len());
    for (a, b) in initial.iter().zip(world.ships()) {
        assert_eq!(a.id, b.id);
        assert_eq!(a.position[..2], b.position[..2]);
        let expected = (a.position[2] + a.velocity * 12. + 25000.).rem_euclid(50000.) - 25000.;
        assert_eq!(b.position[2], expected);
    }
    samples.sort_by(f64::total_cmp);
    println!(
        "movement {} {} {} {} {}",
        rayon::current_num_threads(),
        samples[299],
        samples[569],
        samples[599],
        samples.iter().filter(|&&v| v > 1000. / 60.).count()
    );
    measure_helm(false);
    measure_helm(true);
    measure_worlds();
}

// Batch short ticks to keep the timer overhead below the control work.
fn measure_helm(pilot: bool) {
    use annihilator_engine::{
        flight::{Contact, Flight},
        Command, Controls,
    };
    use std::hint::black_box;
    let name = if pilot { "pilot" } else { "manual" };
    let mut samples = Vec::with_capacity(100);
    for batch in 0..110 {
        let mut ship = Flight::finch().unwrap();
        ship.command(Command::Stick(Controls {
            thrust: true,
            right: true,
            ..Default::default()
        }));
        ship.command(Command::Delegate(pilot));
        let start = Instant::now();
        for _ in 0..600 {
            black_box(&mut ship).step(Contact::beacon());
        }
        let ns = start.elapsed().as_secs_f64() * 1e9 / 600.;
        assert_eq!(ship.snapshot().tick, 600);
        assert!(ship.snapshot().position.is_finite());
        if batch >= 10 {
            samples.push(ns);
        }
    }
    samples.sort_unstable_by(f64::total_cmp);
    println!("helm {name} {} {}", samples[49], samples[94]);
}

fn measure_worlds() {
    use space_game::formation::{Formation, SIZES};
    for count in SIZES {
        let mut trial = Formation::new(count).unwrap();
        let bytes = trial.storage_bytes();
        for _ in 0..120 {
            trial.step();
        }
        let mut times = [0.; 600];
        for t in &mut times {
            let start = Instant::now();
            trial.step();
            *t = start.elapsed().as_secs_f64() * 1000.;
        }
        times.sort_unstable_by(f64::total_cmp);
        assert!(trial.verify(720));
        assert_eq!(trial.storage_bytes(), bytes);
        println!(
            "world3d {count} {} {} {} {bytes}",
            times[299], times[569], times[593]
        );
    }
}
