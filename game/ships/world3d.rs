//! One clock and one dense body array per 3D scene. IDs are local to a world.
use crate::{
    fleet,
    interior::{Interior, ShipId},
};
use space_core::{
    coordinates::{WorldPosition, WorldVelocity},
    movement::{Body, MotionCommand, Pose},
    timing::{Clock, TickRate},
};

pub use crate::blueprint::{Blueprint, BlueprintId};
pub use crate::fleet::pilot_command;

#[path = "participants.rs"]
mod participants;
pub use participants::{Controller, Participant, PlayerId};

#[derive(Clone, Copy, Debug)]
pub struct Order {
    revision: u64,
    pub ship: ShipId,
    pub source: Controller,
    pub motion: MotionCommand,
}

#[derive(Clone, Copy, Debug)]
pub struct ShipSnapshot {
    revision: u64,
    pub id: ShipId,
    pub blueprint: BlueprintId,
    pub controller: Controller,
    pub pose: Pose,
    pub target: f64,
}

impl ShipSnapshot {
    fn accepts(&self, order: &Order) -> bool {
        order.ship == self.id && order.source == self.controller && order.revision == self.revision
    }
    pub fn order(&self, source: Controller, motion: MotionCommand) -> Order {
        Order {
            revision: self.revision,
            ship: self.id,
            source,
            motion,
        }
    }
}

#[derive(Default)]
pub struct World3d {
    players: Vec<Option<Participant>>,
    clock: Clock,
    tick: u64,
    periodic: Option<f64>,
    designs: Vec<Blueprint>,
    // Tombstones prevent a delayed command from controlling a replacement ship.
    slots: Vec<Option<usize>>,
    bodies: Vec<Body>,
    interiors: Vec<Interior>,
    commands: Vec<MotionCommand>,
    snapshots: Vec<ShipSnapshot>,
}

impl World3d {
    pub fn new(rate: TickRate) -> Self {
        Self {
            clock: Clock::new(rate),
            ..Self::default()
        }
    }

    pub fn register(&mut self, blueprint: Blueprint) -> BlueprintId {
        let id = BlueprintId::new(self.designs.len());
        self.designs.push(blueprint);
        id
    }

    pub fn blueprint(&self, id: BlueprintId) -> Option<&Blueprint> {
        self.designs.get(id.index())
    }

    pub fn spawn(
        &mut self,
        blueprint: BlueprintId,
        centre: WorldPosition,
    ) -> Result<ShipId, String> {
        self.spawn_moving(blueprint, centre, WorldVelocity::default(), 0.)
    }

    pub(crate) fn period(&self) -> Option<f64> {
        self.periodic
    }

    pub(crate) fn periodic(rate: TickRate, side: f64) -> Self {
        assert!(side.is_finite() && side > 0.);
        Self {
            periodic: Some(side),
            ..Self::new(rate)
        }
    }

    pub(crate) fn spawn_moving(
        &mut self,
        blueprint: BlueprintId,
        centre: WorldPosition,
        velocity: WorldVelocity,
        yaw: f64,
    ) -> Result<ShipId, String> {
        let design = self.blueprint(blueprint).ok_or("Unknown blueprint")?;
        let mut body =
            Body::new(centre, design.mass(), design.thrust())?.with_velocity(velocity)?;
        body.steer(yaw, 0.);
        let id = ShipId::new(self.slots.len());
        self.interiors.push(design.interior(id));
        self.slots.push(Some(self.bodies.len()));
        self.snapshots.push(ShipSnapshot {
            id,
            blueprint,
            revision: 0,
            controller: Controller::Ai,
            pose: body.pose(),
            target: body.target(),
        });
        self.bodies.push(body);
        self.commands.push(MotionCommand::default());
        Ok(id)
    }

    fn slot(&self, id: ShipId) -> Option<usize> {
        self.slots.get(id.index()).copied().flatten()
    }

    pub fn despawn(&mut self, id: ShipId) -> bool {
        let Some(i) = self.slot(id) else { return false };
        for player in &mut self.players {
            if player.is_some_and(|p| p.ship == id) {
                *player = None;
            }
        }
        self.slots[id.index()] = None;
        self.bodies.swap_remove(i);
        self.interiors.swap_remove(i);
        self.commands.swap_remove(i);
        self.snapshots.swap_remove(i);
        if let Some(moved) = self.snapshots.get(i) {
            self.slots[moved.id.index()] = Some(i);
        }
        true
    }

