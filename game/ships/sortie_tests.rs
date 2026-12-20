use crate::sortie::Sortie;
use glam::{DQuat, DVec3};
use std::f64::consts::FRAC_PI_2;
use std::time::Duration;

#[test]
fn throttle_latches_and_stops_at_zero() {
    assert!(Sortie::launch(0., 1.).is_err());
    let mut s = Sortie::launch(2000., 6000.).unwrap();
    for _ in 0..4 {
        s.advance(0.25, 1, 0, 0);
    }
    assert!((s.pose().centre.0.z + 1.5).abs() < 1e-10);
    s.advance(1., 0, 0, 0);
    assert!((s.speed() - 3.).abs() < 1e-10);
    s.advance(0.5, -1, 0, 0);
    s.advance(0.5, 0, 0, 0);
    assert!((s.speed() - 1.5).abs() < 1e-10);
    s.advance(1., -1, 0, 0);
    assert_eq!(s.target(), 0.);
    assert_eq!(s.speed(), 0.);
}

#[test]
fn roll_holds_and_rotates_temporary_lateral_thrust() {
    let mut s = Sortie::launch(1., 10.).unwrap();
    s.advance(1., 0, 0, 1);
    let bank = s.pose().attitude.quaternion();
    s.advance(1., 0, 1, 0);
    assert!(s.pose().velocity.0.abs_diff_eq(DVec3::Y * 5.0, 1e-10));
    s.advance(1., 0, 0, 0);
    assert_eq!(s.speed(), 0.);
    assert_eq!(s.pose().attitude.quaternion(), bank);
    s.advance(1., 0, 0, -1);
    assert!(s
        .pose()
        .attitude
        .quaternion()
        .abs_diff_eq(DQuat::IDENTITY, 1e-10));
    s.advance(1., 0, -1, 0);
    assert!(s.pose().velocity.0.x < 0.);
}

#[test]
fn turning_preserves_world_motion_without_thrust() {
    for (yaw, pitch) in [
        (FRAC_PI_2, 0.),
        (0., FRAC_PI_2),
        (2. * FRAC_PI_2, 0.),
        (-0.7, 1.1),
    ] {
        let mut s = Sortie::launch(1., 6.).unwrap();
        s.advance(1., 1, 0, 0);
        s.steer(yaw, pitch);
        s.advance(1., 0, 0, 1);
        assert!((s.speed() - 6.).abs() < 1e-10);
        assert!((s.target() - 6.).abs() < 1e-10);
        assert!(DVec3::from_slice(&s.position()).abs_diff_eq(DVec3::new(0., 0., -9.), 1e-10));
    }
}

#[test]
fn opposite_thrust_crosses_zero_before_reversing() {
    let mut s = Sortie::launch(1., 6.).unwrap();
    s.advance(1., 1, 0, 0);
    s.steer(std::f64::consts::PI, 0.);
    for expected in [3., 0., 3., 6.] {
        s.advance(0.5, 1, 0, 0);
        assert!(
            (s.target() - expected).abs() < 1e-10,
            "expected {expected}, got {}",
            s.target()
        );
        assert!((s.speed() - expected).abs() < 1e-10);
    }
    assert!(DVec3::from_slice(&s.position()).abs_diff_eq(DVec3::new(0., 0., -3.), 1e-10));
}

#[test]
fn perpendicular_burn_adds_vectors_and_brake_ignores_heading() {
    let mut s = Sortie::launch(1., 4.).unwrap();
    s.advance(0.75, 1, 0, 0);
    s.steer(FRAC_PI_2, 0.);
    s.advance(1., 1, 0, 0);
    assert!((s.target() - 5.).abs() < 1e-10);
    s.steer(0., FRAC_PI_2);
    s.advance(0.5, -1, 0, 0);
    assert!((s.speed() - 3.).abs() < 1e-10);
    assert!(DVec3::from_slice(&s.position()).abs_diff_eq(DVec3::new(3.6, 0., -5.325), 1e-10));
    s.advance(1., -1, 0, 0);
    assert_eq!(s.speed(), 0.);
}

#[test]
fn temporary_strafe_cannot_rotate_cruise_or_exceed_thrust() {
    let mut s = Sortie::launch(1., 6.).unwrap();
    s.advance(1., 1, 1, 0);
    assert!(s.speed() <= 6. + 1e-10);
    let target = s.target();
    assert!(target > 0. && target < 6.);
    s.steer(FRAC_PI_2, 0.);
    s.advance(1., 0, 0, 0);
    assert!((s.target() - target).abs() < 1e-10);
    assert!((s.speed() - target).abs() < 1e-10);
    let start = DVec3::from_slice(&s.position());
    s.advance(1., 0, 0, 0);
    assert!(DVec3::from_slice(&s.position()).abs_diff_eq(start - DVec3::Z * target, 1e-10));
}

