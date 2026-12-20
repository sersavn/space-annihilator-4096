struct View { projection: mat4x4<f32> }
@group(0) @binding(0) var<uniform> view: View;

@vertex fn sky_vertex(@builtin(vertex_index) id:u32) -> @builtin(position) vec4f {
    let corner = vec2f(f32((id << 1u) & 2u), f32(id & 2u));
    return vec4f(corner*2.-1.,1.,1.);
}

fn hash(cell:vec2f)->f32 {
    let p=fract(vec3f(cell.xyx)*vec3f(.1031,.1030,.0973));
    let q=p+dot(p,p.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}

@fragment fn sky(@builtin(position) p:vec4f) -> @location(0) vec4f {
    let star=hash(floor(p.xy));
    let dust=sin(p.x*.002+p.y*.004)*.5+.5;
    let light=smoothstep(.9988,1.,star);
    return vec4f(vec3f(.0015,.003,.009)+dust*vec3f(.002,.004,.009)+light*light*.55,1.);
}

struct Fragment {
    @builtin(position) clip:vec4f,
    @location(0) color:vec3f,
}

@vertex fn ship(@location(0) vertex:vec4f, @location(1) pose:vec4f) -> Fragment {
    let direction=1.-2.*pose.w;
    let local=vertex.xyz*vec3f(direction,1.,direction);
    let point=view.projection*vec4f(pose.xyz+local,1.);
    let paint=mix(vec3f(.055,.64,1.),vec3f(1.,.28,.065),pose.w);
    let hull=mix(paint,vec3f(.86,.93,1.),max(vertex.w-1.,0.));
    return Fragment(point,hull*vertex.w);
}

@fragment fn shade(in:Fragment) -> @location(0) vec4f {
    return vec4f(in.color,1.);
}
