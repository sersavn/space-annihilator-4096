use crate::{
    flight::{Contact, Flight},
    simulation::World,
};
pub enum Scene {
    Movement(World),
    Manual(Flight),
}

impl Scene {
    pub fn movement() -> Result<Self, String> {
        World::movement().map(Self::Movement)
    }
    pub fn finch() -> Result<Self, String> {
        Flight::finch().map(Self::Manual)
    }

    pub fn tick(&self) -> u64 {
        match self {
            Self::Movement(world) => world.tick(),
            Self::Manual(ship) => ship.snapshot().tick,
        }
    }

    pub fn step(&mut self) {
        match self {
            Self::Movement(world) => world.step(),
            Self::Manual(ship) => ship.step(Contact::beacon()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        crew::Authority,
        flight::{Command, Controls, Snapshot},
    };
    use space_core::timing::Clock;
    use std::time::Duration;

    #[test]
    fn handover_preserves_motion_and_drops_stale_input() {
        let mut ship = Flight::finch().unwrap();
        let thrust = Command::Stick(Controls {
            thrust: true,
            ..Default::default()
        });
        ship.command(thrust);
        ship.step(Contact::beacon());
        let before = ship.snapshot();
        ship.command(Command::Delegate(true));
        ship.command(Command::ToggleSeat);
        ship.command(thrust);
        let away = ship.snapshot();
        assert_eq!(away.authority, Authority::Pilot);
        assert!(!away.seated);
        assert_eq!(away.controls, Controls::default());
        assert_eq!(before.position, away.position);
        assert_eq!(before.velocity, away.velocity);
        ship.step(Contact::beacon());
        let piloted = ship.snapshot();
        assert!(piloted.velocity.x < 0.);
        ship.command(Command::Pilot(None));
        ship.command(thrust);
        ship.step(Contact::beacon());
        assert_eq!(ship.snapshot().authority, Authority::Unattended);
        assert_eq!(ship.snapshot().velocity, piloted.velocity);
        ship.command(Command::ToggleSeat);
        ship.command(Command::Delegate(true));
        assert_eq!(ship.snapshot().authority, Authority::Captain);
        assert_eq!(ship.snapshot().controls, Controls::default());
    }

    fn run(fps: u64) -> Snapshot {
        let mut clock = Clock::default();
        let mut ship = Flight::finch().unwrap();
        let mut previous = Duration::ZERO;
        for frame in 1..=fps * 4 {
            let now = Duration::from_secs_f64(frame as f64 / fps as f64);
            for _ in 0..clock.advance(now - previous) {
                match ship.snapshot().tick {
                    0 => ship.command(Command::Stick(Controls {
                        thrust: true,
                        ..Default::default()
                    })),
                    42 => ship.command(Command::Stick(Controls {
                        brake: true,
                        ..Default::default()
                    })),
                    90 => ship.command(Command::Delegate(true)),
                    91 => ship.command(Command::ToggleSeat),
                    _ => {}
                }
                ship.step(Contact::beacon());
            }
            previous = now;
        }
        ship.snapshot()
    }

    #[test]
    fn identical_commands_at_different_render_rates() {
        let expected = run(60);
        assert_eq!(expected.tick, 240);
        for fps in [15, 30, 144] {
            assert_eq!(run(fps), expected);
        }
    }
}
