//! Walking on intact voxel decks, in ship-local metres.
use glam::DVec3;
use space_core::{
    coordinates::{LocalOffset, LocalVelocity, Orientation},
    timing::TickRate,
};
use std::{collections::BTreeMap, sync::Arc};

const RADIUS: f64 = 0.31;
const HEIGHT: f64 = 1.7;
const WALK: f64 = 1.8;
const HALF: f64 = 0.25;

/// Horizontal distance from a point to a half-metre voxel.
fn distance(p: DVec3, cell: DVec3) -> f64 {
    let d = ((p - cell).abs() - DVec3::splat(HALF)).max(DVec3::ZERO);
    d.x.hypot(d.z)
}

#[derive(Default)]
struct Geometry {
    bytes: usize,
    columns: BTreeMap<(i32, i32), Vec<(DVec3, i32)>>,
    doors: Vec<(DVec3, u32)>,
}

#[derive(Default, Clone)]
pub struct Deck {
    origin: DVec3,
    geometry: Arc<Geometry>,
    open: u32,
}

impl Deck {
    fn cell_key(origin: DVec3, p: DVec3) -> (i32, i32) {
        let d = (p - origin) * 2.;
        (d.x.round() as i32, d.z.round() as i32)
    }

    /// Centres in ship metres. Positive tags are door numbers, -1 stairs, -2 lift landings.
    pub fn build(cells: &[f64], start: LocalOffset) -> Result<Self, String> {
        let (records, extra) = cells.as_chunks::<4>();
        if !extra.is_empty() {
            return Err("Incomplete deck cell".into());
        }
        let mut deck = Self {
            origin: start.0,
            ..Self::default()
        };
        let geometry = Arc::get_mut(&mut deck.geometry).expect("new geometry");
        for &[x, y, z, tag] in records {
            let p = DVec3::new(x, y, z);
            if !p.is_finite() || tag.fract() != 0. || !(-2.0..=32.).contains(&tag) {
                return Err("Invalid deck cell".into());
            }
            if tag > 0. {
                geometry.doors.push((p, 1 << (tag as u32 - 1)));
            }
            geometry
                .columns
                .entry(Self::cell_key(start.0, p))
                .or_default()
                .push((p, tag as i32));
        }
        geometry.bytes = Self::payload_size(geometry);
        if !deck.clear(start.0) {
            return Err("Blocked cabin spawn".into());
        }
        Ok(deck)
    }

    /// Payload only. Map node padding and Arc headers are allocator-dependent.
    pub(crate) fn storage_bytes(&self) -> usize {
        self.geometry.bytes
    }

    fn payload_size(g: &Geometry) -> usize {
        size_of::<Geometry>()
            + g.doors.capacity() * size_of::<(DVec3, u32)>()
            + g.columns
                .values()
                .map(|v| {
                    size_of::<(i32, i32)>()
                        + size_of_val(v)
                        + v.capacity() * size_of::<(DVec3, i32)>()
                })
                .sum::<usize>()
    }

