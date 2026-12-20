use crate::{
    sortie::Sortie,
    world3d::{pilot_command, Blueprint, Controller, World3d},
};
use space_core::coordinates::WorldPosition;
use Controller::{Ai, Player};

fn design() -> Blueprint {
    Blueprint::new(2., 6., &[[0.; 3]], 0).unwrap()
}

#[test]
fn despawn_preserves_identity_and_rejects_stale_batches() {
    let mut w = World3d::default();
    let kind = w.register(design());
    let a = w.spawn(kind, Default::default()).unwrap();
    let b = w.spawn(kind, Default::default()).unwrap();
    let c = w.spawn(kind, WorldPosition([7., 1., 0.].into())).unwrap();
    let crew = w.add_player();
    let pilot = w.board(crew, c, None).unwrap();
    let old = w
        .snapshot()
        .iter()
        .map(|s| s.order(s.controller, pilot_command(1, 0, 0)))
        .collect::<Vec<_>>();

    assert!(w.despawn(b));
    assert!(!w.despawn(b));
    assert!(w.interior(c).unwrap().place(pilot).is_some());
    assert_eq!(w.interior(c).unwrap().ship(), c);
    assert!(w.ship(b).is_none());
    assert!(w.steer(old[1], 1., 0.).is_err());
    assert_eq!(w.ship(c).unwrap().pose.centre.0.x, 7.);
    let d = w.spawn(kind, Default::default()).unwrap();
    assert_ne!(b, d);
    assert!(w.step(&old).is_err());
    assert!(w.step(&old[..2]).is_err());
    assert_eq!(w.tick(), 0);
    assert_eq!(w.ship(a).unwrap().target, 0.);
    let last = w.ship(d).unwrap().order(Ai, Default::default());
    w.step(&[old[0], old[2], last]).unwrap();
    assert!(w.ship(c).unwrap().target > 0.);
    assert_eq!(w.ship(d).unwrap().target, 0.);
}

#[test]
fn player_and_ai_match_hangar_and_transfer_control() {
    let mut trial = Sortie::launch(2., 6.).unwrap();
    let mut w = World3d::default();
    let kind = w.register(design());
    let a = w.spawn(kind, Default::default()).unwrap();
    let b = w.spawn(kind, Default::default()).unwrap();
    let player = w.add_player();
    w.board(player, a, Some(w.interior(a).unwrap().helm()))
        .unwrap();
    let start = *w.ship(a).unwrap();
    let bytes = w.storage_bytes();
    let input = pilot_command(1, -1, 1);
    let orders = [
        start.order(Player(player), input),
        w.ship(b).unwrap().order(Ai, input),
    ];
    trial.steer(0.4, -0.2);
    trial.advance(1., 1, -1, 1);
    assert!(w
        .steer(w.ship(b).unwrap().order(Player(player), input), 1., 0.)
        .is_err());
    w.steer(orders[0], 0.4, -0.2).unwrap();
    w.steer(orders[1], 0.4, -0.2).unwrap();
    for _ in 0..w.ticks_due(1.) {
        w.step(&orders).unwrap()
    }
    assert_eq!(trial.world().tick(), w.tick());
    assert_eq!(start.pose.centre, Default::default());
    for s in w.snapshot() {
        assert_eq!(s.pose.centre, trial.pose().centre);
        assert_eq!(s.pose.velocity, trial.pose().velocity);
        assert_eq!(s.pose.attitude, trial.pose().attitude);
    }
    assert!(w.leave(player));
    assert!(w.step(&orders).is_err());
    assert_eq!(w.tick(), 60);
    assert_eq!(w.storage_bytes(), bytes);
    w.step(&[w.ship(a).unwrap().order(Ai, Default::default()), orders[1]])
        .unwrap();
    assert_eq!(w.ship(a).unwrap().target, trial.target());
}

