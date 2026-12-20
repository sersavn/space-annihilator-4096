//! Pilot controls for the hangar. Independent of the display and input devices.
use space_core::{
    movement::{Body, MotionCommand, Pose, Throttle},
    timing::Clock,
};
use std::time::Duration;

const ROLL_RATE: f64 = std::f64::consts::FRAC_PI_2;
const SIDE_SPEED: f64 = 5.;

pub struct Sortie {
    clock: Clock,
    body: Body,
}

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

impl Sortie {
    pub fn launch(mass: f64, thrust: f64) -> Result<Self, String> {
        Ok(Self {
            clock: Clock::default(),
            body: Body::new(Default::default(), mass, thrust)?,
        })
    }

    pub fn steer(&mut self, right: f64, up: f64) {
        self.body.steer(right, up);
    }

    pub fn advance(&mut self, seconds: f64, throttle: i8, side: i8, roll: i8) {
        if !seconds.is_finite() {
            return;
        }
        let elapsed = Duration::from_secs_f64(seconds.clamp(0., 1.));
        let input = pilot_command(throttle, side, roll);
        for _ in 0..self.clock.advance(elapsed) {
            self.body.step(input);
        }
    }

    pub fn pose(&self) -> Pose {
        self.body.pose()
    }
    pub fn target(&self) -> f64 {
        self.body.target()
    }
    pub fn speed(&self) -> f64 {
        self.pose().velocity.0.length()
    }
    pub fn position(&self) -> [f64; 3] {
        self.pose().centre.0.to_array()
    }
    pub fn orientation(&self) -> [f64; 4] {
        self.pose().attitude.quaternion().to_array()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use glam::{DQuat, DVec3};
    use std::f64::consts::FRAC_PI_2;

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
        assert!(s
            .pose()
            .velocity
            .0
            .abs_diff_eq(DVec3::Y * SIDE_SPEED, 1e-10));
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
}
