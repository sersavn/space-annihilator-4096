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

fn crossing(count: usize, repeat: bool) -> Sortie {
    let mut plan = FleetPlan::default();
    plan.add(1., 5., &[[0.; 3]], 0, 1).unwrap();
    plan.opposing(repeat);
    plan.launch(0, Default::default(), count, Behavior::default())
        .unwrap()
}

#[test]
fn opposing_wings_have_stacked_lanes_and_face_their_velocity() {
    for n in [16, 64, 256, 1024, 4096] {
        let s = crossing(n, true);
        let ships = s.world().snapshot();
        assert_eq!(ships.len(), n);
        let mut slots = std::collections::HashSet::new();
        let mut lanes = std::collections::HashSet::new();
        let mut opposing = 0;
        for ship in ships {
            let pose = ship.pose;
            let [x, y, z] = pose.centre.0.to_array().map(|v| v as i32);
            assert!(slots.insert((x, y, z)));
            lanes.insert((x, z));
            let reverse = pose.velocity.0.z > 0.;
            if reverse {
                opposing += 1;
                assert!(z < 0 && x.abs() >= 75);
            }
            let nose = pose.attitude.quaternion() * glam::DVec3::NEG_Z;
            assert!((nose * 100. - pose.velocity.0).length() < 1e-9);
        }
        assert_eq!(opposing, n / 2);
        assert!(lanes.len() <= n / 2);
    }
}

#[test]
fn repeat_crosses_twice_while_single_pass_keeps_departing() {
    for repeat in [false, true] {
        let mut s = crossing(16, repeat);
        let mut frames = [0.; 15 * 7];
        let mut passes = 0;
        let mut last = -1.;
        for _ in 0..42 {
            s.advance(1., 0, 0, 0);
            s.fleet_frames(true, &mut frames).unwrap();
            let z = frames[9]; // second neighbor is inbound in the first stacked lane
            if last < 0. && z >= 0. {
                passes += 1
            }
            last = z;
        }
        assert_eq!(passes, if repeat { 2 } else { 1 });
        if !repeat {
            assert!(last > 6000.)
        }
        assert_eq!(s.speed(), 100.);
    }
}

#[test]
fn battle_groups_keep_clear_lanes_and_stagger_four_waves() {
    for repeat in [false, true] {
        let mut plan = FleetPlan::default();
        plan.add(100., 500., &[[0.; 3]], 0, 1).unwrap();
        plan.add(1., 5., &[[0.; 3]], 0, 1).unwrap();
        plan.battle_groups(repeat);
        let s = plan
            .launch(1, Default::default(), 4096, Behavior::default())
            .unwrap();
        assert_eq!(s.period(), repeat.then_some(6000.));
        let ships = s.world().snapshot();
        assert_eq!(ships.len(), 4096);
        assert_eq!(ships[0].blueprint.index(), 1);
        assert_eq!(ships[0].pose.centre.0.to_array(), [0.; 3]);
        let mut lanes = std::collections::HashMap::new();
        let mut waves = [0; 4];
        for ship in ships {
            let pose = ship.pose;
            let [x, y, z] = pose.centre.0.to_array().map(|n| n as i32);
            let inbound = pose.velocity.0.z > 0.;
            let nose = pose.attitude.quaternion() * glam::DVec3::NEG_Z;
            assert!((nose * 100. - pose.velocity.0).length() < 1e-9);
            // Separate lattices guarantee >= 56 m transverse separation throughout the pass.
            let phase = if inbound { 40 } else { 0 };
            assert_eq!((x.rem_euclid(80), y.rem_euclid(80)), (phase, phase));
            assert!(z.abs() < 3000);
            lanes.entry((x, y)).or_insert_with(Vec::new).push(z);
            if inbound {
                assert!((-2999..=-1000).contains(&z));
                waves[(-z - 1000) as usize / 500] += 1;
            }
        }
        assert_eq!(waves, [512; 4]);
        for lane in lanes.values_mut() {
            lane.sort_unstable();
            assert!(lane.windows(2).all(|p| p[1] - p[0] >= 100));
            assert!(lane[0] + 6000 - lane.last().unwrap() >= 100);
        }
        for group in ships.as_chunks::<64>().0 {
            assert_eq!(group[21].blueprint.index(), 0);
        }
    }
}