    pub fn ship(&self, id: ShipId) -> Option<&ShipSnapshot> {
        self.snapshots.get(self.slot(id)?)
    }
    /// The slice order is valid until the next structural change.
    pub fn snapshot(&self) -> &[ShipSnapshot] {
        &self.snapshots
    }
    pub fn tick(&self) -> u64 {
        self.tick
    }
    pub fn clock(&self) -> &Clock {
        &self.clock
    }
    /// Clamp long real-time pauses consistently for every participant.
    pub fn ticks_due(&mut self, seconds: f64) -> u64 {
        self.clock.advance_seconds(seconds)
    }

    fn transfer(&mut self, id: ShipId, controller: Controller) {
        let i = self.slot(id).expect("occupied ship");
        self.snapshots[i].controller = controller;
        self.snapshots[i].revision += 1;
    }

    /// Mouse and AI steering are instantaneous, including between physics ticks.
    pub fn steer(&mut self, order: Order, right: f64, up: f64) -> Result<(), &'static str> {
        let i = self.slot(order.ship).ok_or("Unknown ship")?;
        if !self.snapshots[i].accepts(&order) || order.source == Controller::Coasting {
            return Err("Wrong controller");
        }
        self.bodies[i].steer(right, up);
        self.snapshots[i].pose = self.bodies[i].pose();
        Ok(())
    }

    /// Validate the entire command batch before any body is changed.
    pub fn step(&mut self, orders: &[Order]) -> Result<(), &'static str> {
        self.step_observed(orders, || {})
    }

    pub(crate) fn step_observed(
        &mut self,
        orders: &[Order],
        after_physics: impl FnOnce(),
    ) -> Result<(), &'static str> {
        if orders.len() != self.bodies.len() {
            return Err("Expected one order per ship");
        }
        for ((ship, order), command) in self.snapshots.iter().zip(orders).zip(&mut self.commands) {
            if !ship.accepts(order) {
                return Err("Stale or unauthorized order");
            }
            *command = if ship.controller == Controller::Coasting {
                MotionCommand::default()
            } else {
                order.motion
            };
        }
        fleet::step_at(&mut self.bodies, &self.commands, self.clock.rate())?;
        for (ship, body) in self.snapshots.iter_mut().zip(&mut self.bodies) {
            if let Some(side) = self.periodic {
                body.wrap(side);
            }
            ship.pose = body.pose();
            ship.target = body.target();
        }
        after_physics();
        self.advance_crew();
        self.tick += 1;
        Ok(())
    }

    pub fn interior(&self, id: ShipId) -> Option<&Interior> {
        self.interiors.get(self.slot(id)?)
    }

    pub(crate) fn interior_mut(&mut self, id: ShipId) -> Option<&mut Interior> {
        let i = self.slot(id)?;
        self.interiors.get_mut(i)
    }

    /// Intact geometry at the current tick. Missing geometry is distinct from air.
    pub fn hull_at(&self, id: ShipId, point: WorldPosition) -> Option<bool> {
        let ship = self.ship(id)?;
        let hull = self.blueprint(ship.blueprint)?.hull()?;
        let delta = WorldPosition(point.0 - ship.pose.centre.0);
        let offset = self.periodic.map_or(delta, |side| delta.periodic(side));
        let local = ship.pose.attitude.quaternion().conjugate() * offset.0;
        Some(hull.contains(space_core::coordinates::LocalOffset(local)))
    }

    pub fn load_hull(
        &mut self,
        id: BlueprintId,
        parts: &[f64],
        pivot: &[f64],
    ) -> Result<usize, String> {
        if self.tick != 0 {
            return Err("Bind hulls before the first tick".into());
        }
        self.designs
            .get_mut(id.index())
            .ok_or("Unknown blueprint")?
            .load_hull(parts, pivot)
    }

    pub fn load_deck(&mut self, id: BlueprintId, cells: &[f64]) -> Result<(), String> {
        let design = self
            .designs
            .get_mut(id.index())
            .ok_or("Unknown blueprint")?;
        design.load_deck(cells)?;
        for (ship, room) in self.snapshots.iter().zip(&mut self.interiors) {
            if ship.blueprint == id {
                design.attach(room);
            }
        }
        Ok(())
    }

    /// Reserved payload, counting each shared seat array and deck layout once.
    /// Excludes allocator headers, external orders, renderer and Rayon workers.
    pub fn storage_bytes(&self) -> usize {
        fn bytes<T>(values: &Vec<T>) -> usize {
            values.capacity() * size_of::<T>()
        }
        size_of::<Self>()
            + bytes(&self.players)
            + bytes(&self.designs)
            + bytes(&self.slots)
            + bytes(&self.bodies)
            + bytes(&self.interiors)
            + self
                .interiors
                .iter()
                .map(Interior::roster_bytes)
                .sum::<usize>()
            + bytes(&self.snapshots)
            + bytes(&self.commands)
            + self
                .designs
                .iter()
                .map(Blueprint::storage_bytes)
                .sum::<usize>()
    }
}
