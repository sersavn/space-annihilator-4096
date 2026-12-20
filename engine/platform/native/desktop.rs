use crate::session::Session;
use std::time::{Duration, Instant};
use winit::{
    application::ApplicationHandler,
    event::{MouseScrollDelta, WindowEvent},
    event_loop::{ActiveEventLoop, ControlFlow},
    window::{WindowAttributes, WindowId},
};

pub struct App {
    attributes: WindowAttributes,
    session: Option<Session>,
    duration: Option<Duration>,
    zoom: f32,
    paused: bool,
    next: Instant,
    uncapped: bool,
    manual: bool,
}

impl App {
    pub fn new(
        attributes: WindowAttributes,
        duration: Option<Duration>,
        uncapped: bool,
        manual: bool,
    ) -> Self {
        Self {
            attributes,
            session: None,
            duration,
            zoom: 1.,
            paused: false,
            next: Instant::now(),
            uncapped,
            manual,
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
        if let Some(session) = &self.session {
            if self.uncapped || Instant::now() >= self.next {
                session.window.request_redraw();
            } else {
                events.set_control_flow(ControlFlow::WaitUntil(self.next));
            }
        }
    }
    fn resumed(&mut self, events: &ActiveEventLoop) {
        if self.session.is_some() {
            return;
        }
        let window = events
            .create_window(self.attributes.clone())
            .expect("Open window");
        let session = Session::new(window, self.manual);
        session.window.request_redraw();
        self.next = session.start;
        self.session = Some(session);
    }
    fn window_event(&mut self, events: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        let Some(session) = &mut self.session else {
            return;
        };
        match event {
            WindowEvent::CloseRequested => events.exit(),
            WindowEvent::KeyboardInput { event, .. }
                if self.manual && !self.paused && !event.repeat =>
            {
                session.key(event);
            }
            WindowEvent::Focused(false) if self.manual => {
                session.clear_input();
            }
            WindowEvent::Resized(size) => {
                session.player.resize(size.width, size.height);
                println!("Viewport {}x{}", size.width, size.height);
            }
            WindowEvent::Occluded(hidden) => {
                if hidden {
                    session.clear_input();
                }
                if update_occlusion(&mut self.paused, hidden, self.duration.is_some()) {
                    session.player.resume();
                    self.next = Instant::now();
                    session.window.request_redraw();
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                self.zoom = wheel_zoom(self.zoom, delta);
            }
            WindowEvent::RedrawRequested if !self.paused => {
                if !frame_due(&mut self.next, self.uncapped) {
                    return;
                }
                if let Some(line) = session.player.frame(self.zoom).expect("Draw fleet") {
                    session.window.set_title(&format!("Annihilator • {line}"));
                    println!("{line}");
                }
                if self.duration.is_some_and(|d| session.start.elapsed() >= d) {
                    events.exit();
                }
            }
            _ => {}
        }
    }
}

fn wheel_zoom(zoom: f32, delta: MouseScrollDelta) -> f32 {
    let step = match delta {
        MouseScrollDelta::LineDelta(_, y) => y,
        MouseScrollDelta::PixelDelta(p) => p.y as f32 / 100.,
    };
    (zoom * 1.12_f32.powf(step)).clamp(1., 14.)
}

fn frame_due(next: &mut Instant, uncapped: bool) -> bool {
    if uncapped {
        return true;
    }
    let now = Instant::now();
    if now < *next {
        return false;
    }
    let period = Duration::from_secs_f64(1. / 60.);
    *next += period;
    if *next <= now {
        *next = now + period;
    }
    true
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
