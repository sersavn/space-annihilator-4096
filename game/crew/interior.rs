//! One ship's local roster. Seat occupancy and helm authority derive from place.
use crate::deck::Deck;
use glam::DVec3;
use space_core::{
    coordinates::{LocalOffset, LocalVelocity, Orientation, Ship, Transform, World},
    entity::Id,
    movement::Pose,
    timing::TickRate,
};
use std::sync::Arc;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Hull {}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Character {}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Seat {}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Module {}
#[derive(Clone, Copy, Debug)]
pub enum Head {}
#[derive(Clone, Copy, Debug)]
pub enum Camera {}

pub type ShipId = Id<Hull>;
pub type CharacterId = Id<Character>;
pub type SeatId = Id<Seat>;
pub type ModuleId = Id<Module>;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Place {
    Seated(SeatId),
    OnDeck(LocalOffset),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlMode {
    Helm,
    Passenger,
    OnFoot,
}

#[derive(Clone)]
pub(crate) struct SeatPlan {
    seats: Arc<[LocalOffset]>,
    helm: SeatId,
}

impl SeatPlan {
    pub(crate) fn new(seats: Vec<LocalOffset>, helm: SeatId) -> Result<Self, String> {
        if helm.index() >= seats.len()
            || seats
                .iter()
                .enumerate()
                .any(|(i, p)| !p.0.is_finite() || seats[..i].contains(p))
        {
            return Err("Invalid helm or seat geometry".into());
        }
        Ok(Self {
            seats: seats.into(),
            helm,
        })
    }
    pub(crate) fn helm_anchor(&self) -> LocalOffset {
        self.seats[self.helm.index()]
    }
    pub(crate) fn storage_bytes(&self) -> usize {
        std::mem::size_of_val(&*self.seats)
    }
}

pub struct Interior {
    ship: ShipId,
    plan: SeatPlan,
    places: Vec<Option<Place>>,
    deck: Option<Deck>,
}

impl Interior {
    pub fn new(ship: ShipId, seats: Vec<LocalOffset>, helm: SeatId) -> Result<Self, String> {
        Ok(Self::from_plan(ship, SeatPlan::new(seats, helm)?))
    }
    pub(crate) fn from_plan(ship: ShipId, plan: SeatPlan) -> Self {
        Self {
            ship,
            plan,
            places: vec![],
            deck: None,
        }
    }
    pub(crate) fn board_seat(&mut self, id: SeatId) -> Option<CharacterId> {
        self.plan.seats.get(id.index())?;
        let seat = Some(Place::Seated(id));
        if self.places.contains(&seat) {
            return None;
        }
        let id = CharacterId::new(self.places.len());
        self.places.push(seat);
        Some(id)
    }

    pub(crate) fn attach(&mut self, deck: Deck) {
        debug_assert!(self.deck.is_none());
        self.deck = Some(deck);
    }

    pub(crate) fn deck(&self) -> Option<&Deck> {
        self.deck.as_ref()
    }
    pub(crate) fn deck_mut(&mut self) -> Option<&mut Deck> {
        self.deck.as_mut()
    }
    pub(crate) fn roster_bytes(&self) -> usize {
        self.places.capacity() * size_of::<Option<Place>>()
    }

    pub fn ship(&self) -> ShipId {
        self.ship
    }

    pub fn board(&mut self, at: LocalOffset) -> Option<CharacterId> {
        if !at.0.is_finite() {
            return None;
        }
        let id = CharacterId::new(self.places.len());
        self.places.push(Some(Place::OnDeck(at)));
        Some(id)
    }

    pub(crate) fn remove(&mut self, id: CharacterId) {
        self.places[id.index()] = None;
    }

    pub fn place(&self, id: CharacterId) -> Option<Place> {
        self.places.get(id.index()).copied().flatten()
    }

    pub fn mode(&self, id: CharacterId) -> Option<ControlMode> {
        Some(match self.place(id)? {
            Place::Seated(s) if s == self.plan.helm => ControlMode::Helm,
            Place::Seated(_) => ControlMode::Passenger,
            Place::OnDeck(_) => ControlMode::OnFoot,
        })
    }

    pub(crate) fn helm_anchor(&self) -> LocalOffset {
        self.plan.helm_anchor()
    }
    pub fn helm(&self) -> SeatId {
        self.plan.helm
    }

    pub fn can_sit(&self, id: CharacterId, seat: SeatId) -> bool {
        let Some(Place::OnDeck(at)) = self.place(id) else {
            return false;
        };
        let Some(anchor) = self.plan.seats.get(seat.index()) else {
            return false;
        };
        // Original nearbySeat thresholds in half-metre cells.
        let delta = at.0 - anchor.0;
        delta.length() < 0.8
            && delta.y.abs() <= 0.5
            && !self.places.contains(&Some(Place::Seated(seat)))
    }

    pub fn sit(&mut self, id: CharacterId, seat: SeatId) -> bool {
        if !self.can_sit(id, seat) {
            return false;
        }
        self.places[id.index()] = Some(Place::Seated(seat));
        true
    }

    pub fn stand(&mut self, id: CharacterId) -> bool {
        let Some(Place::Seated(seat)) = self.place(id) else {
            return false;
        };
        self.places[id.index()] = Some(Place::OnDeck(self.plan.seats[seat.index()]));
        true
    }

    pub fn anchor(&self, id: CharacterId) -> Option<LocalOffset> {
        Some(match self.place(id)? {
            Place::Seated(seat) => self.plan.seats[seat.index()],
            Place::OnDeck(at) => at,
        })
    }

    pub(crate) fn land(&mut self, id: CharacterId, dest: LocalOffset) {
        if let Some(Some(Place::OnDeck(at))) = self.places.get_mut(id.index()) {
            *at = dest;
        }
    }

    /// One fixed step of deck-relative motion. Caller supplies resolved velocity.
    pub(crate) fn step(&mut self, id: CharacterId, velocity: LocalVelocity, rate: TickRate) {
        if let Some(Some(Place::OnDeck(at))) = self.places.get_mut(id.index()) {
            let next = at.0 + velocity.0 / rate.hz() as f64;
            if next.is_finite() {
                at.0 = next;
            }
        }
    }
}

/// Read-only view built entirely from copies. Offsets are in metres.
pub fn camera_pose(
    pose: Pose,
    feet: LocalOffset,
    facing: Orientation,
    eye: DVec3,
    look: Orientation,
    lens: DVec3,
) -> Transform<Camera, World> {
    let body = Transform::<Character, Ship>::aboard(feet, facing);
    let head = body.child::<Head>(eye, look);
    let camera = head.child::<Camera>(lens, Orientation::default());
    camera
        .then(head)
        .then(body)
        .then(Transform::ship(pose.centre, pose.attitude))
}

#[test]
fn exclusive_seats_and_helm() {
    let a = SeatId::new(0);
    let b = SeatId::new(1);
    let start = LocalOffset(DVec3::ZERO);
    let near = LocalOffset(DVec3::X * 0.5);
    let mut room = Interior::new(ShipId::new(0), vec![start, near], b).unwrap();
    let one = room.board(start).unwrap();
    let two = room.board(near).unwrap();
    assert!(room.sit(one, b));
    assert!(!room.sit(one, a));
    assert!(!room.sit(two, b));
    assert!(!room.sit(two, SeatId::new(2)));
    assert!(!room.sit(CharacterId::new(5), a));
    assert_eq!(room.mode(one), Some(ControlMode::Helm));
    assert!(room.sit(two, a));
    assert_eq!(room.mode(two), Some(ControlMode::Passenger));
    assert!(room.stand(one));
    assert_eq!(room.anchor(one), Some(near));
    assert!(room.stand(two));
    assert!(room.sit(two, b));
    assert_eq!(room.mode(one), Some(ControlMode::OnFoot));
}

#[test]
fn reject_invalid_cabin_and_distant_seats() {
    let ship = ShipId::new(0);
    let seat = SeatId::new(0);
    let at = LocalOffset(DVec3::ZERO);
    assert!(Interior::new(ship, vec![], seat).is_err());
    assert!(Interior::new(ship, vec![at, at], seat).is_err());
    assert!(Interior::new(ship, vec![LocalOffset(DVec3::NAN)], seat).is_err());
    let mut room = Interior::new(ship, vec![at], seat).unwrap();
    for point in [DVec3::Y * 0.51, DVec3::X * 0.8] {
        let id = room.board(LocalOffset(point)).unwrap();
        assert!(!room.sit(id, seat));
        assert_eq!(room.anchor(id), Some(LocalOffset(point)));
    }
}