#[test]
fn oblique_burn_matches_vector_sum_at_all_frame_rates() {
    for fps in [15, 30, 60, 144] {
        let mut s = Sortie::launch(1., 6.).unwrap();
        for phase in 0..3 {
            if phase == 1 {
                s.steer(std::f64::consts::TAU / 3., 0.);
            }
            for i in 0..fps {
                let start = Duration::from_secs_f64(i as f64 / fps as f64);
                let end = Duration::from_secs_f64((i + 1) as f64 / fps as f64);
                s.advance((end - start).as_secs_f64(), i8::from(phase < 2), 0, 0);
            }
        }
        // One second along -Z, one at 120 degrees, one drifting.
        let expected = DVec3::new(4.5 * 3_f64.sqrt(), 0., -10.5);
        assert!(
            DVec3::from_slice(&s.position()).abs_diff_eq(expected, 1e-9),
            "{fps} FPS"
        );
        assert!((s.target() - 6.).abs() < 1e-9);
        assert!((s.speed() - 6.).abs() < 1e-9);
    }
}

#[test]
fn rolling_keeps_mass_centre_on_its_inertial_path() {
    let mut s = Sortie::launch(1., 6.).unwrap();
    s.steer(0.7, -0.3);
    let forward = s.pose().attitude.quaternion() * DVec3::NEG_Z;
    s.advance(1., 1, 0, 0);
    let start = s.pose().centre.0;
    for (i, roll) in [1, 1, -1, -1].into_iter().enumerate() {
        s.advance(1., 0, 0, roll);
        let expected = start + forward * (6. * (i + 1) as f64);
        assert!(s.pose().centre.0.abs_diff_eq(expected, 1e-10));
        assert!((s.pose().attitude.quaternion() * DVec3::NEG_Z).abs_diff_eq(forward, 1e-10));
    }
}

#[test]
fn render_interpolation_uses_last_tick_and_live_mouse() {
    let mut flight = Sortie::launch(1., 6.).unwrap();
    assert_eq!(flight.frame(true).ship.centre, flight.pose().centre);
    flight.advance(0.075, 1, 0, 1); // four ticks and a half
    let actual = flight.pose();
    let frame = flight.frame(true);
    let z = |tick: f64| -3. * (tick / 60.).powi(2);
    assert!((frame.ship.centre.0.z - (z(3.) + z(4.)) / 2.).abs() < 1e-12);
    assert_eq!(flight.frame(false).ship.centre, actual.centre);
    let bank = DQuat::from_rotation_z(3.5 * FRAC_PI_2 / 60.);
    assert!(frame.ship.attitude.quaternion().abs_diff_eq(bank, 1e-10));
    assert_eq!(flight.pose().attitude, actual.attitude);
    assert_eq!(flight.pose().centre, actual.centre);
    flight.steer(0.2, 0.);
    let turned = bank * DQuat::from_rotation_y(-0.2);
    assert!(flight
        .frame(true)
        .ship
        .attitude
        .quaternion()
        .abs_diff_eq(turned, 1e-10));
    flight.advance(0.005, 0, 0, 0);
    assert_eq!(flight.pose().centre, actual.centre);
    assert!(flight.frame(true).ship.centre.0.z < frame.ship.centre.0.z);
}

#[test]
fn fleet_includes_one_independent_pilot() {
    for count in [16, 64, 256, 1024, 4096] {
        let mut trial = Sortie::at_scale(1., 6., &[[0.; 3]], 0, Default::default(), count).unwrap();
        assert_eq!(trial.world().snapshot().len(), count);
        assert_eq!(trial.speed(), 100.);
        assert_eq!(trial.target(), 100.);
        let bytes = trial.storage_bytes();
        let mut xyz = vec![0.; 7 * (count - 1)];
        trial.fleet_frames(true, &mut xyz).unwrap();
        let unique = xyz
            .as_chunks::<7>()
            .0
            .iter()
            .map(|v| [v[0] as i32, v[1] as i32, v[2] as i32])
            .collect::<std::collections::HashSet<_>>();
        assert_eq!(unique.len(), count - 1);
        assert!(!unique.contains(&[0; 3]));
        trial.advance(0.02, -1, 0, 0);
        assert!(trial.speed() < 100.);
        assert!(trial.world().snapshot()[1..]
            .iter()
            .all(|s| s.pose.velocity.0 == DVec3::NEG_Z * 100.));
        assert_eq!(trial.storage_bytes(), bytes);
        assert!(trial.fleet_frames(false, &mut []).is_err());
    }
}

#[test]
fn convoy_crosses_seam_without_render_jump() {
    let mut trial = Sortie::at_scale(1., 6., &[[0.; 3]], 0, Default::default(), 16).unwrap();
    let mut xyz = [0.; 105];
    trial.fleet_frames(true, &mut xyz).unwrap();
    let before = xyz;
    for _ in 0..150 {
        trial.advance(1., 0, 0, 0);
    }
    for _ in 0..4 {
        trial.advance(0.019, 0, 0, 0);
        assert!(trial.frame(true).ship.centre.0.z.abs() > 14980.);
        assert!(trial.position()[2].abs() <= 15000.);
        trial.fleet_frames(true, &mut xyz).unwrap();
        assert!(xyz.iter().zip(before).all(|(x, y)| (x - y).abs() < 1e-4));
    }
    assert!(trial.position()[2] > 0.);
    assert_eq!(trial.speed(), 100.);
}
