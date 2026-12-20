use super::Player;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn interpolation_enabled(config: &str) -> Result<bool, String> {
    let settings = config.parse::<toml::Table>().map_err(|e| e.to_string())?;
    settings
        .get("graphics")
        .and_then(|g| g.get("interpolation"))
        .and_then(toml::Value::as_bool)
        .ok_or_else(|| "graphics.interpolation must be true or false".into())
}

#[wasm_bindgen]
pub struct Fleet(Player);

#[wasm_bindgen]
impl Fleet {
    pub async fn create(canvas: web_sys::HtmlCanvasElement) -> Result<Fleet, JsValue> {
        console_error_panic_hook::set_once();
        let (w, h) = (canvas.width(), canvas.height());
        let player = Player::new(wgpu::SurfaceTarget::Canvas(canvas), w, h).await?;
        Ok(Self(player))
    }
    pub async fn manual(canvas: web_sys::HtmlCanvasElement) -> Result<Fleet, JsValue> {
        console_error_panic_hook::set_once();
        let (w, h) = (canvas.width(), canvas.height());
        let player = Player::manual(wgpu::SurfaceTarget::Canvas(canvas), w, h).await?;
        Ok(Self(player))
    }
    pub fn controls(&mut self, thrust: bool, brake: bool, left: bool, right: bool) {
        self.0.controls(super::Controls {
            thrust,
            brake,
            left,
            right,
        });
    }
    pub fn toggle_pilot(&mut self) {
        self.0.toggle_pilot();
    }
    pub fn toggle_seat(&mut self) {
        self.0.command(super::Command::ToggleSeat);
    }
    pub fn seated(&self) -> bool {
        self.0.helm().is_some_and(|s| s.seated)
    }
    pub fn delegated(&self) -> bool {
        self.0
            .helm()
            .is_some_and(|s| s.authority == super::Authority::Pilot)
    }

    pub fn resize(&mut self, w: u32, h: u32) {
        self.0.resize(w, h);
    }
    pub fn resume(&mut self) {
        self.0.resume();
    }
    pub fn frame(&mut self, zoom: f32) -> Result<Option<String>, JsValue> {
        Ok(self.0.frame(zoom)?)
    }
}

#[wasm_bindgen]
#[derive(Default)]
pub struct FleetPlan(super::sortie::convoy::FleetPlan);

#[wasm_bindgen]
impl FleetPlan {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }
    pub fn opposing(&mut self, repeat: bool) {
        self.0.opposing(repeat)
    }
    pub fn battle_groups(&mut self, repeat: bool) {
        self.0.battle_groups(repeat)
    }
    pub fn add(
        &mut self,
        mass: f64,
        thrust: f64,
        coordinates: &[f64],
        helm: usize,
        weight: u8,
    ) -> Result<(), String> {
        let (seats, extra) = coordinates.as_chunks::<3>();
        if !extra.is_empty() {
            return Err("Expected seat triples".into());
        }
        self.0.add(mass, thrust, seats, helm, weight)
    }
    pub fn launch(
        self,
        selected: usize,
        count: usize,
        physics_hz: Option<f64>,
        seed: u32,
        mode: &str,
        axes: u8,
    ) -> Result<Sortie, String> {
        use super::sortie::convoy::{Behavior, Pattern};
        let pattern = match mode {
            "straight" => Pattern::Straight,
            "drift" => Pattern::Drift,
            "independent" => Pattern::Independent,
            _ => return Err("Invalid flight pattern".into()),
        };
        let behavior = Behavior {
            seed,
            pattern,
            lateral: axes & 1 != 0,
            roll: axes & 2 != 0,
        };
        self.0
            .launch(selected, tick_rate(physics_hz)?, count, behavior)
            .map(Sortie)
    }
}

/// Keep JS array conversion and wasm-bindgen outside the simulation.
#[wasm_bindgen]
pub struct Sortie(super::sortie::Sortie);

#[wasm_bindgen]
impl Sortie {
    pub fn launch(mass: f64, thrust: f64) -> Result<Self, String> {
        super::sortie::Sortie::launch(mass, thrust).map(Self)
    }
    pub fn with_seats(
        mass: f64,
        thrust: f64,
        coordinates: &[f64],
        helm: usize,
        physics_hz: Option<f64>,
        count: Option<u32>,
    ) -> Result<Self, String> {
        let (seats, extra) = coordinates.as_chunks::<3>();
        if !extra.is_empty() {
            return Err("Expected seat triples".into());
        }
        let rate = tick_rate(physics_hz)?;
        super::sortie::Sortie::at_scale(
            mass,
            thrust,
            seats,
            helm,
            rate,
            count.unwrap_or(1) as usize,
        )
        .map(Self)
    }
    pub fn install_hull(
        &mut self,
        design: usize,
        parts: &[f64],
        pivot: &[f64],
    ) -> Result<usize, String> {
        self.0.install_hull(design, parts, pivot)
    }

