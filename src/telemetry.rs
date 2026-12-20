//! One-second windows of frame submissions, tick cost and render intervals.
use std::time::Duration;

#[derive(Default)]
pub struct Telemetry {
    elapsed: Duration,
    frames: u64,
    ticks: u64,
    cpu: Duration,
    intervals: Vec<f64>,
}

impl Telemetry {
    pub fn reset(&mut self) {
        self.elapsed = Duration::ZERO;
        self.frames = 0;
        self.ticks = 0;
        self.cpu = Duration::ZERO;
        self.intervals.clear();
    }
    pub fn steps(&mut self, count: u64, cost: Duration) {
        self.ticks += count;
        self.cpu += cost;
    }
    pub fn frame(&mut self, elapsed: Duration, submitted: bool) -> Option<String> {
        self.frames += u64::from(submitted);
        self.intervals.push(elapsed.as_secs_f64() * 1000.);
        self.elapsed += elapsed;
        let seconds = self.elapsed.as_secs_f64();
        if seconds < 1. {
            return None;
        }
        self.intervals.sort_unstable_by(f64::total_cmp);
        let p99 = self.intervals[(self.intervals.len() * 99).div_ceil(100) - 1];
        let line = format!(
            "{:.1} FPS  |  {:.1} Hz  |  step {:.3} ms  |  p99 {:.2} ms",
            self.frames as f64 / seconds,
            self.ticks as f64 / seconds,
            self.cpu.as_secs_f64() * 1000. / self.ticks.max(1) as f64,
            p99
        );
        self.reset();
        Some(line)
    }
}

#[test]
fn pause_discards_samples_and_missed_frames_do_not_count() {
    let mut t = Telemetry::default();
    t.steps(42, Duration::ZERO);
    assert!(t.frame(Duration::from_millis(700), true).is_none());
    t.reset();
    for submitted in [false, true] {
        t.steps(30, Duration::from_millis(3));
        let result = t.frame(Duration::from_millis(500), submitted);
        if submitted {
            assert_eq!(
                result.unwrap(),
                "1.0 FPS  |  60.0 Hz  |  step 0.100 ms  |  p99 500.00 ms"
            );
        } else {
            assert!(result.is_none());
        }
    }
}
