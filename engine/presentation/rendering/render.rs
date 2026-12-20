use crate::gpu_setup::{buffer, fighter_mesh, pipeline, request_device, uniform_binding};
use glam::{Mat4, Vec3};
use space_game::{
    flight::Snapshot,
    simulation::{Ship, COUNT},
};
use wgpu as gpu;

// fleet.wgsl reads a vec4f per vertex and a second vec4f per ship.
const VEC4_BYTES: u64 = size_of::<[f32; 4]>() as u64;

#[derive(Clone, Copy)]
pub enum Frame<'a> {
    Fleet(&'a [Ship]),
    Finch(Snapshot),
}

pub struct Renderer {
    surface: gpu::Surface<'static>,
    device: gpu::Device,
    queue: gpu::Queue,
    config: gpu::SurfaceConfiguration,
    camera: gpu::Buffer,
    group: gpu::BindGroup,
    manual: FlightView,
    sky: gpu::RenderPipeline,
    fleet: gpu::RenderPipeline,
    mesh: gpu::Buffer,
    vertices: u32,
    instances: gpu::Buffer,
    poses: Vec<[f32; 4]>,
    pub adapter: String,
}

impl Renderer {
    pub async fn new(
        target: gpu::SurfaceTarget<'static>,
        width: u32,
        height: u32,
    ) -> Result<Self, String> {
        let instance = gpu::util::new_instance_with_webgpu_detection(&Default::default()).await;
        let surface = instance.create_surface(target).map_err(|e| e.to_string())?;
        let (adapter, device, queue) = request_device(&instance, &surface).await?;
        let config = surface
            .get_default_config(&adapter, width.max(1), height.max(1))
            .ok_or("No surface format")?;
        surface.configure(&device, &config);
        let shader = device.create_shader_module(gpu::include_wgsl!("fleet.wgsl"));
        let instances = buffer(
            &device,
            COUNT as u64 * VEC4_BYTES,
            gpu::BufferUsages::VERTEX,
        );
        let (mesh, vertices) = fighter_mesh(&device);
        let sky = pipeline(&device, &shader, config.format, "sky_vertex", "sky", &[]);
        let fleet = fleet_pipeline(&device, &shader, config.format);
        let (camera, group) = uniform_binding(&device, &fleet, 0, size_of::<Mat4>() as u64);
        let manual = FlightView::new(&device, &shader, config.format);
        let info = adapter.get_info();
        Ok(Self {
            surface,
            device,
            queue,
            config,
            camera,
            group,
            manual,
            sky,
            fleet,
            mesh,
            vertices,
            instances,
            poses: Vec::with_capacity(COUNT),
            adapter: format!("{} {:?}", info.name, info.backend),
        })
    }

    pub fn resize(&mut self, width: u32, height: u32) {
        if width > 0 && height > 0 {
            self.config.width = width;
            self.config.height = height;
            self.surface.configure(&self.device, &self.config);
        }
    }

    fn draw_fleet(&self, pass: &mut gpu::RenderPass<'_>) {
        pass.set_pipeline(&self.sky);
        pass.draw(0..3, 0..1);
        pass.set_pipeline(&self.fleet);
        pass.set_bind_group(0, &self.group, &[]);
        pass.set_vertex_buffer(0, self.mesh.slice(..));
        pass.set_vertex_buffer(1, self.instances.slice(..));
        pass.draw(0..self.vertices, 0..self.poses.len() as u32);
    }

    fn upload(&mut self, ships: &[Ship], zoom: f32) {
        let aspect = self.config.width as f32 / self.config.height as f32;
        let half = 15500.0_f32.max(25800. / aspect) / zoom;
        let projection =
            Mat4::orthographic_rh(-half * aspect, half * aspect, -half, half, 1., 100000.);
        let view = Mat4::look_at_rh(Vec3::new(0., 50000., 0.), Vec3::ZERO, Vec3::NEG_X);
        self.queue.write_buffer(
            &self.camera,
            0,
            bytemuck::cast_slice(&(projection * view).to_cols_array()),
        );
        self.poses.clear();
        self.poses.extend(ships.iter().map(|s| {
            let [x, y, z] = s.position;
            [x, y, z, s.side as f32]
        }));
        self.queue
            .write_buffer(&self.instances, 0, bytemuck::cast_slice(&self.poses));
    }

