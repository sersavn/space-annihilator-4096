//! Hangar flight. Local forward is -Z, right is +X. Positions are metres.
use crate::inertia::{Drive, Inertia};
use crate::timing::{Clock, HZ};
use glam::{DQuat, DVec3};
use std::time::Duration;

const DT: f64 = 1. / HZ as f64;
const ROLL_RATE: f64 = std::f64::consts::FRAC_PI_2;
const SIDE_SPEED: f64 = 5.;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub struct Sortie {
    clock: Clock,
    // World position of the mass centre. The mesh uses the same point as local zero.
    position: DVec3,
    motion: Inertia,
    attitude: DQuat,
    acceleration: f64,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl Sortie {
    pub fn launch(mass: f64, thrust: f64) -> Result<Self, String> {
        let acceleration = thrust / mass;
        if ![mass, thrust, acceleration]
            .iter()
            .all(|n| n.is_finite() && *n > 0.)
        {
            return Err("Invalid ship drive".into());
        }
        Ok(Self {
            clock: Clock::default(),
            position: DVec3::ZERO,
            motion: Inertia::default(),
            attitude: DQuat::IDENTITY,
            acceleration,
        })
    }

    pub fn steer(&mut self, right: f64, up: f64) {
        if right.is_finite() && up.is_finite() {
            self.attitude =
                (self.attitude * DQuat::from_rotation_y(-right) * DQuat::from_rotation_x(up))
                    .normalize();
        }
    }

    pub fn advance(&mut self, seconds: f64, throttle: i8, side: i8, roll: i8) {
        if !seconds.is_finite() {
            return;
        }
        let elapsed = Duration::from_secs_f64(seconds.clamp(0., 1.));
        for _ in 0..self.clock.advance(elapsed) {
            self.step(
                throttle.signum() as f64,
                side.signum() as f64,
                roll.signum() as f64,
            );
        }
    }

    pub fn target(&self) -> f64 {
        self.motion.target()
    }
    pub fn speed(&self) -> f64 {
        self.motion.velocity().length()
    }
    pub fn position(&self) -> Vec<f64> {
        self.position.to_array().to_vec()
    }
    pub fn orientation(&self) -> Vec<f64> {
        self.attitude.to_array().to_vec()
    }
}

impl Sortie {
    fn step(&mut self, throttle: f64, side: f64, roll: f64) {
        if roll != 0. {
            self.attitude =
                (self.attitude * DQuat::from_rotation_z(roll * ROLL_RATE * DT)).normalize();
        }
        let drive = if throttle > 0. {
            Drive::Burn(self.attitude * DVec3::NEG_Z)
        } else if throttle < 0. {
            Drive::Brake
        } else {
            Drive::Coast
        };
        let lateral = self.attitude * DVec3::X * (side * SIDE_SPEED);
        let before = self.motion.velocity();
        self.motion.apply(drive, lateral, self.acceleration * DT);
        self.position += (before + self.motion.velocity()) * (DT / 2.);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::FRAC_PI_2;

    #[test]
    fn throttle_latches_and_stops_at_zero() {
        assert!(Sortie::launch(0., 1.).is_err());
        let mut s = Sortie::launch(2000., 6000.).unwrap();
        for _ in 0..4 {
            s.advance(0.25, 1, 0, 0);
        }
        assert!((s.position.z + 1.5).abs() < 1e-10);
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
        let bank = s.attitude;
        s.advance(1., 0, 1, 0);
        assert!(s
            .motion
            .velocity()
            .abs_diff_eq(DVec3::Y * SIDE_SPEED, 1e-10));
        s.advance(1., 0, 0, 0);
        assert_eq!(s.speed(), 0.);
        assert_eq!(s.attitude, bank);
        s.advance(1., 0, 0, -1);
        assert!(s.attitude.abs_diff_eq(DQuat::IDENTITY, 1e-10));
        s.advance(1., 0, -1, 0);
        assert!(s.motion.velocity().x < 0.);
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
        let forward = s.attitude * DVec3::NEG_Z;
        s.advance(1., 1, 0, 0);
        let start = s.position;
        for (i, roll) in [1, 1, -1, -1].into_iter().enumerate() {
            s.advance(1., 0, 0, roll);
            let expected = start + forward * (6. * (i + 1) as f64);
            assert!(s.position.abs_diff_eq(expected, 1e-10));
            assert!((s.attitude * DVec3::NEG_Z).abs_diff_eq(forward, 1e-10));
        }
    }
}
