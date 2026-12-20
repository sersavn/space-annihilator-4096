//! Pilot controls for the hangar. Independent of the display and input devices.
#[path = "convoy.rs"]
pub mod convoy;

use crate::flight_frame::{FlightFrame, FrameHistory};
use crate::interior::{ControlMode, Interior, SeatId, ShipId};
use crate::world3d::{Controller, Order, Participant, PlayerId, ShipSnapshot, World3d};
pub use space_core::timing::TickRate;
use space_core::{
    coordinates::{LocalOffset, LocalVelocity},
    movement::{MotionCommand, Pose},
    timing::Clock,
};

pub use crate::world3d::pilot_command;

pub enum Phase {
    Start,
    Physics,
    Contacts,
}

pub struct Sortie {
    world: World3d,
    orders: Vec<Order>,
    behavior: convoy::Behavior,
    previous: Vec<Pose>,
    history: FrameHistory,
    id: ShipId,
    player: PlayerId,
}

impl Sortie {
    pub fn storage_bytes(&self) -> usize {
        self.world.storage_bytes()
            + self.previous.capacity() * size_of::<Pose>()
            + self.orders.capacity() * size_of::<Order>()
    }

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
        Self::at_rate(mass, thrust, seats, helm, TickRate::default())
    }

    pub fn at_rate(
        mass: f64,
        thrust: f64,
        seats: &[[f64; 3]],
        helm: usize,
        rate: TickRate,
    ) -> Result<Self, String> {
        Self::at_scale(mass, thrust, seats, helm, rate, 1)
    }

    pub fn install_deck(&mut self, cells: &[f64]) -> Result<(), String> {
        if self.interior().deck().is_some() || self.mode() != ControlMode::Helm {
            return Err("Deck already active or captain away".into());
        }
        self.world.load_deck(self.ship().blueprint, cells)
    }

    fn interior(&self) -> &Interior {
        self.world.interior(self.id).expect("trial interior")
    }

    fn captain(&self) -> &Participant {
        self.world.participant(self.player).expect("captain aboard")
    }

    pub fn on_foot(&self) -> bool {
        self.mode() == ControlMode::OnFoot
    }

    pub fn toggle_helm(&mut self) -> bool {
        if self.interior().deck().is_none() {
            return false;
        }
        if self.on_foot() {
            self.sit(self.interior().helm())
        } else {
            self.stand()
        }
    }

    pub fn near_helm(&self) -> bool {
        self.interior()
            .can_sit(self.captain().character, self.interior().helm())
    }

    pub fn can_toggle_door(&self) -> bool {
        self.on_foot()
            && self
                .interior()
                .deck()
                .is_some_and(|d| d.can_toggle(self.anchor()))
    }

    pub fn toggle_door(&mut self) {
        if self.on_foot() {
            let at = self.anchor();
            if let Some(deck) = self
                .world
                .interior_mut(self.id)
                .and_then(Interior::deck_mut)
            {
                deck.toggle(at);
            }
        }
    }

    pub fn door_open(&self) -> bool {
        self.interior()
            .deck()
            .is_some_and(|d| d.mask() & d.nearest(self.anchor()) != 0)
    }
    pub fn doors(&self) -> u32 {
        self.interior().deck().map_or(0, |deck| deck.mask())
    }

    pub fn lift(&mut self, up: bool, activate: bool) -> bool {
        if !self.on_foot() {
            return false;
        }
        let Some(dest) = self
            .interior()
            .deck()
            .and_then(|d| d.lift(self.anchor(), up))
        else {
            return false;
        };
        if activate {
            let id = self.captain().character;
            self.world.interior_mut(self.id).unwrap().land(id, dest);
            self.history.relocate(dest);
        }
        true
    }

    pub fn frame(&self, interpolate: bool) -> FlightFrame {
        let current = FlightFrame {
            ship: self.pose(),
            feet: self.anchor(),
        };
        self.history
            .sample(current, self.clock().alpha(), interpolate, self.period())
    }

    pub fn eyes(&self) -> [f64; 7] {
        self.frame_eyes(self.frame(false))
    }

    pub fn frame_eyes(&self, frame: FlightFrame) -> [f64; 7] {
        frame.eyes(self.on_foot(), self.interior().deck(), self.captain().gaze)
    }

    pub fn look_or_steer(&mut self, right: f64, up: f64) {
        if self.on_foot() {
            if self.interior().deck().is_some() {
                self.world.look(self.player, right, up);
            }
        } else {
            self.steer(right, up);
        }
    }

    pub fn steer(&mut self, right: f64, up: f64) {
        if self.mode() == ControlMode::Helm {
            self.world
                .steer(
                    self.ship()
                        .order(Controller::Player(self.player), Default::default()),
                    right,
                    up,
                )
                .expect("player owns trial ship");
            self.history.steer(right, up);
        }
    }

    pub fn mode(&self) -> ControlMode {
        self.interior()
            .mode(self.captain().character)
            .expect("captain aboard")
    }

    pub fn anchor(&self) -> LocalOffset {
        self.interior()
            .anchor(self.captain().character)
            .expect("captain aboard")
    }

    pub fn stand(&mut self) -> bool {
        self.world.stand(self.player)
    }
    pub fn sit(&mut self, seat: SeatId) -> bool {
        if !self.world.sit(self.player, seat) {
            return false;
        }
        self.history.relocate(self.anchor());
        true
    }

    pub fn advance_deck(&mut self, seconds: f64, velocity: LocalVelocity) {
        self.tick(seconds, MotionCommand::default(), velocity, |_| {});
    }

    pub fn advance(&mut self, seconds: f64, throttle: i8, side: i8, roll: i8) {
        self.observe(seconds, throttle, side, roll, |_| {});
    }

    pub fn observe(
        &mut self,
        seconds: f64,
        throttle: i8,
        side: i8,
        roll: i8,
        phase: impl FnMut(Phase),
    ) {
        if self.on_foot() && self.interior().deck().is_some() {
            let velocity = self.captain().gaze.direction(throttle, side);
            return self.tick(seconds, MotionCommand::default(), velocity, phase);
        }
        let input = if self.mode() == ControlMode::Helm {
            pilot_command(throttle, side, roll)
        } else {
            MotionCommand::default()
        };
        self.tick(seconds, input, LocalVelocity::default(), phase);
    }

    fn tick(
        &mut self,
        seconds: f64,
        input: MotionCommand,
        velocity: LocalVelocity,
        mut phase: impl FnMut(Phase),
    ) {
        for remaining in (0..self.world.ticks_due(seconds)).rev() {
            if remaining == 0 {
                self.history.capture(self.pose(), self.anchor());
            }
            phase(Phase::Start);
            let walking = velocity != LocalVelocity::default()
                && self.world.queue_walk(self.player, velocity);
            self.prepare_fleet(remaining == 0);
            self.orders[0] = self.ship().order(self.ship().controller, input);
            self.world
                .step_observed(&self.orders, || {
                    phase(Phase::Physics);
                    if walking {
                        phase(Phase::Contacts);
                    }
                })
                .expect("stable formation");
        }
    }

    pub fn clock(&self) -> &Clock {
        self.world.clock()
    }

    pub fn world(&self) -> &World3d {
        &self.world
    }

    fn ship(&self) -> &ShipSnapshot {
        self.world.ship(self.id).expect("trial ship present")
    }

    pub fn pose(&self) -> Pose {
        self.ship().pose
    }
    pub fn target(&self) -> f64 {
        self.ship().target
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