    pub fn draw(&mut self, scene: Frame<'_>, zoom: f32) -> Result<bool, String> {
        let frame = match self.surface.get_current_texture() {
            Ok(frame) => frame,
            Err(gpu::SurfaceError::Lost | gpu::SurfaceError::Outdated) => {
                self.surface.configure(&self.device, &self.config);
                return Ok(false);
            }
            Err(gpu::SurfaceError::Timeout) => return Ok(false),
            Err(e) => return Err(e.to_string()),
        };
        match scene {
            Frame::Fleet(ships) => self.upload(ships, zoom),
            Frame::Finch(ship) => self.manual.upload(&self.queue, &self.config, ship, zoom),
        }
        let view = frame.texture.create_view(&Default::default());
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&gpu::RenderPassDescriptor {
                color_attachments: &[Some(gpu::RenderPassColorAttachment {
                    view: &view,
                    resolve_target: None,
                    ops: gpu::Operations {
                        load: gpu::LoadOp::Clear(gpu::Color::BLACK),
                        store: gpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            match scene {
                Frame::Fleet(_) => self.draw_fleet(&mut pass),
                Frame::Finch(_) => self.manual.draw(&mut pass),
            }
        }
        self.queue.submit([encoder.finish()]);
        frame.present();
        Ok(true)
    }
}

fn fleet_pipeline(
    device: &gpu::Device,
    shader: &gpu::ShaderModule,
    format: gpu::TextureFormat,
) -> gpu::RenderPipeline {
    pipeline(
        device,
        shader,
        format,
        "ship",
        "shade",
        &[
            gpu::VertexBufferLayout {
                array_stride: VEC4_BYTES,
                step_mode: gpu::VertexStepMode::Vertex,
                attributes: &gpu::vertex_attr_array![0=>Float32x4],
            },
            gpu::VertexBufferLayout {
                array_stride: VEC4_BYTES,
                step_mode: gpu::VertexStepMode::Instance,
                attributes: &gpu::vertex_attr_array![1=>Float32x4],
            },
        ],
    )
}

struct FlightView {
    pipeline: gpu::RenderPipeline,
    data: gpu::Buffer,
    group: gpu::BindGroup,
}

impl FlightView {
    fn new(device: &gpu::Device, shader: &gpu::ShaderModule, format: gpu::TextureFormat) -> Self {
        let pipeline = pipeline(device, shader, format, "sky_vertex", "manual", &[]);
        let (data, group) = uniform_binding(device, &pipeline, 1, 3 * VEC4_BYTES);
        Self {
            pipeline,
            data,
            group,
        }
    }

    fn upload(
        &self,
        queue: &gpu::Queue,
        config: &gpu::SurfaceConfiguration,
        ship: Snapshot,
        zoom: f32,
    ) {
        let (sin, cos) = ship.yaw.sin_cos();
        let input = ship.controls;
        let drive = if input.brake {
            -1.0
        } else if input.thrust {
            1.0
        } else {
            0.0
        };
        let [x, z] = ship.position.as_vec2().to_array();
        let [vx, vz] = ship.velocity.as_vec2().to_array();
        let data = [
            [config.width as f32, config.height as f32, zoom, drive],
            [x, z, sin as f32, cos as f32],
            [vx, vz, 0., 0.],
        ];
        queue.write_buffer(&self.data, 0, bytemuck::cast_slice(&data));
    }

    fn draw(&self, pass: &mut gpu::RenderPass<'_>) {
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.group, &[]);
        pass.draw(0..3, 0..1);
    }
}