#[test]
fn one_blueprint_has_independent_doors_and_seat_occupancy() {
    let mut w = World3d::default();
    let kind = w.register(design());
    let a = w.spawn(kind, Default::default()).unwrap();
    let b = w.spawn(kind, Default::default()).unwrap();

    assert!(w.load_deck(kind, &[1.]).is_err());
    let cells = [0., -0.25, 0., 0., 0., 0.25, 1., 1.];
    w.load_deck(kind, &cells).unwrap();
    assert!(w.load_deck(kind, &cells).is_err());
    let one = w.add_player();
    let two = w.add_player();
    let helm = Some(w.interior(a).unwrap().helm());
    let pilot = w.board(one, a, helm).unwrap();
    assert!(w.board(two, a, helm).is_none());
    let seats = w.interior_mut(a).unwrap();
    let at = seats.anchor(pilot).unwrap();
    seats.deck_mut().unwrap().toggle(at);
    assert_eq!(seats.deck().unwrap().mask(), 1);

    let other = w.interior(b).unwrap();
    assert_eq!(other.deck().unwrap().mask(), 0);
    assert_eq!(other.place(pilot), None);
    assert_eq!(other.ship(), b);
    assert!(w.despawn(b));
    let c = w.spawn(kind, Default::default()).unwrap();
    assert_eq!(w.interior(c).unwrap().deck().unwrap().mask(), 0);
    assert!(w.interior(b).is_none());
}

#[test]
fn two_pilots_share_one_clock() {
    let mut w = World3d::default();
    let kind = w.register(design());
    let a = w.spawn(kind, Default::default()).unwrap();
    let b = w.spawn(kind, Default::default()).unwrap();
    let one = w.add_player();
    let two = w.add_player();
    let helm = Some(w.interior(a).unwrap().helm());
    w.board(one, a, helm).unwrap();
    assert!(w.board(one, b, helm).is_none());
    w.board(two, b, helm).unwrap();
    let burn = pilot_command(1, 0, 0);
    let first = w.ship(a).unwrap().order(Player(one), burn);
    let wrong = w.ship(b).unwrap().order(Player(one), burn);
    assert!(w.steer(wrong, 0.2, 0.).is_err());
    assert!(w.step(&[first, wrong]).is_err());
    assert_eq!(w.tick(), 0);
    let second = w
        .ship(b)
        .unwrap()
        .order(Player(two), pilot_command(0, 0, 1));
    w.step(&[first, second]).unwrap();
    assert_eq!(w.tick(), 1);
    assert!(w.ship(a).unwrap().target > 0.);
    assert_eq!(w.ship(b).unwrap().target, 0.);
    assert_ne!(
        w.ship(a).unwrap().pose.attitude,
        w.ship(b).unwrap().pose.attitude
    );
    assert!(w.despawn(a));
    assert!(w.participant(one).is_none());
    assert_eq!(w.participant(two).unwrap().ship, b);
    w.board(one, b, None).unwrap();
    w.step(&[second]).unwrap();
}

#[test]
fn shared_ship_has_independent_crew_and_exclusive_helm() {
    let mut w = World3d::default();
    let kind = w.register(design());
    let a = w.spawn(kind, Default::default()).unwrap();
    let one = w.add_player();
    let two = w.add_player();
    let helm = w.interior(a).unwrap().helm();
    let pilot = w.board(one, a, Some(helm)).unwrap();
    w.load_deck(kind, &[0., -0.25, 0., 0.]).unwrap();
    let guest = w.board(two, a, None).unwrap();
    assert_ne!(pilot, guest);
    assert!(!w.sit(two, helm));
    let old = w
        .ship(a)
        .unwrap()
        .order(Player(one), pilot_command(1, 0, 0));
    w.look(two, 0.8, 0.2);
    assert_ne!(
        w.participant(one).unwrap().gaze.facing(),
        w.participant(two).unwrap().gaze.facing()
    );
    assert!(w.walk(two, 1, 0));
    assert!(!w.walk(one, 1, 0));
    let wrong = w.ship(a).unwrap().order(Player(two), old.motion);
    assert!(w.step(&[wrong]).is_err());
    assert_eq!(
        w.interior(a).unwrap().anchor(guest).unwrap(),
        w.interior(a).unwrap().anchor(pilot).unwrap()
    );
    w.step(&[old]).unwrap();
    let room = w.interior(a).unwrap();
    assert_ne!(room.anchor(guest), room.anchor(pilot));
    let speed = w.ship(a).unwrap().pose.velocity;
    assert!(w.stand(one));
    let coast = w.ship(a).unwrap().order(Controller::Coasting, old.motion);
    w.step(&[coast]).unwrap();
    assert_eq!(speed, w.ship(a).unwrap().pose.velocity);
    assert!(w.sit(two, helm));
    assert!(!w.sit(one, helm));
    assert!(w.steer(old, 1., 0.).is_err());
    w.step(&[w.ship(a).unwrap().order(Player(two), old.motion)])
        .unwrap();
    assert!(w.leave(two));
    assert!(w.sit(one, helm));
    assert!(w.step(&[old]).is_err());
    assert!(w.steer(old, 1., 0.).is_err());
    assert_eq!(w.ship(a).unwrap().controller, Player(one));
}

