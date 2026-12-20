//! World-local player identities and their current characters.
use super::World3d;
use crate::{
    deck::Gaze,
    interior::{CharacterId, ControlMode, SeatId, ShipId},
};
use space_core::{coordinates::LocalVelocity, entity::Id};
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Player {}
pub type PlayerId = Id<Player>;

#[derive(Clone, Copy, Debug)]
pub struct Participant {
    pub ship: ShipId,
    pub character: CharacterId,
    pub gaze: Gaze,
    walk: LocalVelocity,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Controller {
    Player(PlayerId),
    Coasting,
    Ai,
}

impl World3d {
    pub fn add_player(&mut self) -> PlayerId {
        let id = PlayerId::new(self.players.len());
        self.players.push(None);
        id
    }

    pub fn participant(&self, id: PlayerId) -> Option<&Participant> {
        self.players.get(id.index())?.as_ref()
    }

    /// A seat, or a standing position at the helm for single-seat designs.
    pub fn board(
        &mut self,
        id: PlayerId,
        ship: ShipId,
        seat: Option<SeatId>,
    ) -> Option<CharacterId> {
        if self.players.get(id.index())?.is_some() {
            return None;
        }
        let room = self.interior_mut(ship)?;
        let character = match seat {
            Some(s) => room.board_seat(s)?,
            None => room.board(room.helm_anchor())?,
        };
        if room.mode(character) == Some(ControlMode::Helm) {
            self.transfer(ship, Controller::Player(id));
        }
        self.players[id.index()] = Some(Participant {
            ship,
            character,
            gaze: Gaze::default(),
            walk: LocalVelocity::default(),
        });
        Some(character)
    }

    pub fn leave(&mut self, id: PlayerId) -> bool {
        let Some(p) = self.players.get_mut(id.index()).and_then(Option::take) else {
            return false;
        };
        self.interior_mut(p.ship).unwrap().remove(p.character);
        if self.ship(p.ship).unwrap().controller == Controller::Player(id) {
            self.transfer(p.ship, Controller::Ai);
        }
        true
    }

    pub fn stand(&mut self, id: PlayerId) -> bool {
        let Some(&p) = self.participant(id) else {
            return false;
        };
        if !self.interior_mut(p.ship).unwrap().stand(p.character) {
            return false;
        }
        if self.ship(p.ship).unwrap().controller == Controller::Player(id) {
            self.transfer(p.ship, Controller::Coasting);
        }
        true
    }

    pub fn sit(&mut self, id: PlayerId, seat: SeatId) -> bool {
        let Some(&p) = self.participant(id) else {
            return false;
        };
        let room = self.interior_mut(p.ship).unwrap();
        if !room.sit(p.character, seat) {
            return false;
        }
        if seat == room.helm() {
            self.transfer(p.ship, Controller::Player(id));
        }
        self.players[id.index()] = Some(Participant {
            gaze: Gaze::default(),
            walk: LocalVelocity::default(),
            ..p
        });
        true
    }

    pub fn look(&mut self, id: PlayerId, right: f64, up: f64) {
        if let Some(Some(p)) = self.players.get_mut(id.index()) {
            p.gaze.look(right, up);
        }
    }

    /// One local walking intent per participant, consumed on a successful tick.
    pub fn walk(&mut self, id: PlayerId, forward: i8, side: i8) -> bool {
        let Some(p) = self.participant(id) else {
            return false;
        };
        let velocity = p.gaze.direction(forward, side);
        self.queue_walk(id, velocity)
    }

    pub(crate) fn queue_walk(&mut self, id: PlayerId, velocity: LocalVelocity) -> bool {
        let Some(p) = self.participant(id) else {
            return false;
        };
        if self.interior(p.ship).unwrap().mode(p.character) != Some(ControlMode::OnFoot) {
            return false;
        }
        self.players[id.index()].as_mut().unwrap().walk = velocity;
        true
    }

    pub(super) fn advance_crew(&mut self) {
        let rate = self.clock.rate();
        for p in self.players.iter_mut().flatten() {
            let v = std::mem::take(&mut p.walk);
            if v == LocalVelocity::default() {
                continue;
            }
            let room = &mut self.interiors[self.slots[p.ship.index()].unwrap()];
            let at = room.anchor(p.character).unwrap();
            let step = room.deck().map_or(v, |d| d.resolve(at, v, rate));
            room.step(p.character, step, rate);
        }
    }
}
