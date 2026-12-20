//! One body, one fixed tick. The caller schedules independent bodies.
use crate::{
    coordinates::{Orientation, WorldPosition, WorldVelocity},
    inertia::{Drive, Inertia},
    timing::TickRate,
};

#[derive(Clone, Copy, Debug, Default)]
pub enum Throttle {
    #[default]
    Coast,
    Burn,
    Brake,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct MotionCommand {
    pub throttle: Throttle,
    pub lateral_mps: f64,
    pub roll_rad_per_sec: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct Pose {
    pub centre: WorldPosition,
    pub attitude: Orientation,
    pub velocity: WorldVelocity,
}

#[derive(Clone)]
pub struct Body {
    centre: WorldPosition,
    attitude: Orientation,
    motion: Inertia,
    acceleration: f64,
}

impl Body {
    pub fn new(centre: WorldPosition, mass_kg: f64, thrust_n: f64) -> Result<Self, String> {
        let acceleration = thrust_n / mass_kg;
        if !centre.0.is_finite()
            || ![mass_kg, thrust_n, acceleration]
                .iter()
                .all(|n| n.is_finite() && *n > 0.)
        {
            return Err("Invalid position or drive".into());
        }
        Ok(Self {
            centre,
            attitude: Orientation::default(),
            motion: Inertia::default(),
            acceleration,
        })
    }

    pub fn with_velocity(mut self, velocity: WorldVelocity) -> Result<Self, String> {
        if !velocity.0.is_finite() {
            return Err("Invalid initial velocity".into());
        }
        self.motion = Inertia::cruising(velocity);
        Ok(self)
    }

    pub fn wrap(&mut self, side: f64) {
        self.centre = self.centre.periodic(side);
    }

    pub fn pose(&self) -> Pose {
        Pose {
            centre: self.centre,
            attitude: self.attitude,
            velocity: self.motion.velocity(),
        }
    }

    pub fn target(&self) -> f64 {
        self.motion.target()
    }

    pub fn steer(&mut self, right: f64, up: f64) {
        self.attitude.turn(right, up);
    }

    pub fn step(&mut self, input: MotionCommand) {
        self.step_at(input, TickRate::default());
    }

    pub fn step_at(&mut self, input: MotionCommand, rate: TickRate) {
        let dt = rate.seconds();
        self.attitude.roll(input.roll_rad_per_sec * dt);
        let drive = match input.throttle {
            Throttle::Burn => Drive::Burn(self.attitude.forward()),
            Throttle::Brake => Drive::Brake,
            Throttle::Coast => Drive::Coast,
        };
        let side = if input.lateral_mps.is_finite() {
            input.lateral_mps
        } else {
            0.
        };
        let before = self.motion.velocity();
        self.motion
            .apply(drive, self.attitude.lateral(side), self.acceleration * dt);
        self.centre.integrate(before, self.motion.velocity(), dt);
    }
}

#[test]
fn attachment_rotates_around_translated_centre() {
    use crate::coordinates::LocalOffset;
    use glam::DVec3;
    let origin = WorldPosition(DVec3::new(10., 20., 30.));
    let mut body = Body::new(origin, 1., 1.).unwrap();
    let input = MotionCommand {
        roll_rad_per_sec: std::f64::consts::FRAC_PI_2,
        ..Default::default()
    };
    for _ in 0..crate::timing::HZ {
        body.step(input);
    }
    let pose = body.pose();
    assert_eq!(pose.centre, origin);
    let seat = pose.attitude.point(pose.centre, LocalOffset(DVec3::X));
    assert!(seat.0.abs_diff_eq(origin.0 + DVec3::Y, 1e-10));
}
