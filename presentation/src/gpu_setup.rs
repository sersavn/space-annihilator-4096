use crate::mesh;
use wgpu::{self as gpu, util::DeviceExt};

pub(crate) fn buffer(device: &gpu::Device, size: u64, usage: gpu::BufferUsages) -> gpu::Buffer {
    device.create_buffer(&gpu::BufferDescriptor {
        label: None,
        size,
        usage: usage | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

pub(crate) fn pipeline(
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

pub(crate) fn fighter_mesh(device: &gpu::Device) -> (gpu::Buffer, u32) {
    let vertices = mesh::fighter();
    let mesh = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("Delta"),
        contents: bytemuck::cast_slice(&vertices),
        usage: gpu::BufferUsages::VERTEX,
    });
    (mesh, vertices.len() as u32)
}

pub(crate) fn uniform_binding(
    device: &gpu::Device,
    pipeline: &gpu::RenderPipeline,
    binding: u32,
    size: u64,
) -> (gpu::Buffer, gpu::BindGroup) {
    let uniform = buffer(device, size, gpu::BufferUsages::UNIFORM);
    let group = device.create_bind_group(&gpu::BindGroupDescriptor {
        label: None,
        layout: &pipeline.get_bind_group_layout(0),
        entries: &[gpu::BindGroupEntry {
            binding,
            resource: uniform.as_entire_binding(),
        }],
    });
    (uniform, group)
}

pub(crate) async fn request_device(
    instance: &gpu::Instance,
    surface: &gpu::Surface<'_>,
) -> Result<(gpu::Adapter, gpu::Device, gpu::Queue), String> {
    let adapter = instance
        .request_adapter(&gpu::RequestAdapterOptions {
            compatible_surface: Some(surface),
            ..Default::default()
        })
        .await
        .ok_or("No compatible GPU adapter")?;
    let mut descriptor = gpu::DeviceDescriptor::default();
    if adapter.get_info().backend == gpu::Backend::Gl {
        descriptor.required_limits =
            gpu::Limits::downlevel_webgl2_defaults().using_resolution(adapter.limits());
    }
    let (device, queue) = adapter
        .request_device(&descriptor, None)
        .await
        .map_err(|e| e.to_string())?;
    Ok((adapter, device, queue))
}
