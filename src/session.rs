use annihilator_engine::{Authority, Command, Controls, Player};
use std::{sync::Arc, time::Instant};
use winit::window::Window;

pub struct Session {
    pub window: Arc<Window>,
    pub player: Player,
    pub start: Instant,
    keys: Controls,
}
impl Session {
    pub fn new(window: Window, manual: bool) -> Self {
        let window = Arc::new(window);
        let size = window.inner_size();
        let target = window.clone().into();
        let player = if manual {
            pollster::block_on(Player::manual(target, size.width, size.height))
        } else {
            pollster::block_on(Player::new(target, size.width, size.height))
        }
        .expect("Initialize graphics");
        println!(
            "{} | {}x{} | {} threads",
            player.adapter(),
            size.width,
            size.height,
            rayon::current_num_threads()
        );

        Self {
            window,
            player,
            start: Instant::now(),
            keys: Controls::default(),
        }
    }

    pub fn key(&mut self, event: winit::event::KeyEvent) {
        use winit::keyboard::{KeyCode, PhysicalKey};
        let PhysicalKey::Code(key) = event.physical_key else {
            return;
        };
        let pressed = event.state.is_pressed();
        match key {
            KeyCode::KeyP if pressed => {
                self.clear_input();
                self.player.toggle_pilot();
            }
            KeyCode::KeyE if pressed => {
                self.clear_input();
                self.player.command(Command::ToggleSeat);
            }
            _ => {
                if self
                    .player
                    .helm()
                    .is_some_and(|s| s.authority == Authority::Captain)
                {
                    match key {
                        KeyCode::KeyW => self.keys.thrust = pressed,
                        KeyCode::KeyS => self.keys.brake = pressed,
                        KeyCode::KeyA => self.keys.left = pressed,
                        KeyCode::KeyD => self.keys.right = pressed,
                        _ => return,
                    }
                    self.player.controls(self.keys);
                }
            }
        }
    }

    pub fn clear_input(&mut self) {
        self.keys = Controls::default();
        self.player.controls(self.keys);
    }
}
