use crate::{
    deck::Deck,
    interior::{Interior, SeatId, SeatPlan, ShipId},
};
use space_core::hull::Hull;
use space_core::{coordinates::LocalOffset, entity::Id, movement::Body};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Design {}
pub type BlueprintId = Id<Design>;

/// Immutable flight and seating data. Hull graphics stay in the asset catalogue.
pub struct Blueprint {
    mass: f64,
    thrust: f64,
    seats: SeatPlan,
    deck: Option<Deck>,
    hull: Option<Box<Hull>>,
}

impl Blueprint {
    pub fn new(mass: f64, thrust: f64, seats: &[[f64; 3]], helm: usize) -> Result<Self, String> {
        Body::new(Default::default(), mass, thrust)?;
        let anchors = seats.iter().map(|p| LocalOffset((*p).into())).collect();
        let seats = SeatPlan::new(anchors, SeatId::new(helm))?;
        Ok(Self {
            mass,
            thrust,
            seats,
            deck: None,
            hull: None,
        })
    }
    pub fn hull(&self) -> Option<&Hull> {
        self.hull.as_deref()
    }

    /// Records contain grid XYZ, material and module ID. Use the mass pivot of the
    /// visible hull and exclude the deck's virtual lift floors.
    pub fn load_hull(&mut self, parts: &[f64], pivot: &[f64]) -> Result<usize, String> {
        if self.hull.is_some() {
            return Err("Hull already loaded".into());
        }
        let pivot: [f64; 3] = pivot
            .try_into()
            .map_err(|_| "Expected mass centre triple")?;
        let (records, extra) = parts.as_chunks::<5>();
        if !extra.is_empty()
            || records
                .iter()
                .any(|r| r[..3].iter().any(|&v| f64::from(v as i32) != v))
        {
            return Err("Invalid hull voxel coordinates or record length".into());
        }
        let cells = records
            .iter()
            .map(|r| [r[0] as i32, r[1] as i32, r[2] as i32]);
        let hull = Hull::build(cells, pivot.into())?;
        let count = hull.cells();
        self.hull = Some(Box::new(hull));
        Ok(count)
    }

    pub fn mass(&self) -> f64 {
        self.mass
    }
    pub fn thrust(&self) -> f64 {
        self.thrust
    }

    pub(crate) fn interior(&self, id: ShipId) -> Interior {
        let mut room = Interior::from_plan(id, self.seats.clone());
        self.attach(&mut room);
        room
    }

    pub(crate) fn attach(&self, room: &mut Interior) {
        if let Some(deck) = &self.deck {
            room.attach(deck.clone());
        }
    }

    /// One-time asset binding after browser seat validation.
    pub(crate) fn load_deck(&mut self, cells: &[f64]) -> Result<(), String> {
        if self.deck.is_some() {
            return Err("Deck already loaded".into());
        }
        self.deck = Some(Deck::build(cells, self.seats.helm_anchor())?);
        Ok(())
    }

    pub(crate) fn storage_bytes(&self) -> usize {
        self.hull()
            .map_or(0, |h| std::mem::size_of_val(h) + h.storage_bytes())
            + self.seats.storage_bytes()
            + self.deck.as_ref().map_or(0, Deck::storage_bytes)
    }
}
