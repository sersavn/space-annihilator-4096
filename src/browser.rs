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
