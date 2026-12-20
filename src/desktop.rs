use annihilator_engine::Player;
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use winit::{
    application::ApplicationHandler,
    event::{MouseScrollDelta, WindowEvent},
    event_loop::{ActiveEventLoop, ControlFlow},
    window::{Window, WindowAttributes, WindowId},
};

pub struct App {
    attributes: WindowAttributes,
    session: Option<(Arc<Window>, Player, Instant)>,
    duration: Option<Duration>,
    zoom: f32,
    paused: bool,
    next: Instant,
    uncapped: bool,
}

impl App {
    pub fn new(attributes: WindowAttributes, duration: Option<Duration>, uncapped: bool) -> Self {
        Self {
            attributes,
            session: None,
            duration,
            zoom: 1.,
            paused: false,
            next: Instant::now(),
            uncapped,
        }
    }
}

// Only a real pause excludes elapsed time from the simulation and telemetry.
fn update_occlusion(paused: &mut bool, hidden: bool, timed: bool) -> bool {
    let was_paused = *paused;
    *paused = hidden && !timed;
    was_paused && !*paused
}

impl ApplicationHandler for App {
    fn about_to_wait(&mut self, events: &ActiveEventLoop) {
        if self.paused {
            events.set_control_flow(ControlFlow::Wait);
            return;
        }
        if let Some((window, _, _)) = &self.session {
            if self.uncapped || Instant::now() >= self.next {
                window.request_redraw();
            } else {
                events.set_control_flow(ControlFlow::WaitUntil(self.next));
            }
        }
    }
    fn resumed(&mut self, events: &ActiveEventLoop) {
        if self.session.is_some() {
            return;
        }
        let window = Arc::new(
            events
                .create_window(self.attributes.clone())
                .expect("Open window"),
        );
        let size = window.inner_size();
        let player =
            pollster::block_on(Player::new(window.clone().into(), size.width, size.height))
                .expect("Initialize graphics");
        println!(
            "{} | {}x{} | {} threads",
            player.adapter(),
            size.width,
            size.height,
            rayon::current_num_threads()
        );
        window.request_redraw();
        self.next = Instant::now();
        self.session = Some((window, player, self.next));
    }
    fn window_event(&mut self, events: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        let Some((window, player, start)) = &mut self.session else {
            return;
        };
        match event {
            WindowEvent::CloseRequested => events.exit(),
            WindowEvent::Resized(size) => {
                player.resize(size.width, size.height);
                println!("Viewport {}x{}", size.width, size.height);
            }
            WindowEvent::Occluded(hidden) => {
                if update_occlusion(&mut self.paused, hidden, self.duration.is_some()) {
                    player.resume();
                    self.next = Instant::now();
                    window.request_redraw();
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let step = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y,
                    MouseScrollDelta::PixelDelta(p) => p.y as f32 / 100.,
                };
                self.zoom = (self.zoom * 1.12_f32.powf(step)).clamp(1., 14.);
            }
            WindowEvent::RedrawRequested if !self.paused => {
                let now = Instant::now();
                if !self.uncapped && now < self.next {
                    return;
                }
                let period = Duration::from_secs_f64(1. / 60.);
                self.next += period;
                if self.next <= now {
                    self.next = now + period;
                }
                if let Some(line) = player.frame(self.zoom).expect("Draw fleet") {
                    window.set_title(&format!("Annihilator • {line}"));
                    println!("{line}");
                }
                if self.duration.is_some_and(|d| start.elapsed() >= d) {
                    events.exit();
                }
            }
            _ => {}
        }
    }
}

#[test]
fn reset_clock_only_when_leaving_pause() {
    let mut paused = false;
    assert!(!update_occlusion(&mut paused, false, false));
    assert!(!update_occlusion(&mut paused, true, false));
    assert!(paused);
    assert!(!update_occlusion(&mut paused, true, false));
    assert!(update_occlusion(&mut paused, false, false));
    assert!(!paused);
    assert!(!update_occlusion(&mut paused, false, false));
}

#[test]
fn timed_measurement_ignores_occlusion() {
    let mut paused = false;
    for hidden in [true, false, false] {
        assert!(!update_occlusion(&mut paused, hidden, true));
        assert!(!paused);
    }
}
