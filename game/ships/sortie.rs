//! Pilot controls for the hangar. Independent of the display and input devices.
use crate::interior::{CharacterId, ControlMode, Interior, SeatId, ShipId};
use space_core::{
    coordinates::{LocalOffset, LocalVelocity},
    movement::{Body, MotionCommand, Pose, Throttle},
    timing::Clock,
};
use std::time::Duration;

const ROLL_RATE: f64 = std::f64::consts::FRAC_PI_2;
const SIDE_SPEED: f64 = 5.;

pub struct Sortie {
    clock: Clock,
    body: Body,
    interior: Interior,
    captain: CharacterId,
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
        Self::with_seats(mass, thrust, &[[0.; 3]], 0)
    }

    /// One ship per trial. Seat coordinates are relative to the centre of mass.
    pub fn with_seats(
        mass: f64,
        thrust: f64,
        seats: &[[f64; 3]],
        helm: usize,
    ) -> Result<Self, String> {
        let anchors = seats.iter().map(|p| LocalOffset((*p).into())).collect();
        let mut interior = Interior::new(ShipId::new(0), anchors, SeatId::new(helm))?;
        let captain = interior
            .board(LocalOffset(seats[helm].into()))
            .ok_or("Invalid spawn")?;
        if !interior.sit(captain, SeatId::new(helm)) {
            return Err("Cannot occupy helm".into());
        }
        Ok(Self {
            interior,
            captain,
            clock: Clock::default(),
            body: Body::new(Default::default(), mass, thrust)?,
        })
    }

    pub fn steer(&mut self, right: f64, up: f64) {
        if self.mode() == ControlMode::Helm {
            self.body.steer(right, up);
        }
    }

    pub fn mode(&self) -> ControlMode {
        self.interior.mode(self.captain).expect("captain aboard")
    }

    pub fn anchor(&self) -> LocalOffset {
        self.interior.anchor(self.captain).expect("captain aboard")
    }

    pub fn stand(&mut self) -> bool {
        self.interior.stand(self.captain)
    }
    pub fn sit(&mut self, seat: SeatId) -> bool {
        self.interior.sit(self.captain, seat)
    }

    pub fn advance_deck(&mut self, seconds: f64, velocity: LocalVelocity) {
        self.tick(seconds, MotionCommand::default(), velocity);
    }

    pub fn advance(&mut self, seconds: f64, throttle: i8, side: i8, roll: i8) {
        let input = if self.mode() == ControlMode::Helm {
            pilot_command(throttle, side, roll)
        } else {
            MotionCommand::default()
        };
        self.tick(seconds, input, LocalVelocity::default());
    }

    fn tick(&mut self, seconds: f64, input: MotionCommand, velocity: LocalVelocity) {
        if !seconds.is_finite() {
            return;
        }
        let elapsed = Duration::from_secs_f64(seconds.clamp(0., 1.));
        for _ in 0..self.clock.advance(elapsed) {
            self.body.step(input);
            self.interior.step(self.captain, velocity);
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
#[path = "sortie_tests.rs"]
mod tests;
