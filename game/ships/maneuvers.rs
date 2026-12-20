//! Scenario inputs are a pure function of seed, slot and physics time.
use space_core::movement::MotionCommand;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Pattern {
    #[default]
    Straight,
    Drift,
    Independent,
}

#[derive(Clone, Copy, Default)]
pub struct Behavior {
    pub seed: u32,
    pub pattern: Pattern,
    pub lateral: bool,
    pub roll: bool,
}

// A separate stream for composition keeps it independent of the maneuver schedule.
fn sample(seed: u32, slot: usize, stream: u32) -> u32 {
    let mut x = seed ^ (slot as u32).wrapping_mul(0x9e3779b9) ^ stream.wrapping_mul(0x85ebca6b);
    x = (x ^ (x >> 16)).wrapping_mul(0x7feb352d);
    x = (x ^ (x >> 15)).wrapping_mul(0x846ca68b);
    x ^ (x >> 16)
}

impl Behavior {
    pub(super) fn pick(self, slot: usize, len: usize) -> usize {
        sample(self.seed, slot, 0) as usize % len
    }

    pub(super) fn command(self, slot: usize, tick: u64, hz: u32) -> MotionCommand {
        let mut cmd = MotionCommand::default();
        if self.pattern == Pattern::Straight {
            return cmd;
        }
        let hz = u64::from(hz);
        let phase = sample(self.seed, slot, 1);
        let delay = u64::from(phase % 3000) * hz / 1000;
        let Some(t) = tick.checked_sub(delay) else {
            return cmd;
        };
        let drift = self.pattern == Pattern::Drift;
        let cycle = hz * (if drift { 16 } else { 6 } + u64::from((phase >> 16) % 4));
        let bits = sample(self.seed, slot, 2u32.wrapping_add((t / cycle) as u32));
        let time = t % cycle;
        // At 1.2 m/s and >=5 s the peak slope is below 0.74 m/s²,
        // within the intact Wren's thrust budget even during the return pulse.
        let span = if drift {
            hz * (5 + u64::from(bits % 2))
        } else {
            hz * (4 + u64::from(bits % 3))
        };
        let sign = |mask| if bits & mask == 0 { 1. } else { -1. };
        // Paired pulses return to the same slot. Roll only while the lateral drive is idle.
        // Stagger which maneuver comes first, so the entire formation never moves in sync.
        let roll_first = drift && phase & 0x8000 != 0;
        let lateral_start = if roll_first { 4 * hz } else { 0 };
        if self.lateral && time >= lateral_start {
            let u = time - lateral_start;
            let speed = if drift { 1.2 } else { 5. };
            let mut pulse = envelope(u, span);
            if drift && u >= span {
                pulse = -envelope(u - span, span)
            }
            cmd.lateral_mps = sign(8) * speed * pulse;
        }
        let roll_start = if drift && !roll_first { 2 * span } else { 0 };
        if self.roll && time >= roll_start {
            let duration = hz * (2 + u64::from((bits >> 8) % 3));
            cmd.roll_rad_per_sec =
                sign(16) * if drift { 0.45 } else { 0.9 } * envelope(time - roll_start, duration);
        }
        cmd
    }
}

fn envelope(t: u64, duration: u64) -> f64 {
    if t >= duration {
        return 0.;
    }
    let x = t as f64 / duration as f64;
    let v = 4. * x * (1. - x);
    v * v
}
