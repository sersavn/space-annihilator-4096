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

// Flight test instrument. Coordinates are metres in the XZ plane, north is -Z.
struct FlightView { screen: vec4f, pose: vec4f, velocity: vec4f }
@group(0) @binding(1) var<uniform> flight: FlightView;

fn crosshair(p: vec2f, width: f32) -> f32 {
    let q = abs(p);
    return 1. - smoothstep(width, 2.*width, max(min(q.x,q.y),max(q.x,q.y)-.22));
}

@fragment fn manual(@builtin(position) p:vec4f) -> @location(0) vec4f {
    let size = flight.screen.xy;
    let scale = min(size.x,size.y) * (1.+log2(flight.screen.z)*.55) / 52.;
    let delta = (p.xy-size*.5)/scale;
    let world = delta + flight.pose.xy;
    let px = 1./scale;
    let cell = abs(fract(world*.1+.5)-.5)*10.;
    let grid = 1.-smoothstep(0.,px,min(cell.x,cell.y));
    let stars = smoothstep(.997,1.,hash(floor(world*10.)));
    var color = vec3f(.002,.006,.014) + vec3f(.01,.037,.05)*grid + stars*.37;
    color += vec3f(.05,.23,.29)*crosshair(cell,px);
    let r = length(delta);
    let ring = 1.-smoothstep(0.,px,abs(r-6.));
    color += ring*vec3f(.02,.1,.14);
    let velocity = flight.velocity.xy;
    let course = velocity/max(.001,length(velocity));
    if (length(velocity)>.01 && dot(delta,course)>5. && dot(delta,course)<12.) {
        let offset=abs(dot(delta,vec2f(-course.y,course.x)));
        let head=abs(offset-(12.-r)*.6);
        if (offset<px || (r>10.8 && head<px)) { color=vec3f(.2,1.,.78); }
    }
    let s=flight.pose.z;
    let c=flight.pose.w;
    let local=vec2f(c*delta.x+s*delta.y,-s*delta.x+c*delta.y);
    let x=abs(local.x);
    let z=local.y;
    let braking=flight.screen.w<0.;
    let accent=select(vec3f(.12,.79,1.),vec3f(1.,.29,.07),braking);
    if (z< -4.4 && z> -5.4 && x<.56*(z+5.4)) { color=accent; }
    // Story Finch, top silhouette of the 15 half-metre rows.
    let widths=array<f32,15>(1.,1.5,2.,2.,2.,2.,2.5,2.5,2.5,2.5,2.5,2.5,2.,2.,1.5);
    if (z>=-3.75 && z<3.75 && x<widths[clamp(i32((z+3.75)*2.),0,14)]) {
        let panel=abs(fract(local*2.)-.5);
        color=mix(vec3f(.46,.55,.64),vec3f(.09,.14,.20),smoothstep(.43,.5,max(panel.x,panel.y)));
        if (x>2. || (x<1. && z< -1.5 && z> -3.)) {color=vec3f(.016,.075,.11);}
        if (x<.85 && z< -2.55 && z> -2.82) {color=accent;}
        if (x>1.1 && x<1.45 && z>-.7) {color=vec3f(.97,.41,.06);}
        if (abs(x-.85)<.52 && z>2.25) {color=vec3f(.04,.08,.12);}
        if (abs(x-.85)<.41 && z>3.35) {color=accent;}
    }
    if (flight.screen.w>0. && z>=3.75) {
        color+=accent*exp(-3.*abs(x-.85)-.8*(z-3.75))*2.;
    }
    return vec4f(color,1.);
}
