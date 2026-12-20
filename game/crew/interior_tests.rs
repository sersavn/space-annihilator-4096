use crate::{
    interior::{camera_pose, ControlMode, SeatId},
    sortie::Sortie,
};
use glam::DVec3;
use space_core::coordinates::{LocalVelocity, Orientation, Transform};

#[test]
fn deck_input_never_steers_or_burns() {
    for fps in [15, 30, 60, 144] {
        let mut flight = Sortie::with_seats(1., 6., &[[0.5, 0., 0.], [0.; 3]], 1).unwrap();
        flight.advance(1., 1, 0, 1);
        let pose = flight.pose();
        let walk = LocalVelocity(DVec3::X);
        flight.advance_deck(0.5, walk);
        assert_eq!(flight.anchor().0, DVec3::ZERO);
        assert!(flight.stand());
        assert_eq!(flight.mode(), ControlMode::OnFoot);
        flight.steer(1., 1.);
        flight.advance(0.5, -1, 1, 1);
        for frame in 0..fps {
            let time = |i| std::time::Duration::from_secs_f64(i as f64 / fps as f64);
            flight.advance_deck((time(frame + 1) - time(frame)).as_secs_f64(), walk);
        }
        assert!(flight.anchor().0.abs_diff_eq(DVec3::X, 1e-10));
        assert!(!flight.sit(SeatId::new(1)));
        assert!(flight.sit(SeatId::new(0)));
        assert_eq!(flight.mode(), ControlMode::Passenger);
        flight.steer(-1., 1.);
        flight.advance(1., 1, -1, -1);
        assert_eq!(flight.pose().attitude, pose.attitude);
        assert_eq!(flight.pose().velocity, pose.velocity);
        assert!(flight
            .pose()
            .centre
            .0
            .abs_diff_eq(pose.centre.0 + 3. * pose.velocity.0, 1e-10));
        assert!(flight.stand());
        assert!(flight.sit(SeatId::new(1)));
        flight.advance(1., -1, 0, 0);
        assert_eq!(flight.speed(), 0.);
    }
}

#[test]
fn camera_follows_ship_without_deck_drift() {
    let mut flight = Sortie::with_seats(1., 6., &[[1., 0., -2.]], 0).unwrap();
    let anchor = flight.anchor();
    let facing = Orientation::looking(std::f64::consts::FRAC_PI_2, 0.);
    let look = Orientation::looking(0., std::f64::consts::FRAC_PI_2);
    // +X eye offset turns to +Z. The forward lens offset pitches up.
    let expected = anchor.0 + DVec3::Z + DVec3::Y * 0.1;
    for i in 0..100 {
        flight.steer(0.07, -0.05);
        flight.advance(0.25, i8::from(i == 0), 0, 1);
        let ship = flight.pose();
        let camera = camera_pose(
            ship,
            flight.anchor(),
            facing,
            DVec3::X,
            look,
            DVec3::NEG_Z * 0.1,
        );
        let local = camera.then(Transform::ship(ship.centre, ship.attitude).inverse());
        assert!(local.offset().0.abs_diff_eq(expected, 1e-10));
        assert!((local.rotation() * DVec3::NEG_Z).abs_diff_eq(DVec3::Y, 1e-10));
        assert_eq!(flight.anchor(), anchor);
        assert_eq!(flight.pose().velocity, ship.velocity);
        assert_eq!(flight.pose().centre, ship.centre);
        assert_eq!(flight.pose().attitude, ship.attitude);
    }
}

#[test]
fn fixed_deck_bounds_diagonal_motion_and_rejects_invalid_inputs() {
    let mut s = Sortie::launch(1., 6.).unwrap();
    let mut cells = Vec::new();
    for x in -5..=5 {
        for z in -5..=5 {
            cells.extend_from_slice(&[x as f64 / 2., -0.25, z as f64 / 2., 0.]);
        }
    }
    assert!(s.install_deck(&[0., -0.25, 0., f64::NAN]).is_err());
    assert!(s
        .install_deck(&[0., -0.25, 0., 0., 0., 1.25, 0., 0.])
        .is_err());
    s.install_deck(&cells).unwrap();
    assert!(s.install_deck(&cells).is_err());
    assert!(s.toggle_helm());
    s.look_or_steer(f64::NAN, 0.);
    s.advance(1., 1, 1, 1);
    assert!((s.anchor().0.length() - 1.8).abs() < 1e-10);
    let before = s.anchor();
    s.advance_deck(1., LocalVelocity(DVec3::NAN));
    assert_eq!(s.anchor(), before);
    s.advance_deck(1., LocalVelocity(DVec3::Y));
    assert_eq!(s.anchor(), before);
    s.advance(1., 1, 1, 0);
    assert!(s.anchor().0.x <= 2.75 && s.anchor().0.z >= -2.75);
    assert_eq!(s.speed(), 0.);
}
