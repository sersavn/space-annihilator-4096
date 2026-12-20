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

    pub fn interpolate(self, next: Self, alpha: f64) -> Self {
        Self(self.0.slerp(next.0, alpha).normalize())
    }

    pub fn turn(&mut self, right: f64, up: f64) {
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
    /// Nearest periodic image around zero, in a cube with positive finite side.
    pub fn periodic(self, side: f64) -> Self {
        Self(self.0 - (self.0 / side + 0.5).floor() * side)
    }

    pub(crate) fn integrate(&mut self, before: WorldVelocity, after: WorldVelocity, dt: f64) {
        self.0 += (before.0 + after.0) * (dt / 2.);
    }
}

/// Velocity relative to the deck. No ship translation or angular velocity.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct LocalVelocity(pub DVec3);

#[derive(Clone, Copy, Debug)]
pub enum World {}
#[derive(Clone, Copy, Debug)]
pub enum Ship {}

/// Rigid change of frame. Translation is expressed in the destination frame.
/// ```compile_fail
/// use space_core::coordinates::{Transform,Ship,World};
/// fn invalid(ship: Transform<Ship, World>) { ship.then(ship); }
/// ```
#[derive(Clone, Copy, Debug)]
pub struct Transform<From, To> {
    translation: DVec3,
    rotation: DQuat,
    frames: std::marker::PhantomData<(From, To)>,
}

impl<A, B> Transform<A, B> {
    fn rigid(translation: DVec3, rotation: DQuat) -> Self {
        Self {
            translation,
            rotation,
            frames: std::marker::PhantomData,
        }
    }

    pub fn then<C>(self, parent: Transform<B, C>) -> Transform<A, C> {
        Transform::rigid(
            parent.translation + parent.rotation * self.translation,
            (parent.rotation * self.rotation).normalize(),
        )
    }

    pub fn inverse(self) -> Transform<B, A> {
        let rotation = self.rotation.conjugate();
        Transform::rigid(rotation * -self.translation, rotation)
    }

    pub fn rotation(&self) -> DQuat {
        self.rotation
    }
}

impl Transform<Ship, World> {
    pub fn ship(centre: WorldPosition, attitude: Orientation) -> Self {
        Self::rigid(centre.0, attitude.0)
    }
}

impl<A> Transform<A, World> {
    pub fn position(&self) -> WorldPosition {
        WorldPosition(self.translation)
    }
}

impl<A> Transform<A, Ship> {
    pub fn aboard(offset: LocalOffset, facing: Orientation) -> Self {
        Self::rigid(offset.0, facing.0)
    }
    pub fn offset(&self) -> LocalOffset {
        LocalOffset(self.translation)
    }
}

impl Orientation {
    pub fn looking(right: f64, up: f64) -> Self {
        let mut orientation = Self::default();
        orientation.turn(right, up);
        orientation
    }
}

/// A child attached to a local frame, e.g. the eyes relative to the character.
impl<A, B> Transform<A, B> {
    pub fn child<C>(&self, metres: DVec3, facing: Orientation) -> Transform<C, A> {
        Transform::rigid(metres, facing.0)
    }
}
