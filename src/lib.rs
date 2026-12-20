#![forbid(unsafe_code)]

#[cfg(target_arch = "wasm32")]
mod browser;
mod crew;
pub mod flight;
mod gpu_setup;
mod mesh;
mod render;
mod scene;
pub mod simulation;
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

/// Single-ship simulation for the browser hangar. Coordinates are metres.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub struct Sortie {
    ship: flight::Flight,
    clock: timing::Clock,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl Sortie {
    pub fn launch(mass: f64, thrust: f64, width: f64, length: f64) -> Result<Self, String> {
        Ok(Self {
            ship: flight::Flight::catalog(mass, thrust, width, length)?,
            clock: Default::default(),
        })
    }

    pub fn advance(&mut self, seconds: f64, thrust: bool, brake: bool, left: bool, right: bool) {
        self.ship.command(Command::Stick(Controls {
            thrust,
            brake,
            left,
            right,
        }));
        let elapsed = std::time::Duration::from_secs_f64(if seconds.is_finite() {
            seconds.clamp(0., 1.)
        } else {
            0.
        });
        for _ in 0..self.clock.advance(elapsed) {
            self.ship.step(flight::Contact::beacon());
        }
    }

    pub fn x(&self) -> f64 {
        self.ship.snapshot().position.x
    }
    pub fn z(&self) -> f64 {
        self.ship.snapshot().position.y
    }
    pub fn yaw(&self) -> f64 {
        self.ship.snapshot().yaw
    }
    pub fn speed(&self) -> f64 {
        self.ship.snapshot().velocity.length()
    }
}

#[test]
fn sortie_uses_selected_drive_and_fixed_ticks() {
    assert!(Sortie::launch(0., 1., 2., 3.).is_err());
    let mut ship = Sortie::launch(2000., 6000., 5., 6.).unwrap();
    for _ in 0..4 {
        ship.advance(0.25, true, false, false, false);
    }
    assert!((ship.speed() - 3.).abs() < 1e-10);
    assert!((ship.z() + 1.5).abs() < 1e-10);
    ship.advance(1., false, true, false, true);
    assert_eq!(ship.speed(), 0.);
    assert!(ship.yaw() > 0.);
}
