//! Same command stream and target samples for native Rust and WebAssembly.
#![forbid(unsafe_code)]
use annihilator_engine::{
    flight::{Contact, Flight},
    Authority, Command, Controls, Pilot,
};
use glam::DVec2;

fn track() -> Vec<[f64; 5]> {
    include_str!("../reference/wren.csv")
        .lines()
        .skip(1)
        .enumerate()
        .map(|(i, line)| {
            let row: [f64; 5] = line
                .split(',')
                .map(|s| s.parse().unwrap())
                .collect::<Vec<_>>()
                .try_into()
                .unwrap();
            assert_eq!(row[0], (90 + i) as f64);
            row
        })
        .collect()
}

fn target(rows: &[[f64; 5]], tick: usize) -> Contact {
    let i = tick.saturating_sub(90);
    let previous = rows[i.saturating_sub(1)];
    let next = rows[i];
    Contact {
        start: DVec2::new(previous[1], previous[2]),
        end: DVec2::new(next[1], next[2]),
        closing_speed: next[3],
        center_offset: 6.75,
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn replay() -> Vec<f64> {
    let rows = track();
    assert_eq!(rows.len(), 121);
    let mut ship = Flight::finch().unwrap();
    let mut output = Vec::with_capacity(210 * 8);
    for tick in 1..=210 {
        match tick {
            1 => ship.command(Command::Stick(Controls {
                thrust: true,
                ..Default::default()
            })),
            43 => ship.command(Command::Stick(Controls {
                brake: true,
                ..Default::default()
            })),
            91 => {
                ship.command(Command::Pilot(Some(Pilot {
                    hp: 10,
                    panicking: true,
                })));
                ship.command(Command::Delegate(true));
                ship.command(Command::ToggleSeat);
            }
            _ => {}
        }
        let contact = target(&rows, tick);
        ship.step(contact);
        let state = ship.snapshot();
        let delta = contact.end - state.position;
        let forward = delta.normalize();
        let angle = (-delta.x).atan2(-delta.y);
        let travel = 71.75 - delta.length() - rows[tick.saturating_sub(90)][4];
        let mode = match state.authority {
            Authority::Captain => 0.,
            Authority::Pilot => 1.,
            Authority::Unattended => 2.,
        };
        output.extend([
            state.tick as f64,
            mode,
            u8::from(state.seated) as f64,
            state.velocity.dot(forward),
            travel,
            state.velocity.dot(forward.perp()),
            -state.yaw - angle,
            angle,
        ]);
    }
    output
}

fn main() {
    #[cfg(not(target_arch = "wasm32"))]
    println!("{:?}", replay());
}
