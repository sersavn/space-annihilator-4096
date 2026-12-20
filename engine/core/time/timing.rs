pub const HZ: u64 = 60;
use std::time::Duration;

const SECOND_NS: u128 = 1_000_000_000;

/// Immutable for the lifetime of a simulation. Bounds limit deck travel and catch-up cost.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TickRate(u32);

impl Default for TickRate {
    fn default() -> Self {
        Self(HZ as u32)
    }
}

impl TickRate {
    pub fn new(hz: u32) -> Result<Self, &'static str> {
        if !(30..=240).contains(&hz) {
            return Err("Physics rate must be 30–240 Hz");
        }
        Ok(Self(hz))
    }

    pub fn hz(self) -> u32 {
        self.0
    }
    pub fn seconds(self) -> f64 {
        1. / self.0 as f64
    }

    pub fn cadence(self, hz: u32) -> Result<Cadence, &'static str> {
        if hz == 0 || hz > self.0 {
            return Err("System rate must be positive and at most the physics rate");
        }
        Ok(Cadence {
            base: self,
            hz,
            phase: 0,
        })
    }
}

/// One instance per subsystem. Call once per physics tick, including catch-up ticks.
pub struct Cadence {
    base: TickRate,
    hz: u32,
    phase: u32,
}

impl Cadence {
    pub fn due(&mut self) -> bool {
        self.phase += self.hz;
        if self.phase < self.base.hz() {
            return false;
        }
        self.phase -= self.base.hz();
        true
    }
}

#[derive(Default)]
pub struct Clock {
    rate: TickRate,
    scaled_ns: u128,
}

impl Clock {
    pub fn new(rate: TickRate) -> Self {
        Self { rate, scaled_ns: 0 }
    }
    pub fn rate(&self) -> TickRate {
        self.rate
    }

    /// Blend previous and current snapshots for presentation only.
    pub fn alpha(&self) -> f64 {
        self.scaled_ns as f64 / SECOND_NS as f64
    }

    /// Real-time catch-up is bounded to one second per update.
    pub fn advance_seconds(&mut self, seconds: f64) -> u64 {
        if !seconds.is_finite() {
            return 0;
        }
        self.advance(Duration::from_secs_f64(seconds.clamp(0., 1.)))
    }

    pub fn advance(&mut self, elapsed: Duration) -> u64 {
        self.scaled_ns += elapsed.as_nanos() * self.rate.hz() as u128;
        let ticks = self.scaled_ns / SECOND_NS;
        self.scaled_ns %= SECOND_NS;
        u64::try_from(ticks).unwrap_or(u64::MAX)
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

#[test]
fn independent_rates_follow_elapsed_ticks_without_drift() {
    assert!(TickRate::new(29).is_err());
    assert!(TickRate::new(241).is_err());
    for hz in [30, 60, 75, 120, 150, 240] {
        let rate = TickRate::new(hz).unwrap();
        assert!(rate.cadence(0).is_err());
        assert!(rate.cadence(hz + 1).is_err());
        let mut ai = rate.cadence(7).unwrap();
        let mut sensors = rate.cadence(20).unwrap();
        let mut counts = (0, 0);
        for tick in 1..=hz * 100 {
            counts.0 += u32::from(ai.due());
            counts.1 += u32::from(sensors.due());
            assert_eq!(counts, (tick * 7 / hz, tick * 20 / hz));
        }
    }
}

#[test]
fn interpolation_remainder_survives_multi_tick_frames() {
    let mut clock = Clock::new(TickRate::new(150).unwrap());
    assert_eq!(clock.advance(Duration::from_millis(30)), 4);
    assert_eq!(clock.alpha(), 0.5);
    assert_eq!(clock.advance(Duration::from_millis(1)), 0);
    assert_eq!(clock.alpha(), 0.65);
    assert_eq!(clock.advance(Duration::from_millis(9)), 2);
    assert_eq!(clock.alpha(), 0.);
}
