//! Metres, metres per second and radians. Local -Z is forward and +X is right.
use glam::{DQuat, DVec3};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WorldPosition(pub DVec3);

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WorldVelocity(pub DVec3);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LocalOffset(pub DVec3);

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Orientation(DQuat);

impl Orientation {
    pub fn quaternion(self) -> DQuat {
        self.0
    }

    /// Offset from the centre of mass, expressed in ship coordinates.
    /// A world position cannot be supplied as a ship-local offset.
    /// ```compile_fail
    /// use space_core::coordinates::{Orientation, WorldPosition};
    /// let p = WorldPosition::default();
    /// Orientation::default().point(p, p);
    /// ```
    pub fn point(self, centre: WorldPosition, offset: LocalOffset) -> WorldPosition {
        WorldPosition(centre.0 + self.0 * offset.0)
    }

    pub(crate) fn turn(&mut self, right: f64, up: f64) {
        if right.is_finite() && up.is_finite() {
            self.0 =
                (self.0 * DQuat::from_rotation_y(-right) * DQuat::from_rotation_x(up)).normalize();
        }
    }

    pub(crate) fn roll(&mut self, radians: f64) {
        if radians != 0. && radians.is_finite() {
            self.0 = (self.0 * DQuat::from_rotation_z(radians)).normalize();
        }
    }

    pub(crate) fn forward(self) -> DVec3 {
        self.0 * DVec3::NEG_Z
    }
    pub(crate) fn lateral(self, speed: f64) -> WorldVelocity {
        WorldVelocity(self.0 * DVec3::X * speed)
    }
}

impl WorldPosition {
    pub(crate) fn integrate(&mut self, before: WorldVelocity, after: WorldVelocity, dt: f64) {
        self.0 += (before.0 + after.0) * (dt / 2.);
    }
}
