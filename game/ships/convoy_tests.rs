use super::{Behavior, FleetPlan, Pattern, Sortie};

fn scenario(seed: u32, pattern: Pattern, lateral: bool, roll: bool) -> Sortie {
    let mut plan = FleetPlan::default();
    for i in 0..8 {
        plan.add(36150., 27000., &[[0.; 3]], 0, if i < 2 { 2 } else { 1 })
            .unwrap();
    }
    plan.launch(
        7,
        Default::default(),
        64,
        Behavior {
            seed,
            pattern,
            lateral,
            roll,
        },
    )
    .unwrap()
}

#[test]
fn seeded_fleet_replays_across_frame_rates() {
    let mut a = scenario(4096, Pattern::Independent, true, true);
    let mut b = scenario(4096, Pattern::Independent, true, true);
    assert_eq!(a.fleet_types(), b.fleet_types());
    assert_eq!(
        a.fleet_types(),
        scenario(4096, Pattern::Straight, false, false).fleet_types()
    );
    assert_ne!(
        a.fleet_types(),
        scenario(42, Pattern::Independent, true, true).fleet_types()
    );
    assert_eq!(a.world().snapshot()[0].blueprint.index(), 7);
    let bytes = a.storage_bytes();
    for _ in 0..10 {
        a.advance(1., 0, 0, 0)
    }
    for _ in 0..400 {
        b.advance(0.025, 0, 0, 0)
    }
    let mut first = [0.; 441];
    let mut second = first;
    a.fleet_frames(true, &mut first).unwrap();
    b.fleet_frames(true, &mut second).unwrap();
    assert_eq!(first, second);
    assert_eq!(bytes, a.storage_bytes());
    assert_eq!(a.speed(), 100.);
    assert_eq!(a.orientation(), [0., 0., 0., 1.]);
}

#[test]
fn drift_stays_near_slot_with_independent_axes() {
    for (lateral, roll) in [(true, true), (false, true), (true, false), (false, false)] {
        let mut s = scenario(4096, Pattern::Drift, lateral, roll);
        let start = s.world().snapshot().to_vec();
        let (mut moved, mut rolled) = (false, false);
        for _ in 0..60 {
            s.advance(1., 0, 0, 0);
            for (a, b) in start.iter().zip(s.world().snapshot()).skip(1) {
                let offset = (b.pose.centre.0 - a.pose.centre.0).truncate().length();
                assert!(offset < 4.1, "drift {offset}");
                assert_eq!(b.pose.velocity.0.z, -100.);
                moved |= offset > 0.01;
                rolled |= a.pose.attitude != b.pose.attitude;
            }
        }
        assert_eq!((moved, rolled), (lateral, roll));
    }
}
