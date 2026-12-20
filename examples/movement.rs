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
}
