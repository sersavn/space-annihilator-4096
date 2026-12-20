use crate::{
    deck::{Deck, Gaze},
    interior::camera_pose,
};
use space_core::{
    coordinates::{LocalOffset, Orientation},
    movement::Pose,
};

/// Presentation copies. Feet stay in ship-local space even during roll.
#[derive(Clone, Copy)]
pub struct FlightFrame {
    pub ship: Pose,
    pub feet: LocalOffset,
}

#[derive(Default)]
pub(crate) struct FrameHistory(Option<FlightFrame>);

impl FrameHistory {
    pub fn capture(&mut self, ship: Pose, feet: LocalOffset) {
        self.0 = Some(FlightFrame { ship, feet });
    }

    pub fn relocate(&mut self, feet: LocalOffset) {
        if let Some(previous) = &mut self.0 {
            previous.feet = feet;
        }
    }

    // Apply immediate mouse input to both endpoints of the roll.
    pub fn steer(&mut self, right: f64, up: f64) {
        if let Some(previous) = &mut self.0 {
            previous.ship.attitude.turn(right, up);
        }
    }

    pub fn sample(
        &self,
        current: FlightFrame,
        alpha: f64,
        interpolate: bool,
        period: Option<f64>,
    ) -> FlightFrame {
        if !interpolate {
            return current;
        }
        self.0.map_or(current, |mut prior| {
            if let Some(side) = period {
                let delta = space_core::coordinates::WorldPosition(
                    prior.ship.centre.0 - current.ship.centre.0,
                );
                prior.ship.centre.0 = current.ship.centre.0 + delta.periodic(side).0;
            }
            prior.blend(current, alpha)
        })
    }
}

impl FlightFrame {
    fn blend(self, mut next: Self, alpha: f64) -> Self {
        next.ship.centre.0 = self.ship.centre.0.lerp(next.ship.centre.0, alpha);
        next.ship.attitude = self.ship.attitude.interpolate(next.ship.attitude, alpha);
        next.feet.0 = self.feet.0.lerp(next.feet.0, alpha);
        next
    }

    /// Floating origin matches the centred ship in the hangar.
    pub(crate) fn eyes(mut self, walking: bool, deck: Option<&Deck>, gaze: Gaze) -> [f64; 7] {
        let (facing, look, height) = match (walking, deck) {
            (true, Some(d)) => (gaze.facing(), gaze.pitch(), d.eye_height(self.feet)),
            _ => (
                Orientation::default(),
                Orientation::default(),
                if walking { 1.56 } else { 1.22 },
            ),
        };
        self.ship.centre = Default::default();
        let view = camera_pose(
            self.ship,
            self.feet,
            facing,
            [0., height, 0.].into(),
            look,
            Default::default(),
        );
        let [x, y, z] = view.position().0.to_array();
        let [i, j, k, w] = view.rotation().to_array();
        [x, y, z, i, j, k, w]
    }
}
