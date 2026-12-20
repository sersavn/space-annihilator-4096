#![forbid(unsafe_code)]

#[cfg(target_arch = "wasm32")]
mod browser;
mod mesh;
mod render;
pub mod simulation;
mod timing;

use simulation::World;
use web_time::{Duration, Instant};

pub struct Player {
    world: World,
    renderer: render::Renderer,
    clock: timing::Clock,
    last: Instant,
    sample: Instant,
    last_tick: u64,
    frames: u64,
    tick_cpu: Duration,
    intervals: Vec<f64>,
}

impl Player {
    pub async fn new(
        target: wgpu::SurfaceTarget<'static>,
        width: u32,
        height: u32,
    ) -> Result<Self, String> {
        let world = World::movement()?;
        let renderer = render::Renderer::new(target, width, height).await?;
        let now = Instant::now();
        Ok(Self {
            world,
            renderer,
            clock: Default::default(),
            last: now,
            sample: now,
            last_tick: 0,
            frames: 0,
            tick_cpu: Duration::ZERO,
            intervals: Vec::with_capacity(240),
        })
    }
    pub fn adapter(&self) -> &str {
        &self.renderer.adapter
    }
    pub fn resize(&mut self, w: u32, h: u32) {
        self.renderer.resize(w, h);
    }
    pub fn resume(&mut self) {
        self.last = Instant::now();
        self.sample = self.last;
        self.last_tick = self.world.tick();
        self.frames = 0;
        self.intervals.clear();
        self.tick_cpu = Duration::ZERO;
    }

    pub fn frame(&mut self, zoom: f32) -> Result<Option<String>, String> {
        let start = Instant::now();
        let elapsed = start - self.last;
        self.last = start;
        let steps = self.clock.advance(elapsed);
        for _ in 0..steps {
            self.world.step();
        }
        self.tick_cpu += start.elapsed();
        if self.renderer.draw(self.world.ships(), zoom)? {
            self.frames += 1;
        }
        self.intervals.push(elapsed.as_secs_f64() * 1000.);
        let seconds = (start - self.sample).as_secs_f64();
        if seconds < 1. {
            return Ok(None);
        }
        let ticks = self.world.tick() - self.last_tick;
        self.intervals.sort_unstable_by(f64::total_cmp);
        let p99 = self.intervals[(self.intervals.len() * 99).div_ceil(100) - 1];
        let line = format!(
            "{} ships  |  {:.1} FPS  |  {:.1} Hz  |  step {:.3} ms  |  p99 {:.2} ms  |  tick {}",
            self.world.ships().len(),
            self.frames as f64 / seconds,
            ticks as f64 / seconds,
            self.tick_cpu.as_secs_f64() * 1000. / ticks.max(1) as f64,
            p99,
            self.world.tick()
        );
        self.sample = start;
        self.frames = 0;
        self.last_tick = self.world.tick();
        self.tick_cpu = Duration::ZERO;
        self.intervals.clear();
        Ok(Some(line))
    }
}
