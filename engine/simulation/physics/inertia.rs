//! World-space velocities in m/s. Orientation is never part of stored motion.
use crate::coordinates::WorldVelocity;
use glam::DVec3;

pub(crate) enum Drive {
    Coast,
    Brake,
    Burn(DVec3),
}

#[derive(Clone, Default)]
pub(crate) struct Inertia {
    cruise: DVec3,
    strafe: DVec3,
}

impl Inertia {
    pub(crate) fn cruising(velocity: WorldVelocity) -> Self {
        Self {
            cruise: velocity.0,
            ..Self::default()
        }
    }

    pub(crate) fn target(&self) -> f64 {
        self.cruise.length()
    }

    pub(crate) fn velocity(&self) -> WorldVelocity {
        WorldVelocity(self.cruise + self.strafe)
    }

    // Both drives spend the same per-tick delta-v budget. Releasing a strafe
    // cancels only its own contribution, including after a turn.
    pub(crate) fn apply(&mut self, drive: Drive, lateral: WorldVelocity, budget: f64) {
        let main = match drive {
            Drive::Coast => DVec3::ZERO,
            Drive::Brake => (-self.cruise).clamp_length_max(budget),
            Drive::Burn(forward) => forward * budget,
        };
        let side = (lateral.0 - self.strafe).clamp_length_max(budget);
        let cost = main.length() + side.length();
        let share = if cost > budget { budget / cost } else { 1. };
        self.cruise += main * share;
        self.strafe += side * share;
    }
}
