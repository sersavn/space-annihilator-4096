use super::*;
fn model() -> Model {
    Model {
        mass: 4.,
        thrust: 1.,
        pivot: [0.5, 0.25, 0.25],
        cells: vec![([-1, 0, 0], 1.), ([1, 0, 0], 3.)],
        weight: 1,
    }
}
#[test]
fn negative_coordinates_gap_and_weighted_pivot_survive_conversion() {
    let d = model().build("voxel").unwrap();
    let voxels = d.shape.as_voxels().unwrap();
    let left = IVector::new(-1, 0, 0);
    assert!(!voxels.voxel_state(left).unwrap().is_empty());
    assert!(voxels.voxel_state(IVector::ZERO).unwrap().is_empty());
    assert_eq!(
        voxels.voxel_center(left) + d.offset,
        Vector::new(-0.75, 0., 0.)
    );
    assert_eq!(d.properties.mass(), 4.);
}
#[test]
fn adapter_rejects_inconsistent_catalogue() {
    let mut m = model();
    m.mass = 5.;
    assert!(m.build("box").is_err());
    m.mass = 4.;
    m.pivot[0] = 0.;
    assert!(m.build("voxel").is_err());
}

#[test]
fn pilot_can_ram_or_dodge_on_the_same_course() {
    let json =
        r#"[{"mass":4,"thrust":40,"pivot":[0.25,0.25,0.25],"cells":[[[0,0,0],4]],"weight":1}]"#;
    for side in [0., 1.] {
        let mut p = Pilot::new(json, "voxel", 16, 0, 4096).unwrap();
        assert_eq!(p.fleet_types(), vec![0; 16]);
        for _ in 0..390 {
            p.fly(0., side, 0., 0., 0.);
        }
        assert_eq!(p.telemetry()[3] > 0., side == 0.);
    }
}
