//! Fixed membership. Slot zero always belongs to the local player.
use super::Sortie;
#[path = "maneuvers.rs"]
mod maneuvers;
use crate::{
    interior::SeatId,
    world3d::{Blueprint, Order, World3d},
};
pub use maneuvers::{Behavior, Pattern};
use space_core::{
    coordinates::{WorldPosition, WorldVelocity},
    movement::Pose,
    timing::TickRate,
};

const SIDE: f64 = 30_000.;
const SPACING: f64 = 150.;

#[derive(Default)]
pub struct FleetPlan {
    designs: Vec<(Blueprint, SeatId)>,
    weighted: Vec<usize>,
}

impl FleetPlan {
    pub fn add(
        &mut self,
        mass: f64,
        thrust: f64,
        seats: &[[f64; 3]],
        helm: usize,
        weight: u8,
    ) -> Result<(), String> {
        if weight == 0 || self.designs.len() >= 256 {
            return Err("Invalid fleet catalog".into());
        }
        let design = Blueprint::new(mass, thrust, seats, helm)?;
        self.weighted
            .extend(std::iter::repeat_n(self.designs.len(), weight as usize));
        self.designs.push((design, SeatId::new(helm)));
        Ok(())
    }

    pub fn launch(
        self,
        selected: usize,
        rate: TickRate,
        count: usize,
        behavior: Behavior,
    ) -> Result<Sortie, String> {
        let (width, height, depth) = dimensions(count)?;
        let helm = self.designs.get(selected).ok_or("Missing player ship")?.1;
        let mut world = if count == 1 {
            World3d::new(rate)
        } else {
            World3d::periodic(rate, SIDE)
        };
        let ids = self
            .designs
            .into_iter()
            .map(|(b, _)| world.register(b))
            .collect::<Vec<_>>();
        let velocity = WorldVelocity([0., 0., if count == 1 { 0. } else { -100. }].into());
        let id = world.spawn_moving(ids[selected], Default::default(), velocity)?;
        let player = world.add_player();
        world
            .board(player, id, Some(helm))
            .ok_or("Cannot occupy helm")?;
        populate(width, height, depth, |centre| {
            let slot = world.snapshot().len();
            let kind = self.weighted[behavior.pick(slot, self.weighted.len())];
            world.spawn_moving(ids[kind], centre, velocity).map(|_| ())
        })?;
        let orders = world
            .snapshot()
            .iter()
            .map(|s| s.order(s.controller, Default::default()))
            .collect();
        let previous = world.snapshot()[1..].iter().map(|s| s.pose).collect();
        Ok(Sortie {
            previous,
            behavior,
            world,
            orders,
            player,
            id,
            history: Default::default(),
        })
    }
}

fn dimensions(count: usize) -> Result<(i32, i32, i32), String> {
    Ok(match count {
        1 => (1, 1, 1),
        16 => (2, 2, 4),
        64 => (4, 4, 4),
        256 => (8, 4, 8),
        1024 => (8, 8, 16),
        4096 => (16, 16, 16),
        _ => return Err("Unsupported fleet size".into()),
    })
}

impl Sortie {
    pub fn at_scale(
        mass: f64,
        thrust: f64,
        seats: &[[f64; 3]],
        helm: usize,
        rate: TickRate,
        count: usize,
    ) -> Result<Self, String> {
        let mut plan = FleetPlan::default();
        plan.add(mass, thrust, seats, helm, 1)?;
        plan.launch(0, rate, count, Behavior::default())
    }

    pub(super) fn period(&self) -> Option<f64> {
        (self.orders.len() > 1).then_some(SIDE)
    }

    pub fn storage_bytes(&self) -> usize {
        self.world.storage_bytes()
            + self.previous.capacity() * size_of::<Pose>()
            + self.orders.capacity() * size_of::<Order>()
    }

    pub fn fleet_types(&self) -> Vec<u8> {
        self.world.snapshot()[1..]
            .iter()
            .map(|s| s.blueprint.index() as u8)
            .collect()
    }

    pub(super) fn prepare_fleet(&mut self, capture: bool) {
        let tick = self.world.tick();
        let hz = self.clock().rate().hz();
        for (i, ship) in self.world.snapshot()[1..].iter().enumerate() {
            if capture {
                self.previous[i] = ship.pose;
            }
            if self.behavior.pattern != Pattern::Straight {
                self.orders[i + 1].motion = self.behavior.command(i + 1, tick, hz);
            }
        }
    }

    /// Packed XYZ and quaternion, in player-relative metres with world axes.
    pub fn fleet_frames(&self, interpolate: bool, out: &mut [f32]) -> Result<(), String> {
        let others = &self.world.snapshot()[1..];
        if out.len() != others.len() * 7 {
            return Err("Expected one pose per other ship".into());
        }
        let origin = self.frame(interpolate).ship.centre.0;
        let alpha = if interpolate {
            self.clock().alpha()
        } else {
            1.
        };
        for ((ship, prior), dst) in others
            .iter()
            .zip(&self.previous)
            .zip(out.as_chunks_mut::<7>().0)
        {
            let pose = ship.pose;
            let step = WorldPosition(pose.centre.0 - prior.centre.0).periodic(SIDE);
            let delta =
                WorldPosition(pose.centre.0 - origin - step.0 * (1. - alpha)).periodic(SIDE);
            dst[..3].copy_from_slice(&delta.0.as_vec3().to_array());
            let q = prior
                .attitude
                .interpolate(pose.attitude, alpha)
                .quaternion();
            dst[3..].copy_from_slice(&q.as_quat().to_array());
        }
        Ok(())
    }
}

fn populate(
    width: i32,
    height: i32,
    depth: i32,
    mut spawn: impl FnMut(WorldPosition) -> Result<(), String>,
) -> Result<(), String> {
    for z in 0..depth {
        for y in 0..height {
            for x in 0..width {
                let offset = [x - width / 2, y - height / 2, depth / 4 - z];
                if offset == [0; 3] {
                    continue;
                }
                let centre = WorldPosition(offset.map(|n: i32| f64::from(n) * SPACING).into());
                spawn(centre)?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "convoy_tests.rs"]
mod tests;
