//! Immutable, intact voxel geometry. Coordinates use the original blueprint grid.
//! Each occupied 8³ block stores eight 64-bit XY planes, ordered by Z.
use crate::coordinates::{LocalOffset, Orientation, WorldPosition};
use glam::{DMat3, DVec3};
use std::collections::BTreeMap;

pub const CELL_METRES: f64 = 0.5;
const SIDE: i32 = 8;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub min: DVec3,
    pub max: DVec3,
}

impl Bounds {
    pub fn overlaps(self, other: Self) -> bool {
        self.min.cmple(other.max).all() && other.min.cmple(self.max).all()
    }
}

type Grid = [i32; 3];
type Block = (Grid, [u64; 8]);

fn address(cell: Grid) -> (Grid, usize, u64) {
    let [x, y, z] = cell.map(|v| v.rem_euclid(SIDE));
    (
        cell.map(|v| v.div_euclid(SIDE)),
        z as usize,
        1 << (x + SIDE * y),
    )
}

pub struct Hull {
    blocks: Box<[Block]>,
    cells: usize,
    pivot: DVec3,
    local: Bounds,
    radius: f64,
}

impl Hull {
    /// Pivot in metres in the blueprint frame. Cells identify lower corners.
    pub fn build(cells: impl IntoIterator<Item = Grid>, pivot: DVec3) -> Result<Self, String> {
        if !pivot.is_finite() {
            return Err("Non-finite hull pivot".into());
        }
        let mut blocks = BTreeMap::new();
        let mut min = DVec3::splat(f64::INFINITY);
        let mut max = DVec3::splat(f64::NEG_INFINITY);
        let mut count = 0;
        let mut radius2 = 0_f64;
        for cell in cells {
            let (key, layer, mask) = address(cell);
            let row = &mut blocks.entry(key).or_insert([0u64; 8])[layer];
            if *row & mask != 0 {
                return Err("Duplicate hull voxel".into());
            }
            *row |= mask;
            let lo = DVec3::from_array(cell.map(f64::from)) * CELL_METRES;
            let hi = lo + CELL_METRES;
            min = min.min(lo);
            max = max.max(hi);
            radius2 = radius2.max((lo - pivot).abs().max((hi - pivot).abs()).length_squared());
            count += 1;
        }
        if count == 0 || !pivot.cmpge(min).all() || !pivot.cmple(max).all() {
            return Err("Empty hull or pivot outside hull bounds".into());
        }
        Ok(Self {
            blocks: blocks.into_iter().collect(),
            cells: count,
            pivot,
            local: Bounds {
                min: min - pivot,
                max: max - pivot,
            },
            radius: radius2.sqrt(),
        })
    }

    pub fn cells(&self) -> usize {
        self.cells
    }
    pub fn storage_bytes(&self) -> usize {
        std::mem::size_of_val(&*self.blocks)
    }
    pub fn local_bounds(&self) -> Bounds {
        self.local
    }

    /// Stream set bits for geometry adapters without allocating an expanded grid.
    pub fn occupied_cells(&self) -> impl Iterator<Item = Grid> + '_ {
        self.blocks.iter().flat_map(|&([bx, by, bz], layers)| {
            layers
                .into_iter()
                .enumerate()
                .flat_map(move |(z, mut mask)| {
                    std::iter::from_fn(move || {
                        if mask == 0 {
                            return None;
                        }
                        let bit = mask.trailing_zeros() as i32;
                        mask &= mask - 1;
                        Some([
                            bx * SIDE + bit % SIDE,
                            by * SIDE + bit / SIDE,
                            bz * SIDE + z as i32,
                        ])
                    })
                })
        })
    }

    pub fn occupied(&self, cell: Grid) -> bool {
        let (key, layer, mask) = address(cell);
        self.blocks
            .binary_search_by_key(&key, |b| b.0)
            .is_ok_and(|i| self.blocks[i].1[layer] & mask != 0)
    }

    /// Half-open voxel intervals. Empty space inside the outer bounds stays empty.
    pub fn contains(&self, point: LocalOffset) -> bool {
        let p = point.0;
        if !p.cmpge(self.local.min).all() || !p.cmplt(self.local.max).all() {
            return false;
        }
        self.occupied(
            ((p + self.pivot) / CELL_METRES)
                .floor()
                .as_ivec3()
                .to_array(),
        )
    }

    /// Axis-aligned enclosure of the rotated local box, including an off-centre pivot.
    pub fn world_bounds(&self, centre: WorldPosition, attitude: Orientation) -> Bounds {
        let half = (self.local.max - self.local.min) * 0.5;
        let mid = attitude.point(centre, LocalOffset(self.local.min + half)).0;
        let extent = DMat3::from_quat(attitude.quaternion()).abs() * half;
        Bounds {
            min: mid - extent,
            max: mid + extent,
        }
    }

    /// Conservative for any rotation along a linear centre path. Supply unwrapped
    /// endpoints before applying the world's periodic boundary.
    pub fn swept_bounds(&self, start: WorldPosition, end: WorldPosition) -> Bounds {
        Bounds {
            min: start.0.min(end.0) - self.radius,
            max: start.0.max(end.0) + self.radius,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sparse_blocks_preserve_holes_signs_and_bit_63() {
        let cells = [[-9, -1, -1], [-8, 0, 0], [7, 7, 7], [8, 7, 7]];
        let h = Hull::build(cells, DVec3::ZERO).unwrap();
        let mut recovered: Vec<_> = h.occupied_cells().collect();
        recovered.sort_unstable();
        assert_eq!(recovered, cells);
        for c in cells {
            assert!(h.occupied(c));
        }
        assert!(!h.occupied([-1, -1, -1]));
        assert!(!h.contains(LocalOffset(DVec3::ZERO)));
        assert!(h.contains(LocalOffset(DVec3::new(-4.5, -0.5, -0.5))));
        assert!(!h.contains(LocalOffset(DVec3::new(4.5, 3.5, 3.5))));
        assert!(Hull::build([[0; 3]; 2], DVec3::ZERO).is_err());
        assert!(Hull::build([], DVec3::ZERO).is_err());
        assert!(Hull::build([[0; 3]], DVec3::NAN).is_err());
    }

    #[test]
    fn moving_asymmetric_hull_encloses_every_rotated_corner() {
        let pivot = DVec3::new(0.25, 0.1, 0.3);
        let h = Hull::build([[0; 3], [4, 0, 0]], pivot).unwrap();
        let start = WorldPosition(DVec3::new(10., 20., 30.));
        let end = WorldPosition(start.0 + DVec3::new(3., -2., -6.));
        let swept = h.swept_bounds(start, end);
        for n in 0..=20 {
            let t = n as f64 / 20.;
            let pos = WorldPosition(start.0.lerp(end.0, t));
            let mut rot = Orientation::default();
            rot.turn(t * 3., t * 1.3);
            let world = h.world_bounds(pos, rot);
            for x in [0., 2.5] {
                for y in [0., 0.5] {
                    for z in [0., 0.5] {
                        let p = rot.point(pos, LocalOffset(DVec3::new(x, y, z) - pivot)).0;
                        for b in [world, swept] {
                            assert!(p.cmpge(b.min - 1e-10).all() && p.cmple(b.max + 1e-10).all());
                        }
                    }
                }
            }
        }
    }
}
