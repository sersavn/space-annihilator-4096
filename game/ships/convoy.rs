//! Fixed membership. Slot zero always belongs to the local player.
use super::Sortie;
#[path = "fleet_layout.rs"]
mod fleet_layout;
use fleet_layout::{Layout, Route};
#[path = "maneuvers.rs"]
mod maneuvers;
use crate::{
    interior::{SeatId, ShipId},
    world3d::{Blueprint, PlayerId, World3d},
};
pub use maneuvers::{Behavior, Pattern};
use space_core::{
    coordinates::{WorldPosition, WorldVelocity},
    timing::TickRate,
};

#[derive(Default)]
pub struct FleetPlan {
    route: Route,
    designs: Vec<(Blueprint, SeatId)>,
    weighted: Vec<usize>,
}

impl FleetPlan {
    /// A crossing can be one pass or periodic.
    pub fn opposing(&mut self, repeat: bool) {
        self.route = Route::Wings { repeat };
    }

    pub fn battle_groups(&mut self, repeat: bool) {
        self.route = Route::Groups { repeat };
    }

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

    fn flagship(&self) -> usize {
        self.designs
            .iter()
            .enumerate()
            .max_by(|(_, a), (_, b)| a.0.mass().total_cmp(&b.0.mass()))
            .map(|(i, _)| i)
            .unwrap_or_default()
    }

    pub fn launch(
        self,
        selected: usize,
        rate: TickRate,
        count: usize,
        behavior: Behavior,
    ) -> Result<Sortie, String> {
        let flagship = self.flagship();
        let layout = Layout::new(count, self.route)?;
        let helm = self.designs.get(selected).ok_or("Missing player ship")?.1;
        let mut world = match layout.period() {
            Some(side) => World3d::periodic(rate, side),
            None => World3d::new(rate),
        };
        let ids = self
            .designs
            .into_iter()
            .map(|(b, _)| world.register(b))
            .collect::<Vec<_>>();
        let velocity = WorldVelocity([0., 0., if count == 1 { 0. } else { -100. }].into());
        let id = world.spawn_moving(ids[selected], Default::default(), velocity, 0.)?;
        let player = world.add_player();
        world
            .board(player, id, Some(helm))
            .ok_or("Cannot occupy helm")?;
        layout.populate(|centre, reverse, leader| {
            let slot = world.snapshot().len();
            let kind = if leader {
                flagship
            } else {
                self.weighted[behavior.pick(slot, self.weighted.len())]
            };
            let motion = if reverse {
                WorldVelocity(-velocity.0)
            } else {
                velocity
            };
            let yaw = if reverse { std::f64::consts::PI } else { 0. };
            world.spawn_moving(ids[kind], centre, motion, yaw)?;
            Ok(())
        })?;
        Ok(Sortie::from_fleet(world, player, id, behavior))
    }
}

impl Sortie {
    fn from_fleet(world: World3d, player: PlayerId, id: ShipId, behavior: Behavior) -> Self {
        let orders = world
            .snapshot()
            .iter()
            .map(|s| s.order(s.controller, Default::default()))
            .collect();
        let previous = world.snapshot()[1..].iter().map(|s| s.pose).collect();
        Self {
            previous,
            behavior,
            world,
            orders,
            player,
            id,
            history: Default::default(),
        }
    }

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
        self.world.period()
    }

    pub fn install_hull(
        &mut self,
        design: usize,
        parts: &[f64],
        pivot: &[f64],
    ) -> Result<usize, String> {
        self.world
            .load_hull(crate::world3d::BlueprintId::new(design), parts, pivot)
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
        let period = self.period();
        let nearest = |p: WorldPosition| period.map_or(p, |side| p.periodic(side));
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
            let step = nearest(WorldPosition(pose.centre.0 - prior.centre.0));
            let delta = nearest(WorldPosition(
                pose.centre.0 - origin - step.0 * (1. - alpha),
            ));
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

#[cfg(test)]
#[path = "convoy_tests.rs"]
mod tests;
