//! Isolated full-fleet trial. Only one solver owns a body during the measured run.
use rapier3d_f64::prelude::*;
use serde::Deserialize;
use space_core::hull::{Hull, CELL_METRES};
use space_game::sortie::convoy::{Behavior, FleetPlan};
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;
use web_time::Instant;

mod pilot;
pub use pilot::Pilot;

const COUNT: usize = 4096;
const SPEED: f64 = 100.;
#[derive(Deserialize)]
struct Model {
    mass: f64,
    thrust: f64,
    pivot: [f64; 3],
    cells: Vec<([i32; 3], f64)>,
    weight: u8,
}

fn formation(
    models: &[Model],
    count: usize,
    selected: usize,
    seed: u32,
) -> Result<space_game::sortie::Sortie, String> {
    let mut plan = FleetPlan::default();
    for m in models {
        plan.add(m.mass, m.thrust, &[[0.; 3]], 0, m.weight)?;
    }
    let fleet = plan.launch(
        selected,
        Default::default(),
        count,
        Behavior {
            seed,
            ..Default::default()
        },
    )?;
    Ok(fleet)
}

#[cfg(not(target_arch = "wasm32"))]
pub fn baseline(json: &str) -> Vec<f64> {
    let models: Vec<Model> = serde_json::from_str(json).unwrap();
    let mut fleet = formation(&models, COUNT, 1, 4096).unwrap();
    let mut times = vec![];
    for _ in 0..180 {
        let start = Instant::now();
        fleet.advance(1. / 60., 0, 0, 0);
        times.push(start.elapsed().as_secs_f64() * 1000.);
    }
    assert_eq!(fleet.world().tick(), 180);
    times
}

