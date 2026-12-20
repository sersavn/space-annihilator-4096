//! Planar flight in metres. X is starboard and -Z is forward at zero yaw.
use crate::{
    crew::{Authority, Crew, Pilot},
    timing::HZ,
};
use glam::DVec2;
use serde::Deserialize;

const DT: f64 = 1.0 / HZ as f64;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Profile {
    mass_kg: f64,
    thrust_n: f64,
    width_m: f64,
    length_m: f64,
    pilot_ready: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Controls {
    pub thrust: bool,
    pub brake: bool,
    pub left: bool,
    pub right: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Command {
    Stick(Controls),
    ToggleSeat,
    Delegate(bool),
    Pilot(Option<Pilot>),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Snapshot {
    pub tick: u64,
    pub position: DVec2,
    pub velocity: DVec2,
    pub yaw: f64,
    pub controls: Controls,
    pub authority: Authority,
    pub seated: bool,
}

// One target sample for an orbit step. The reference replay supplies Wren.
#[derive(Clone, Copy)]
pub struct Contact {
    pub start: DVec2,
    pub end: DVec2,
    pub closing_speed: f64,
    pub center_offset: f64,
}

impl Contact {
    pub fn beacon() -> Self {
        let point = DVec2::new(0., -71.75);
        Self {
            start: point,
            end: point,
            closing_speed: 0.,
            center_offset: 6.75,
        }
    }
}

pub struct Flight {
    crew: Crew,
    controls: Controls,
    position: DVec2,
    velocity: DVec2,
    yaw: f64,
    tick: u64,
    power: f64,
    yaw_rate: f64,
}

impl Flight {
    pub fn finch() -> Result<Self, String> {
        Self::load(include_str!("../config/finch.toml"))
    }

    fn load(text: &str) -> Result<Self, String> {
        let p: Profile = toml::from_str(text).map_err(|e| e.to_string())?;
        Self::from_profile(p)
    }

    pub fn catalog(
        mass_kg: f64,
        thrust_n: f64,
        width_m: f64,
        length_m: f64,
    ) -> Result<Self, String> {
        Self::from_profile(Profile {
            mass_kg,
            thrust_n,
            width_m,
            length_m,
            pilot_ready: false,
        })
    }

    fn from_profile(p: Profile) -> Result<Self, String> {
        let power = p.thrust_n / p.mass_kg / 6.;
        if ![p.mass_kg, p.thrust_n, p.width_m, p.length_m, power]
            .iter()
            .all(|x| x.is_finite() && *x > 0.)
        {
            return Err("Invalid ship drive or dimensions".into());
        }
        let yaw_factor = (100. / (p.width_m.powi(2) + p.length_m.powi(2))).min(1.);
        Ok(Self {
            crew: Crew::new(p.pilot_ready),
            controls: Controls::default(),
            position: DVec2::ZERO,
            velocity: DVec2::ZERO,
            yaw: 0.,
            tick: 0,
            power,
            yaw_rate: 1.2 * power * yaw_factor,
        })
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            tick: self.tick,
            position: self.position,
            velocity: self.velocity,
            yaw: self.yaw,
            controls: self.controls,
            authority: self.crew.authority(),
            seated: self.crew.seated(),
        }
    }

    // Apply inputs at the boundary preceding the next physics tick.
    pub fn command(&mut self, command: Command) {
        let previous = self.crew.authority();
        match command {
            Command::Stick(input) if previous == Authority::Captain => self.controls = input,
            Command::Stick(_) => {}
            Command::Delegate(enabled) => self.crew.delegate(enabled),
            Command::ToggleSeat => self.crew.toggle_seat(),
            Command::Pilot(pilot) => self.crew.update_pilot(pilot),
        }
        if self.crew.authority() != previous {
            self.controls = Controls::default();
        }
    }

    pub fn step(&mut self, contact: Contact) {
        match self.crew.authority() {
            Authority::Captain => self.manual(),
            Authority::Pilot => self.orbit(contact),
            Authority::Unattended => self.position += self.velocity * DT,
        }
        self.tick += 1;
    }

    fn manual(&mut self) {
        let input = self.controls;
        let turn = i32::from(input.right) - i32::from(input.left);
        self.yaw += turn as f64 * self.yaw_rate * DT;
        let previous = self.velocity;
        if input.brake {
            let speed = previous.length();
            let loss = 8. * self.power * DT;
            self.velocity = if speed <= loss {
                DVec2::ZERO
            } else {
                previous * (1. - loss / speed)
            };
        } else if input.thrust {
            let (sin, cos) = self.yaw.sin_cos();
            self.velocity += DVec2::new(sin, -cos) * (6. * self.power * DT);
        }
        self.position += (previous + self.velocity) * (DT / 2.);
    }

    // Same radial and lateral budgets as stepMotion in the original helm.
    fn orbit(&mut self, target: Contact) {
        let factor = self.crew.pilot_factor();
        let power = self.power * factor;
        let offset = target.start - self.position;
        let radius = offset.length();
        let forward = offset.try_normalize().unwrap_or(DVec2::NEG_Y);
        let right = forward.perp();
        let gap = (radius - target.center_offset).max(0.) - 32.;
        let safe = (1.75 * 8. * power * gap.abs()).sqrt().min(9.);
        let desired = ((gap * 0.85).clamp(-safe, safe) - target.closing_speed).clamp(-6., 6.);
        let radial = self.velocity.dot(forward);
        let tangent = self.velocity.dot(right);
        let change = 8. * power * DT;
        let next = radial + (desired - radial).clamp(-change, change);
        let sign = if (self.tick / (7 * HZ)).is_multiple_of(2) {
            -1.
        } else {
            1.
        };
        let goal = sign * (4. * power * radius.max(1.)).sqrt().min(8.);
        let side = 5. * power * DT;
        let orbit = tangent + (goal - tangent).clamp(-side, side);
        let orbit = if orbit.abs() < 0.001 { 0. } else { orbit };
        self.velocity = forward * next + right * orbit;
        self.position += (forward * ((radial + next) * 0.5) + right * orbit) * DT;
        let bearing = target.end - self.position;
        let error = bearing.x.atan2(-bearing.y) - self.yaw;
        let limit = self.yaw_rate * factor * DT;
        self.yaw += error.sin().atan2(error.cos()).clamp(-limit, limit);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_drive_is_rejected() {
        for key in ["mass_kg", "thrust_n", "width_m", "length_m"] {
            let text = include_str!("../config/finch.toml")
                .lines()
                .map(|line| {
                    if line.starts_with(key) {
                        format!("{key} = 0.0")
                    } else {
                        line.to_string()
                    }
                })
                .collect::<Vec<_>>()
                .join("\n");
            assert!(Flight::load(&text).is_err());
        }
    }

    fn fly(ship: &mut Flight, ticks: u64) {
        for _ in 0..ticks {
            ship.step(Contact::beacon());
        }
    }

    #[test]
    fn finch_matches_manual_reference_at_60_hz() {
        // reference/helm.json, fixedSteps. Allow 1 nm and 1 nm/s for decimal rounding.
        let mut ship = Flight::finch().unwrap();
        ship.command(Command::Stick(Controls {
            thrust: true,
            ..Default::default()
        }));
        fly(&mut ship, 42);
        assert!((-ship.velocity.y - 4.431743240273).abs() < 1e-9);
        assert!((-ship.position.y - 1.551110134095).abs() < 1e-9);
        ship.command(Command::Stick(Controls {
            brake: true,
            ..Default::default()
        }));
        fly(&mut ship, 48);
        assert_eq!(ship.velocity, glam::DVec2::ZERO);
        assert!((-ship.position.y - 2.714735839379).abs() < 1e-9);
        assert_eq!(ship.tick, 90);
    }

    #[test]
    fn turning_preserves_momentum_and_brakes_stop_both_axes() {
        let mut ship = Flight::finch().unwrap();
        ship.command(Command::Stick(Controls {
            thrust: true,
            ..Default::default()
        }));
        fly(&mut ship, 60);
        let velocity = ship.velocity;
        ship.command(Command::Stick(Controls {
            right: true,
            ..Default::default()
        }));
        fly(&mut ship, 60);
        assert_eq!(ship.velocity, velocity);
        assert!((ship.yaw - 1.266212354364).abs() < 1e-9);
        ship.command(Command::Stick(Controls {
            thrust: true,
            ..Default::default()
        }));
        fly(&mut ship, 60);
        assert!(ship.velocity.x > 0.0 && ship.velocity.y < velocity.y);
        ship.command(Command::Stick(Controls {
            brake: true,
            ..ship.snapshot().controls
        }));
        fly(&mut ship, 180);
        assert_eq!(ship.velocity, glam::DVec2::ZERO);
        let position = ship.position;
        fly(&mut ship, 1);
        assert_eq!(ship.position, position);
    }
}
