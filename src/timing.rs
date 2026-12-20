use crate::simulation::HZ;
use std::time::Duration;

#[derive(Default)]
pub struct Clock {
    scaled_ns: u128,
}

impl Clock {
    pub fn advance(&mut self, elapsed: Duration) -> u64 {
        self.scaled_ns += elapsed.as_nanos() * HZ as u128;
        let ticks = self.scaled_ns / 1_000_000_000;
        self.scaled_ns %= 1_000_000_000;
        ticks as u64
    }
}

#[test]
fn ticks_are_independent_of_render_rate() {
    for fps in [30, 60, 144] {
        let mut clock = Clock::default();
        let mut total = 0;
        let mut last = Duration::ZERO;
        for i in 1..=fps {
            let time = Duration::from_secs_f64(i as f64 / fps as f64);
            total += clock.advance(time - last);
            last = time;
        }
        assert_eq!(total, 60);
    }
}
