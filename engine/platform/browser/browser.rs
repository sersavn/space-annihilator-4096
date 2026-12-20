use super::Player;
use wasm_bindgen::prelude::*;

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
    ) -> Result<Self, String> {
        let (seats, extra) = coordinates.as_chunks::<3>();
        if !extra.is_empty() {
            return Err("Expected seat triples".into());
        }
        super::sortie::Sortie::with_seats(mass, thrust, seats, helm).map(Self)
    }
    pub fn anchor(&self) -> Vec<f64> {
        self.0.anchor().0.to_array().to_vec()
    }
    pub fn steer(&mut self, right: f64, up: f64) {
        self.0.steer(right, up);
    }
    pub fn advance(&mut self, seconds: f64, throttle: i8, side: i8, roll: i8) {
        self.0.advance(seconds, throttle, side, roll);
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
