//! Starting positions and world boundaries. No formation logic runs during flight.
use space_core::coordinates::WorldPosition;

#[derive(Default)]
pub(super) enum Route {
    #[default]
    Cube,
    Wings {
        repeat: bool,
    },
    Groups {
        repeat: bool,
    },
}

const SIDE: f64 = 30_000.;
const SPACING: f64 = 150.;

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

pub(super) enum Layout {
    Groups(bool),
    Cube(i32, i32, i32),
    Wings {
        lanes: i32,
        ranks: i32,
        layers: i32,
        repeat: bool,
    },
}

impl Layout {
    pub(super) fn new(count: usize, route: Route) -> Result<Self, String> {
        let (w, h, d) = dimensions(count)?;
        let repeat = match route {
            Route::Cube => return Ok(Self::Cube(w, h, d)),
            Route::Groups { repeat } if count == 4096 => return Ok(Self::Groups(repeat)),
            Route::Groups { .. } => return Err("Battle groups require 4096 ships".into()),
            Route::Wings { .. } if count == 1 => {
                return Err("Two fleets require multiple ships".into())
            }
            Route::Wings { repeat } => repeat,
        };
        let layers = if count == 4096 { 4 } else { 2 };
        let lanes = (w * 2).min(32);
        let ranks = count as i32 / (2 * lanes * layers);
        Ok(Self::Wings {
            lanes,
            ranks,
            layers,
            repeat,
        })
    }

    pub(super) fn period(&self) -> Option<f64> {
        match self {
            Self::Cube(1, 1, 1) | Self::Groups(false) | Self::Wings { repeat: false, .. } => None,
            Self::Cube(..) => Some(SIDE),
            Self::Groups(true) | Self::Wings { repeat: true, .. } => Some(6000.),
        }
    }

    pub(super) fn populate(
        &self,
        mut spawn: impl FnMut(WorldPosition, bool, bool) -> Result<(), String>,
    ) -> Result<(), String> {
        match *self {
            Self::Groups(_) => battle_groups(spawn)?,
            Self::Cube(width, height, depth) => {
                for z in 0..depth {
                    for y in 0..height {
                        for x in 0..width {
                            let offset = [x - width / 2, y - height / 2, depth / 4 - z];
                            if offset != [0; 3] {
                                spawn(
                                    WorldPosition(offset.map(|n| f64::from(n) * SPACING).into()),
                                    false,
                                    false,
                                )?;
                            }
                        }
                    }
                }
            }
            Self::Wings {
                lanes,
                ranks,
                layers,
                ..
            } => {
                for rank in 0..ranks {
                    for lane in 0..lanes {
                        for layer in 0..layers {
                            let x = lane - lanes / 2;
                            let y = layer - layers / 2;
                            for reverse in [false, true] {
                                if !reverse && x == 0 && y == 0 && rank == ranks / 4 {
                                    continue;
                                }
                                spawn(wing_position(x, y, rank, ranks, reverse), reverse, false)?;
                            }
                        }
                    }
                }
            }
        }
        Ok(())
    }
}

// Broad wedges of eight lanes. Paired ranks share X/Z across decks.
// Opposing traffic passes halfway between adjacent lanes, including at the helm.
fn wing_position(lane: i32, layer: i32, rank: i32, ranks: i32, reverse: bool) -> WorldPosition {
    let wing = (lane + 4).div_euclid(8);
    let wedge = ((lane + 4).rem_euclid(8) - 4).abs();
    let x =
        f64::from(lane) * SPACING + f64::from(wing) * 60. - if reverse { SPACING / 2. } else { 0. };
    let y = f64::from(layer * 90 + wing * 24) + if reverse { 45. } else { 0. };
    let offset = rank * 105 + wedge * 38 + wing.abs() * 60;
    let z = if reverse {
        -1000 - offset
    } else {
        offset - ranks / 4 * 105
    };
    WorldPosition([x, y, f64::from(z)].into())
}

// Each wave has eight groups of 4 × 4 × 4 ships.

// Cross-section in lane units, followed by the group's arrival delay in metres.
const GROUPS: [(i32, i32, i32); 8] = [
    (0, 0, 0),
    (-6, 2, 85),
    (6, -2, 45),
    (2, 6, 105),
    (-2, -6, 65),
    (-11, -3, 20),
    (11, 3, 95),
    (8, -8, 10),
];

fn battle_groups(
    mut spawn: impl FnMut(WorldPosition, bool, bool) -> Result<(), String>,
) -> Result<(), String> {
    for inbound in [false, true] {
        for (wave, (dx, dy)) in [(0, 0), (-1, 1), (1, 0), (0, -1)].into_iter().enumerate() {
            for (group, &(gx, gy, delay)) in GROUPS.iter().enumerate() {
                for rank in 0..4 {
                    for col in -1i32..=2 {
                        for deck in -1i32..=2 {
                            let centre = col == 0 && deck == 0;
                            if !inbound && wave == 0 && group == 0 && rank == 0 && centre {
                                continue; // Player already occupies the origin.
                            }
                            // Half a lane on both axes keeps oncoming ships clear even at equal Z.
                            let x = (gx + dx + col) * 80 - if inbound { 40 } else { 0 };
                            let y = (gy + dy + deck) * 80 + if inbound { 40 } else { 0 };
                            let depth = wave as i32 * 500
                                + rank * 100
                                + delay
                                + col.abs() * 22
                                + deck.abs() * 12;
                            let z = if inbound {
                                -1000 - depth
                            } else if group == 0 {
                                depth
                            } else {
                                depth - 320
                            };
                            let position = WorldPosition([x, y, z].map(f64::from).into());
                            spawn(position, inbound, centre && rank == 1)?;
                        }
                    }
                }
            }
        }
    }
    Ok(())
}
