//! Repeatable movement workload shared by native and WebAssembly probes.
use crate::world3d::{pilot_command, Blueprint, Order, World3d};
use space_core::coordinates::WorldPosition;

pub const SIZES: [usize; 6] = [2, 16, 64, 256, 1024, 4096];

pub struct Formation {
    world: World3d,
    orders: Vec<Order>,
}

impl Formation {
    pub fn new(count: usize) -> Result<Self, String> {
        if !SIZES.contains(&count) {
            return Err("Unsupported benchmark size".into());
        }
        let mut world = World3d::default();
        // One intact Finch flight profile, one seat. No voxel or crew workload.
        let design = world.register(Blueprint::new(51375., 486000., &[[0.; 3]], 0)?);
        let mut orders = Vec::with_capacity(count);
        for i in 0..count {
            let centre = WorldPosition([(i % 64) as f64 * 100., 0., (i / 64) as f64 * 100.].into());
            let id = world.spawn(design, centre)?;
            let ship = world.ship(id).unwrap();
            let order = ship.order(ship.controller, pilot_command(1, (i % 3) as i8 - 1, 1));
            world.steer(order, i as f64 * 0.01, 0.2)?;
            orders.push(order);
        }
        Ok(Self { world, orders })
    }
    pub fn step(&mut self) {
        self.world.step(&self.orders).expect("fixed formation");
    }
    pub fn storage_bytes(&self) -> usize {
        self.world.storage_bytes()
            + size_of::<Vec<Order>>()
            + self.orders.capacity() * size_of::<Order>()
    }
    pub fn verify(&self, ticks: u64) -> bool {
        let ships = self.world.snapshot();
        self.world.tick() == ticks
            && ships.len() == self.orders.len()
            && ships.iter().all(|s| {
                s.pose.centre.0.is_finite() && s.pose.velocity.0.is_finite() && s.target > 0.
            })
    }
}
