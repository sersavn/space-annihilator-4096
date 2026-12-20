#![forbid(unsafe_code)]

#[cfg(target_arch = "wasm32")]
mod browser;
mod gpu_setup;
mod mesh;
mod render;
pub mod simulation;
mod timing;

pub use simulation::Controls;
use simulation::{Scene, World};
use web_time::{Duration, Instant};

pub struct Player {
    scene: Scene,
    renderer: render::Renderer,
    clock: timing::Clock,
    last: Instant,
    last_step: Instant,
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
        Self::create(target, width, height, Scene::Movement(World::movement()?)).await
    }

    pub async fn manual(
        target: wgpu::SurfaceTarget<'static>,
        width: u32,
        height: u32,
    ) -> Result<Self, String> {
        Self::create(target, width, height, Scene::Manual(Default::default())).await
    }

    async fn create(
        target: wgpu::SurfaceTarget<'static>,
        width: u32,
        height: u32,
        scene: Scene,
    ) -> Result<Self, String> {
        let renderer = render::Renderer::new(target, width, height).await?;
        let now = Instant::now();
        Ok(Self {
            scene,
            renderer,
            clock: Default::default(),
            last: now,
            last_step: now,
            sample: now,
            last_tick: 0,
            frames: 0,
            tick_cpu: Duration::ZERO,
            intervals: Vec::with_capacity(240),
        })
    }
    pub fn controls(&mut self, input: Controls) {
        if !matches!(&self.scene, Scene::Manual(ship) if ship.controls != input) {
            return;
        }
        // Finish overdue ticks with the previous input, even between slow frames.
        self.advance_until(Instant::now());
        if let Scene::Manual(ship) = &mut self.scene {
            ship.controls = input;
        }
    }

    fn description(&self) -> String {
        match &self.scene {
            Scene::Movement(world) => format!("{} ships", world.ships().len()),
            Scene::Manual(ship) => format!(
                "Finch  |  {:.2} m/s  |  {:.0}°",
                ship.velocity.length(),
                ship.yaw.to_degrees().rem_euclid(360.)
            ),
        }
    }

    pub fn adapter(&self) -> &str {
        &self.renderer.adapter
    }
    pub fn resize(&mut self, w: u32, h: u32) {
        self.renderer.resize(w, h);
    }
    pub fn resume(&mut self) {
        self.last = Instant::now();
        self.last_step = self.last;
        self.sample = self.last;
        self.last_tick = self.scene.tick();
        self.frames = 0;
        self.intervals.clear();
        self.tick_cpu = Duration::ZERO;
    }

    fn advance_until(&mut self, start: Instant) {
        let steps = self.clock.advance(start - self.last_step);
        for _ in 0..steps {
            self.scene.step();
        }
        self.tick_cpu += start.elapsed();
        self.last_step = start;
    }

    pub fn frame(&mut self, zoom: f32) -> Result<Option<String>, String> {
        let start = Instant::now();
        let elapsed = start - self.last;
        self.last = start;
        self.advance_until(start);
        if self.renderer.draw(&self.scene, zoom)? {
            self.frames += 1;
        }
        self.intervals.push(elapsed.as_secs_f64() * 1000.);
        let seconds = (start - self.sample).as_secs_f64();
        if seconds < 1. {
            return Ok(None);
        }
        let ticks = self.scene.tick() - self.last_tick;
        self.intervals.sort_unstable_by(f64::total_cmp);
        let p99 = self.intervals[(self.intervals.len() * 99).div_ceil(100) - 1];
        let line = format!(
            "{}  |  {:.1} FPS  |  {:.1} Hz  |  step {:.3} ms  |  p99 {:.2} ms  |  tick {}",
            self.description(),
            self.frames as f64 / seconds,
            ticks as f64 / seconds,
            self.tick_cpu.as_secs_f64() * 1000. / ticks.max(1) as f64,
            p99,
            self.scene.tick()
        );
        self.sample = start;
        self.frames = 0;
        self.last_tick = self.scene.tick();
        self.tick_cpu = Duration::ZERO;
        self.intervals.clear();
        Ok(Some(line))
    }
}