#[test]
fn intact_hulls_are_shared_and_bound_only_before_flight() {
    let mut world = World3d::default();
    let design = world.register(design());
    let a = world.spawn(design, Default::default()).unwrap();
    let b = world
        .spawn(design, WorldPosition([12., 0., 0.].into()))
        .unwrap();
    let pivot = [0.25; 3];
    let parts = [0., 0., 0., 3., -1., 2., 0., 0., 4., 0.];
    let bytes = world.storage_bytes();
    assert!(world.load_hull(design, &parts[..9], &pivot).is_err());
    assert!(world.load_hull(design, &[0.5; 5], &pivot).is_err());
    assert!(world.load_hull(design, &parts, &[0.; 2]).is_err());
    assert_eq!(world.storage_bytes(), bytes);
    assert_eq!(world.load_hull(design, &parts, &pivot).unwrap(), 2);
    assert!(world.load_hull(design, &parts, &pivot).is_err());
    let lookup = |id| {
        world
            .blueprint(world.ship(id).unwrap().blueprint)
            .unwrap()
            .hull()
            .unwrap()
    };
    assert!(std::ptr::eq(lookup(a), lookup(b)));
    assert!(lookup(a).occupied([0; 3]));
    assert!(lookup(a).occupied([2, 0, 0]));
    assert!(!lookup(a).occupied([1, 0, 0]));
    let bounds = |id| {
        let pose = world.ship(id).unwrap().pose;
        lookup(id).world_bounds(pose.centre, pose.attitude)
    };
    assert!(!bounds(a).overlaps(bounds(b)));
    assert!(world.storage_bytes() > bytes);
    let orders = world
        .snapshot()
        .iter()
        .map(|s| s.order(Ai, Default::default()))
        .collect::<Vec<_>>();
    world.step(&orders).unwrap();
    let fresh = world.register(Blueprint::new(2., 6., &[[0.; 3]], 0).unwrap());
    assert!(world.load_hull(fresh, &parts, &pivot).is_err());
}

#[test]
fn rotated_hull_across_world_seam_uses_the_nearest_image() {
    let mut w = World3d::periodic(Default::default(), 100.);
    let kind = w.register(design());
    let centre = WorldPosition([0., 0., 49.75].into());
    let id = w
        .spawn_moving(
            kind,
            centre,
            Default::default(),
            std::f64::consts::FRAC_PI_2,
        )
        .unwrap();
    assert_eq!(w.hull_at(id, centre), None);
    w.load_hull(
        kind,
        &[-2., 0., 0., 0., -1., 2., 0., 0., 0., -1.],
        &[0.25; 3],
    )
    .unwrap();
    assert_eq!(w.hull_at(id, centre), Some(false));
    assert_eq!(
        w.hull_at(id, WorldPosition([0., 0., -49.25].into())),
        Some(true)
    );
    assert_eq!(
        w.hull_at(id, WorldPosition([1., 0., 49.75].into())),
        Some(false)
    );
    w.despawn(id);
    assert_eq!(w.hull_at(id, centre), None);
}
