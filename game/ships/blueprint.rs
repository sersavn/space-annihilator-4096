use crate::{
    deck::Deck,
    interior::{Interior, SeatId, SeatPlan, ShipId},
};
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
        })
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
        self.seats.storage_bytes() + self.deck.as_ref().map_or(0, Deck::storage_bytes)
    }
}
