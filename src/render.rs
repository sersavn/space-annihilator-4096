use crate::{
    mesh,
    simulation::{Ship, COUNT},
};
use glam::{Mat4, Vec3};
use wgpu::{self as gpu, util::DeviceExt};

// fleet.wgsl reads a vec4f per vertex and a second vec4f per ship.
const VEC4_BYTES: u64 = size_of::<[f32; 4]>() as u64;

pub struct Renderer {
    surface: gpu::Surface<'static>,
    device: gpu::Device,
    queue: gpu::Queue,
    config: gpu::SurfaceConfiguration,
    camera: gpu::Buffer,
    group: gpu::BindGroup,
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
        let instance = gpu::Instance::default();
        let surface = instance.create_surface(target).map_err(|e| e.to_string())?;
        let adapter = instance
            .request_adapter(&gpu::RequestAdapterOptions {
                compatible_surface: Some(&surface),
                ..Default::default()
            })
            .await
            .ok_or("No compatible GPU adapter")?;
        let (device, queue) = adapter
            .request_device(&gpu::DeviceDescriptor::default(), None)
            .await
            .map_err(|e| e.to_string())?;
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
        let (camera, group) = camera_binding(&device, &fleet);
        let info = adapter.get_info();
        Ok(Self {
            surface,
            device,
            queue,
            config,
            camera,
            group,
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

    pub fn draw(&mut self, ships: &[Ship], zoom: f32) -> Result<bool, String> {
        let frame = match self.surface.get_current_texture() {
            Ok(frame) => frame,
            Err(gpu::SurfaceError::Lost | gpu::SurfaceError::Outdated) => {
                self.surface.configure(&self.device, &self.config);
                return Ok(false);
            }
            Err(gpu::SurfaceError::Timeout) => return Ok(false),
            Err(e) => return Err(e.to_string()),
        };
        self.upload(ships, zoom);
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
            pass.set_pipeline(&self.sky);
            pass.draw(0..3, 0..1);
            pass.set_pipeline(&self.fleet);
            pass.set_bind_group(0, &self.group, &[]);
            pass.set_vertex_buffer(0, self.mesh.slice(..));
            pass.set_vertex_buffer(1, self.instances.slice(..));
            pass.draw(0..self.vertices, 0..ships.len() as u32);
        }
        self.queue.submit([encoder.finish()]);
        frame.present();
        Ok(true)
    }
}

fn buffer(device: &gpu::Device, size: u64, usage: gpu::BufferUsages) -> gpu::Buffer {
    device.create_buffer(&gpu::BufferDescriptor {
        label: None,
        size,
        usage: usage | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn pipeline(
    device: &gpu::Device,
    module: &gpu::ShaderModule,
    format: gpu::TextureFormat,
    vs: &str,
    fs: &str,
    buffers: &[gpu::VertexBufferLayout],
) -> gpu::RenderPipeline {
    device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some(vs),
        layout: None,
        vertex: gpu::VertexState {
            module,
            entry_point: Some(vs),
            buffers,
            compilation_options: Default::default(),
        },
        fragment: Some(gpu::FragmentState {
            module,
            entry_point: Some(fs),
            targets: &[Some(format.into())],
            compilation_options: Default::default(),
        }),
        primitive: Default::default(),
        multisample: Default::default(),
        depth_stencil: None,
        multiview: None,
        cache: None,
    })
}

fn fighter_mesh(device: &gpu::Device) -> (gpu::Buffer, u32) {
    let vertices = mesh::fighter();
    let mesh = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("Delta"),
        contents: bytemuck::cast_slice(&vertices),
        usage: gpu::BufferUsages::VERTEX,
    });
    (mesh, vertices.len() as u32)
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

fn camera_binding(
    device: &gpu::Device,
    fleet: &gpu::RenderPipeline,
) -> (gpu::Buffer, gpu::BindGroup) {
    let camera = buffer(device, size_of::<Mat4>() as u64, gpu::BufferUsages::UNIFORM);
    let group = device.create_bind_group(&gpu::BindGroupDescriptor {
        label: None,
        layout: &fleet.get_bind_group_layout(0),
        entries: &[gpu::BindGroupEntry {
            binding: 0,
            resource: camera.as_entire_binding(),
        }],
    });
    (camera, group)
}
