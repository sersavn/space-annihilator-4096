use annihilator_engine::Player;
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use winit::{
    application::ApplicationHandler,
    dpi::PhysicalSize,
    event::{MouseScrollDelta, WindowEvent},
    event_loop::{ActiveEventLoop, ControlFlow, EventLoop},
    window::{Fullscreen, Window, WindowId},
};

struct App {
    session: Option<(Arc<Window>, Player, Instant)>,
    duration: Option<Duration>,
    zoom: f32,
    paused: bool,
    next: Instant,
    uncapped: bool,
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
        let attrs = Window::default_attributes()
            .with_title("Annihilator • Movement")
            .with_inner_size(PhysicalSize::new(1920, 1080));
        let attrs = if std::env::var_os("FLEET_FULLSCREEN").is_some() {
            attrs.with_fullscreen(Some(Fullscreen::Borderless(None)))
        } else {
            attrs
        };
        let window = Arc::new(events.create_window(attrs).expect("Open window"));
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
                self.paused = hidden && self.duration.is_none();
                if !self.paused {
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

pub fn run() {
    let duration = std::env::var("FLEET_SECONDS")
        .ok()
        .map(|s| Duration::from_secs(s.parse().expect("FLEET_SECONDS must be an integer")));
    let mut app = App {
        session: None,
        duration,
        zoom: 1.,
        paused: false,
        next: Instant::now(),
        uncapped: std::env::var_os("FLEET_UNCAPPED").is_some(),
    };
    EventLoop::new()
        .expect("Create event loop")
        .run_app(&mut app)
        .expect("Run event loop");
}