struct Design {
    shape: SharedShape,
    offset: Vector,
    properties: MassProperties,
    nose: f64,
    radius: f64,
}
impl Model {
    fn build(&self, kind: &str) -> Result<Design, String> {
        let pivot = Vector::from_array(self.pivot);
        let mut inertia = Matrix::ZERO;
        let hull = Hull::build(self.cells.iter().map(|&(cell, _)| cell), self.pivot.into())?;
        let bounds = hull.local_bounds();
        let min = Vector::from_array(bounds.min.to_array());
        let max = Vector::from_array(bounds.max.to_array());
        let mut mass = 0.;
        let mut moment = Vector::ZERO;

        for &(cell, kg) in &self.cells {
            let lo = Vector::from_array(cell.map(f64::from)) * CELL_METRES - pivot;

            let r = lo + CELL_METRES / 2.;
            // Cube inertia plus the parallel-axis contribution at the catalogue pivot.
            let outer = Matrix::from_cols(r * r.x, r * r.y, r * r.z);
            inertia +=
                (Matrix::IDENTITY * (r.length_squared() + CELL_METRES.powi(2) / 6.) - outer) * kg;
            mass += kg;
            moment += r * kg;
        }
        if !((mass - self.mass).abs() < mass * 1e-9 && moment.length() < mass * 1e-8) {
            return Err("Catalogue mass or centre mismatch".into());
        }
        let (shape, offset) = if kind == "box" {
            let h = (max - min) / 2.;
            (SharedShape::cuboid(h.x, h.y, h.z), (max + min) / 2.)
        } else if kind == "convex" {
            // Hull of cube corners = hull of occupied centres expanded by the half-cell box.
            let centres: Vec<_> = self
                .cells
                .iter()
                .map(|(p, _)| (Vector::from_array(p.map(f64::from)) + 0.5) * CELL_METRES - pivot)
                .collect();
            let (vertices, _) = rapier3d_f64::parry::transformation::convex_hull(&centres);
            let mut corners = Vec::new();
            for v in vertices {
                for i in 0..8 {
                    let offset =
                        Vector::new((i & 1) as f64, ((i >> 1) & 1) as f64, ((i >> 2) & 1) as f64);
                    corners.push(v + (offset - 0.5) * CELL_METRES);
                }
            }
            (
                SharedShape::convex_hull(&corners).expect("3D hull"),
                Vector::ZERO,
            )
        } else {
            let coords: Vec<_> = hull
                .occupied_cells()
                .map(|[x, y, z]| IVector::new(x.into(), y.into(), z.into()))
                .collect();
            (
                SharedShape::voxels(Vector::splat(CELL_METRES), &coords),
                -pivot,
            )
        };
        Ok(Design {
            shape,
            offset,
            nose: -min.z,
            radius: min.abs().max(max.abs()).length(),
            properties: MassProperties::with_inertia_matrix(Vector::ZERO, mass, inertia),
        })
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Trial {
    world: PhysicsWorld,
    handles: Vec<RigidBodyHandle>,
    types: Vec<u8>,
    impacts: Vec<bool>,
    momentum: Vector,
    scale: f64,
    peak: usize,
    paired: bool,
    pilot_acceleration: f64,
    radii: Vec<f64>,
    first: usize,
    ticks: usize,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Trial {
    /// spacing=0 is a formation flight. Positive spacing is the number of
    /// pairs scheduled per tick. Lanes are separated to isolate each encounter.
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(json: &str, kind: &str, spacing: usize, ccd: bool) -> Result<Trial, String> {
        Self::create(json, kind, spacing, ccd, (COUNT, 1, 4096))
    }
}

impl Trial {
    fn create(
        json: &str,
        kind: &str,
        spacing: usize,
        ccd: bool,
        (count, selected, seed): (usize, usize, u32),
    ) -> Result<Self, String> {
        if !matches!(kind, "box" | "voxel" | "convex") {
            return Err("Unknown collider".into());
        }
        let models: Vec<Model> = serde_json::from_str(json).map_err(|e| e.to_string())?;
        let fleet = formation(&models, count, selected, seed)?;
        let designs: Vec<_> = models
            .iter()
            .map(|m| m.build(kind))
            .collect::<Result<_, _>>()?;
        let mut world = PhysicsWorld::new();
        world.gravity = Vector::ZERO;
        world.integration_parameters.dt = 1. / 60.;
        let mut handles = Vec::with_capacity(count);
        let mut types = Vec::with_capacity(count);
        let mut momentum = Vector::ZERO;
        let mut scale = 0.;
        for (i, s) in fleet.world().snapshot().iter().enumerate() {
            let id = s.blueprint.index();
            types.push(id as u8);
            let d = &designs[id];
            let mut position = Vector::from_array(s.pose.centre.0.to_array());
            let reverse = spacing > 0 && i % 2 == 1;
            let sign = if reverse { -1. } else { 1. };
            if let Some(wave) = (i / 2).checked_div(spacing) {
                let lane = i / 2;
                let gap = (30.5 + wave as f64) * SPEED / 60.;
                position = Vector::new(
                    ((lane % 64) as f64 - 32.) * 150.,
                    ((lane / 64) as f64 - 16.) * 150.,
                    sign * (gap + d.nose),
                );
            }
            let velocity = Vector::NEG_Z * sign * SPEED;
            let body = RigidBodyBuilder::dynamic()
                .translation(position)
                .rotation(if reverse {
                    Vector::Y * std::f64::consts::PI
                } else {
                    Vector::ZERO
                })
                .linvel(velocity)
                .ccd_enabled(ccd)
                .can_sleep(false)
                .additional_mass_properties(d.properties)
                .user_data(i as u128);
            let collider = ColliderBuilder::new(d.shape.clone())
                .translation(d.offset)
                .density(0.)
                .friction(0.25)
                .restitution(0.15)
                .user_data(i as u128);
            let (handle, _) = world.insert(body, collider);
            handles.push(handle);
            momentum += velocity * models[id].mass;
            scale += SPEED * models[id].mass;
        }
        Ok(Self {
            world,
            handles,
            types,
            impacts: vec![false; count / 2],
            momentum,
            scale,
            peak: 0,
            paired: spacing > 0,
            radii: designs.iter().map(|d| d.radius).collect(),
            pilot_acceleration: models[selected].thrust / models[selected].mass,
            first: 0,
            ticks: 0,
        })
    }
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Trial {
    pub fn fleet_types(&self) -> Vec<u8> {
        self.types.clone()
    }
    pub fn poses(&self, out: &mut [f32]) {
        assert_eq!(out.len(), self.handles.len() * 7);
        for (dst, &h) in out.as_chunks_mut::<7>().0.iter_mut().zip(&self.handles) {
            let body = &self.world.bodies[h];
            dst[..3].copy_from_slice(&body.translation().to_array().map(|x| x as f32));
            dst[3..].copy_from_slice(&body.rotation().to_array().map(|x| x as f32));
        }
    }

    pub fn step(&mut self) -> f64 {
        let start = Instant::now();
        self.world.step();
        let ms = start.elapsed().as_secs_f64() * 1000.;
        self.ticks += 1;
        let mut active = 0;
        for pair in self.world.narrow_phase.contact_pairs() {
            if pair.total_impulse_magnitude() <= 0. {
                continue;
            }
            let a = self.world.colliders[pair.collider1].user_data as usize;
            let b = self.world.colliders[pair.collider2].user_data as usize;
            if a / 2 == b / 2 {
                self.impacts[a / 2] = true;
            }
            if self.first == 0 {
                self.first = self.ticks;
            }
            active += 1;
        }
        self.peak = self.peak.max(active);
        ms
    }

    pub fn report(&self) -> String {
        let mut momentum = Vector::ZERO;
        let mut changed = 0;
        let mut spin = 0.0_f64;
        let mut crossed = 0;
        for pair in self.handles.as_chunks::<2>().0 {
            let [a, b] = [&self.world.bodies[pair[0]], &self.world.bodies[pair[1]]];
            if self.paired && a.translation().z < b.translation().z {
                crossed += 1;
            }
            for body in [a, b] {
                assert!(
                    body.translation().is_finite()
                        && body.rotation().is_finite()
                        && body.linvel().is_finite()
                        && body.angvel().is_finite()
                );
                if (body.linvel()
                    - Vector::NEG_Z
                        * (if self.paired && body.user_data % 2 == 1 {
                            -SPEED
                        } else {
                            SPEED
                        }))
                .length()
                    > 1e-5
                {
                    changed += 1;
                }
                momentum += body.linvel() * body.mass();
                spin = spin.max(body.angvel().length());
            }
        }
        serde_json::json!({"ticks":self.ticks,"ships":self.handles.len(),"impulse_pairs":self.impacts.iter().filter(|v|**v).count(),"peak_pairs":self.peak,"first":self.first,"changed":changed,"max_spin":spin,"reversed_order":crossed,"momentum_error":(momentum-self.momentum).length()/self.scale}).to_string()
    }
}

#[cfg(test)]
mod tests;
