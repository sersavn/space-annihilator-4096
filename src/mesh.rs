// Simple symmetric delta-wing proxy, local nose along -Z. Dimensions in metres.
pub fn fighter() -> Vec<[f32; 4]> {
    let mut vertices = Vec::new();
    let mut face = |a: [f32; 3], b: [f32; 3], c: [f32; 3], light| {
        for [x, y, z] in [a, b, c] {
            vertices.push([x, y, z, light]);
        }
    };
    let nose = [0., 0., -155.];
    let ridge = [0., 42., 38.];
    let tail = [0., 0., 87.];
    for side in [-1., 1.] {
        let wing = [94. * side, 0., 97.];
        let root = [36. * side, 0., 64.];
        let bevel = [25. * side, 6., -21.];
        face(nose, ridge, bevel, 1. + side * 0.35);
        face(ridge, root, bevel, 0.48 + side * 0.17);
        face(ridge, root, tail, 0.17);
        face(wing, root, bevel, 0.85 + side * 0.15);
        face(
            [5. * side, 3., 85.],
            [29. * side, 3., 74.],
            [15. * side, 2., 140.],
            1.8,
        );
    }
    vertices
}
