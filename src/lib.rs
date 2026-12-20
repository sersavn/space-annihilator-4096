#![forbid(unsafe_code)]

#[cfg(target_arch = "wasm32")]
mod browser;
mod crew;
pub mod flight;
mod gpu_setup;
mod inertia;
mod mesh;
mod render;
mod scene;
pub mod simulation;
pub mod sortie;
mod telemetry;
mod timing;

pub use crew::{Authority, Pilot};
pub use flight::{Command, Controls};
use scene::Scene;
use web_time::Instant;

pub struct Player {
    scene: Scene,
    renderer: render::Renderer,
    clock: timing::Clock,
    last: Instant,
    last_step: Instant,
    telemetry: telemetry::Telemetry,
}

impl Player {
    pub async fn new(
        target: wgpu::SurfaceTarget<'static>,
        width: u32,
        height: u32,
    ) -> Result<Self, String> {
        Self::create(target, width, height, Scene::movement()?).await
    }

    pub async fn manual(
        target: wgpu::SurfaceTarget<'static>,
        width: u32,
        height: u32,
    ) -> Result<Self, String> {
        Self::create(target, width, height, Scene::finch()?).await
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
            telemetry: Default::default(),
        })
    }

    pub fn controls(&mut self, input: Controls) {
        self.command(Command::Stick(input));
    }

    pub fn command(&mut self, command: Command) {
        let Scene::Manual(ship) = &self.scene else {
            return;
        };
        if command == Command::Stick(ship.snapshot().controls) {
            return;
        }
        // Finish overdue ticks under the old authority before changing controls.
        self.advance_until(Instant::now());
        if let Scene::Manual(ship) = &mut self.scene {
            ship.command(command);
        }
    }

    pub fn helm(&self) -> Option<flight::Snapshot> {
        match &self.scene {
            Scene::Manual(ship) => Some(ship.snapshot()),
            Scene::Movement(_) => None,
        }
    }

    pub fn toggle_pilot(&mut self) {
        if let Some(ship) = self.helm() {
            self.command(Command::Delegate(ship.authority != Authority::Pilot));
        }
    }

    fn description(&self) -> String {
        match &self.scene {
            Scene::Movement(world) => format!("{} ships", world.ships().len()),
            Scene::Manual(ship) => {
                let state = ship.snapshot();
                format!(
                    "Finch  |  {:.2} m/s  |  {:.0}°  |  {:?} · {}",
                    state.velocity.length(),
                    state.yaw.to_degrees().rem_euclid(360.),
                    state.authority,
                    if state.seated { "seated" } else { "away" }
                )
            }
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
        self.telemetry.reset();
    }

    fn advance_until(&mut self, start: Instant) {
        let steps = self.clock.advance(start - self.last_step);
        for _ in 0..steps {
            self.scene.step();
        }
        self.telemetry.steps(steps, start.elapsed());
        self.last_step = start;
    }

    pub fn frame(&mut self, zoom: f32) -> Result<Option<String>, String> {
        let start = Instant::now();
        let elapsed = start - self.last;
        self.last = start;
        self.advance_until(start);
        let frame = match &self.scene {
            Scene::Movement(world) => render::Frame::Fleet(world.ships()),
            Scene::Manual(ship) => render::Frame::Finch(ship.snapshot()),
        };
        let submitted = self.renderer.draw(frame, zoom)?;
        Ok(self.telemetry.frame(elapsed, submitted).map(|sample| {
            format!(
                "{}  |  {}  |  tick {}",
                self.description(),
                sample,
                self.scene.tick()
            )
        }))
    }
}