    pub fn world_bytes(&self) -> usize {
        self.0.storage_bytes()
    }
    pub fn fleet_types(&self) -> Vec<u8> {
        self.0.fleet_types()
    }
    pub fn fleet_frames(&self, interpolate: bool, out: &mut [f32]) -> Result<(), String> {
        self.0.fleet_frames(interpolate, out)
    }
    pub fn anchor(&self) -> Vec<f64> {
        self.0.anchor().0.to_array().to_vec()
    }
    pub fn steer(&mut self, right: f64, up: f64) {
        self.0.look_or_steer(right, up);
    }
    pub fn install_deck(&mut self, cells: &[f64]) -> Result<(), String> {
        self.0.install_deck(cells)
    }
    pub fn on_foot(&self) -> bool {
        self.0.on_foot()
    }
    pub fn near_helm(&self) -> bool {
        self.0.near_helm()
    }
    pub fn toggle_helm(&mut self) -> bool {
        self.0.toggle_helm()
    }
    pub fn toggle_door(&mut self) {
        self.0.toggle_door()
    }
    pub fn can_toggle_door(&self) -> bool {
        self.0.can_toggle_door()
    }
    pub fn door_open(&self) -> bool {
        self.0.door_open()
    }
    pub fn doors(&self) -> u32 {
        self.0.doors()
    }
    pub fn lift(&mut self, up: bool, activate: bool) -> bool {
        self.0.lift(up, activate)
    }
    /// Position, ship quaternion, then optional cockpit position and quaternion.
    pub fn render_frame(&self, interpolate: bool, out: &mut [f64]) -> Result<(), String> {
        if !matches!(out.len(), 7 | 14) {
            return Err("Expected 7 or 14 frame components".into());
        }
        let frame = self.0.frame(interpolate);
        out[..3].copy_from_slice(&frame.ship.centre.0.to_array());
        out[3..7].copy_from_slice(&frame.ship.attitude.quaternion().to_array());
        if out.len() == 14 {
            out[7..].copy_from_slice(&self.0.frame_eyes(frame));
        }
        Ok(())
    }
    pub fn eyes(&self) -> Vec<f64> {
        self.0.eyes().to_vec()
    }
    pub fn advance(&mut self, seconds: f64, throttle: i8, side: i8, roll: i8) {
        self.0.advance(seconds, throttle, side, roll);
    }
    pub fn profile_step(
        &mut self,
        seconds: f64,
        throttle: i8,
        side: i8,
        roll: i8,
        out: &mut [f64],
    ) {
        use super::sortie::Phase;
        let mut last = web_time::Instant::now();
        let mut totals = [0.; 4];
        self.0.observe(seconds, throttle, side, roll, |phase| {
            let now = web_time::Instant::now();
            match phase {
                Phase::Start => {}
                Phase::Physics => {
                    totals[0] += now.duration_since(last).as_secs_f64() * 1000.;
                    totals[2] += 1.;
                }
                Phase::Contacts => {
                    totals[1] += now.duration_since(last).as_secs_f64() * 1000.;
                    totals[3] += 1.;
                }
            }
            last = now;
        });
        if out.len() == 4 {
            out.copy_from_slice(&totals);
        }
    }
    pub fn target(&self) -> f64 {
        self.0.target()
    }
    pub fn speed(&self) -> f64 {
        self.0.speed()
    }
    pub fn position(&self) -> Vec<f64> {
        self.0.position().to_vec()
    }
    pub fn orientation(&self) -> Vec<f64> {
        self.0.orientation().to_vec()
    }
}

/// Headless measurement on the same world as a sortie, without a JS object per ship.
#[wasm_bindgen]
pub struct WorldProbe(super::formation::Formation);

#[wasm_bindgen]
impl WorldProbe {
    #[wasm_bindgen(constructor)]
    pub fn new(count: usize) -> Result<Self, String> {
        super::formation::Formation::new(count).map(Self)
    }
    pub fn step(&mut self) {
        self.0.step()
    }
    pub fn storage_bytes(&self) -> usize {
        self.0.storage_bytes()
    }
    pub fn verify(&self, ticks: u32) -> bool {
        self.0.verify(ticks.into())
    }
}

fn tick_rate(physics_hz: Option<f64>) -> Result<super::sortie::TickRate, String> {
    let rate = match physics_hz {
        None => super::sortie::TickRate::default(),
        Some(hz) if hz.fract() == 0. => super::sortie::TickRate::new(hz as u32)?,
        Some(_) => return Err("Expected integer physics rate".into()),
    };
    Ok(rate)
}
