//! Interactive encounter. Use the same fleet, colliders and CCD as the replay.
use super::*;
const FLIGHT_SPEED: f64 = 50.;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Pilot {
    simulation: Trial,
    acceleration: f64,
    strafe: Vector,
    impact: f64,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Pilot {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(
        json: &str,
        kind: &str,
        count: usize,
        selected: usize,
        seed: u32,
    ) -> Result<Pilot, String> {
        if count < 2 {
            return Err("Select a fleet".into());
        }
        let mut simulation = Trial::create(json, kind, count / 2, true, (count, selected, seed))?;
        let width = (count / 2).isqrt().next_power_of_two();
        let rows = count / 2 / width;
        let acceleration = simulation.pilot_acceleration;
        for (i, &handle) in simulation.handles.iter().enumerate() {
            // Put the first lane in the centre. Offset other opposing lanes so
            // thousands of unrelated impacts don't stall the pilot's controls.
            let lane = (i / 2 + rows / 2 * width + width / 2) % (count / 2);
            let sign = if i % 2 == 0 { 1. } else { -1. };
            let x = (lane % width) as f64 - (width / 2) as f64;
            let y = (lane / width) as f64 - (rows / 2) as f64;
            let shift = if i % 2 == 1 && i != 1 { 42. } else { 0. };
            let stagger = if i < 2 {
                0.
            } else {
                ((lane * 17) % 19) as f64 * 24. - 216.
            };
            let body = &mut simulation.world.bodies[handle];
            body.set_translation(
                Vector::new(x * 90., y * 90. + shift, sign * (300. + stagger)),
                true,
            );
            body.set_linvel(Vector::NEG_Z * sign * FLIGHT_SPEED, true);
        }
        Ok(Self {
            simulation,
            acceleration,
            strafe: Vector::ZERO,
            impact: 0.,
        })
    }

    pub fn fleet_types(&self) -> Vec<u8> {
        self.simulation.fleet_types()
    }
    pub fn poses(&self, out: &mut [f32]) {
        self.simulation.poses(out)
    }

    /// Local yaw, pitch and roll are angular rates in radians per second.
    pub fn fly(&mut self, throttle: f64, side: f64, yaw: f64, pitch: f64, roll: f64) {
        let sim = &mut self.simulation;
        let dt = sim.world.integration_parameters.dt;
        let body = &mut sim.world.bodies[sim.handles[0]];
        let rotation = *body.rotation();
        // Leave the angular impulse visible before the stabilizer recovers.
        let target = rotation * Vector::new(pitch, -yaw, roll);
        let spin = body.angvel();
        body.set_angvel(spin + (target - spin).clamp_length_max(5. * dt), true);
        let velocity = body.linvel();
        let budget = self.acceleration * dt;
        let thrust = if throttle < 0. {
            (self.strafe - velocity).clamp_length_max(budget)
        } else {
            rotation * Vector::NEG_Z * (budget * throttle)
        };
        let lateral = (rotation * Vector::X * (side * 5.) - self.strafe).clamp_length_max(budget);
        let scale = budget / (thrust.length() + lateral.length()).max(budget);
        self.strafe += lateral * scale;
        body.set_linvel(velocity + (thrust + lateral) * scale, true);
        // Rapier CCD can miss a pair of opposing single-voxel faces. Limit
        // relative travel when the pilot can reach another ship this tick.
        let count = pilot_substeps(sim, dt);
        sim.world.integration_parameters.dt = dt / f64::from(count);
        let collider = sim.world.bodies[sim.handles[0]].colliders()[0];
        for _ in 0..count {
            sim.world.step();
            for pair in sim.world.narrow_phase.contact_pairs_with(collider) {
                self.impact = self.impact.max(pair.total_impulse_magnitude());
            }
        }
        sim.world.integration_parameters.dt = dt;
        sim.ticks += 1;
    }

    pub fn telemetry(&self) -> Vec<f64> {
        let body = |i: usize| &self.simulation.world.bodies[self.simulation.handles[i]];
        let delta = body(1).translation() - body(0).translation();
        let closing = (body(0).linvel() - body(1).linvel()).dot(delta.normalize_or_zero());
        vec![
            body(0).linvel().length(),
            delta.length(),
            closing,
            self.impact,
            self.simulation.ticks as f64,
        ]
    }
}

fn pilot_substeps(sim: &Trial, dt: f64) -> u32 {
    let player = &sim.world.bodies[sim.handles[0]];
    let radius = sim.radii[sim.types[0] as usize];
    let spin = player.angvel().length() * radius;
    let mut steps = 1;
    for (i, &handle) in sim.handles.iter().enumerate().skip(1) {
        let other = &sim.world.bodies[handle];
        let r = sim.radii[sim.types[i] as usize];
        let speed = (other.linvel() - player.linvel()).length();
        let reach = radius + r + dt * speed;
        if other.translation().distance_squared(player.translation()) <= reach * reach {
            let travel = dt * (speed + spin + other.angvel().length() * r);
            steps = steps.max((travel / CELL_METRES).ceil() as u32);
        }
    }
    steps.min(12)
}