    fn nearby(&self, p: DVec3) -> impl Iterator<Item = (DVec3, i32)> + '_ {
        let (x, z) = Self::cell_key(self.origin, p);
        (x - 1..=x + 1)
            .flat_map(move |i| {
                (z - 1..=z + 1).filter_map(move |j| self.geometry.columns.get(&(i, j)))
            })
            .flatten()
            .copied()
            .filter(move |(c, _)| distance(p, *c) < RADIUS)
    }

    fn overlaps(p: DVec3, c: DVec3) -> bool {
        c.y + HALF > p.y + 1e-7 && c.y - HALF < p.y + HEIGHT
    }

    // A stair tread can overlap a low lintel at the edge of a landing.
    fn on_stair(&self, p: DVec3) -> bool {
        self.nearby(p)
            .any(|(c, t)| t == -1 && (c.y + HALF - p.y).abs() < 1e-7)
    }

    pub fn eye_height(&self, p: LocalOffset) -> f64 {
        if self.on_stair(p.0)
            && self
                .nearby(p.0)
                .any(|(c, t)| t == 0 && Self::overlaps(p.0, c))
        {
            1.32
        } else {
            1.56
        }
    }

    fn clear(&self, p: DVec3) -> bool {
        let mut floor = false;
        for (c, t) in self.nearby(p) {
            if t > 0 && self.open & (1 << (t - 1)) != 0 {
                continue;
            }
            if t == 0 && c.y - HALF >= p.y + 1.5 - 1e-7 && Self::overlaps(p, c) && self.on_stair(p)
            {
                continue;
            }
            if t != -2 && Self::overlaps(p, c) {
                return false;
            }
            if (p.y - c.y - HALF).abs() < 1e-7 && (t == -1 || distance(p, c) < 1e-7) {
                floor = true;
            }
        }
        floor
    }

    fn landing(&self, previous: DVec3, p: DVec3) -> Option<DVec3> {
        if self.clear(p) {
            return Some(p);
        }
        for dy in [0.5, -0.5] {
            let dest = p + DVec3::Y * dy;
            let stair = self
                .nearby(p)
                .any(|(c, t)| t == -1 && (c.y + HALF - dest.y).abs() < 1e-7);
            let leaving = dy < 0.
                && self
                    .nearby(previous)
                    .any(|(c, t)| t == -1 && (c.y + HALF - p.y).abs() < 1e-7);
            if (stair || leaving) && self.clear(dest) {
                return Some(dest);
            }
        }
        None
    }

    pub fn lift(&self, at: LocalOffset, up: bool) -> Option<LocalOffset> {
        let p = at.0;
        let col = self.geometry.columns.get(&Self::cell_key(self.origin, p))?;
        if !col
            .iter()
            .any(|(c, t)| *t == -2 && (c.y + HALF - p.y).abs() < 1e-7)
        {
            return None;
        }
        col.iter()
            .filter(|(_, t)| *t == -2)
            .map(|(c, _)| p.with_y(c.y + HALF))
            .filter(|q| if up { q.y > p.y + 0.1 } else { q.y < p.y - 0.1 })
            .min_by(|a, b| (a.y - p.y).abs().total_cmp(&(b.y - p.y).abs()))
            .filter(|q| self.clear(*q))
            .map(LocalOffset)
    }

    pub fn nearest(&self, p: LocalOffset) -> u32 {
        self.geometry
            .doors
            .iter()
            .filter(|(c, _)| Self::overlaps(p.0, *c))
            .map(|(c, bit)| (distance(p.0, *c), *bit))
            .filter(|(d, _)| *d < 1.)
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map_or(0, |(_, bit)| bit)
    }

    pub fn can_toggle(&self, p: LocalOffset) -> bool {
        let bit = self.nearest(p);
        bit != 0
            && (self.open & bit == 0
                || !self.geometry.doors.iter().any(|(c, b)| {
                    *b == bit && Self::overlaps(p.0, *c) && distance(p.0, *c) < RADIUS
                }))
    }
    pub fn toggle(&mut self, p: LocalOffset) {
        if self.can_toggle(p) {
            self.open ^= self.nearest(p);
        }
    }
    pub fn mask(&self) -> u32 {
        self.open
    }

    /// Resolve one tick, sliding along free axes. At 30 Hz travel is at most 6 cm.
    pub fn resolve(
        &self,
        at: LocalOffset,
        velocity: LocalVelocity,
        rate: TickRate,
    ) -> LocalVelocity {
        if !velocity.0.is_finite() {
            return LocalVelocity::default();
        }
        let mut v = velocity.0;
        v.y = 0.;
        v = v.clamp_length_max(WALK);
        let mut p = at.0;
        for axis in [0, 2] {
            let mut next = p;
            next[axis] += v[axis] / rate.hz() as f64;
            if let Some(dest) = self.landing(p, next) {
                p = dest;
            }
        }
        LocalVelocity((p - at.0) * rate.hz() as f64)
    }
}

#[derive(Default, Clone, Copy, Debug)]
pub struct Gaze {
    yaw: f64,
    pitch: f64,
}
impl Gaze {
    pub fn look(&mut self, right: f64, up: f64) {
        if right.is_finite() && up.is_finite() {
            self.yaw = (self.yaw + right) % std::f64::consts::TAU;
            self.pitch = (self.pitch + up).clamp(-1.45, 1.45);
        }
    }

    pub fn facing(&self) -> Orientation {
        Orientation::looking(self.yaw, 0.)
    }

    pub fn pitch(&self) -> Orientation {
        Orientation::looking(0., self.pitch)
    }

    pub fn direction(&self, forward: i8, right: i8) -> LocalVelocity {
        let axis = DVec3::new(right.signum() as f64, 0., -(forward.signum() as f64));
        LocalVelocity(self.facing().quaternion() * axis.normalize_or_zero() * WALK)
    }
}
