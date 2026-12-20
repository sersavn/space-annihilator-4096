//! Station authority. The pilot can remain in command while the captain is away.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Authority {
    Captain,
    Pilot,
    Unattended,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Crew {
    seated: bool,
    pilot: Option<Pilot>,
    delegated: bool,
}

impl Crew {
    pub fn new(pilot_ready: bool) -> Self {
        Self {
            seated: true,
            pilot: pilot_ready.then_some(Pilot {
                hp: 100,
                panicking: false,
            }),
            delegated: false,
        }
    }

    pub fn seated(&self) -> bool {
        self.seated
    }

    pub fn authority(&self) -> Authority {
        if self.delegated {
            Authority::Pilot
        } else if self.seated {
            Authority::Captain
        } else {
            Authority::Unattended
        }
    }

    pub fn toggle_seat(&mut self) {
        self.seated = !self.seated;
    }

    pub fn delegate(&mut self, enabled: bool) {
        if self.seated && (!enabled || self.pilot.is_some()) {
            self.delegated = enabled;
        }
    }

    pub fn update_pilot(&mut self, pilot: Option<Pilot>) {
        self.pilot = pilot.filter(|p| p.hp > 0);
        if self.pilot.is_none() {
            self.delegated = false;
        }
    }

    pub fn pilot_factor(&self) -> f64 {
        match self.pilot {
            Some(p) if p.panicking || p.hp < 65 => 0.6,
            Some(_) => 1.,
            None => 0.,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pilot {
    pub hp: u8,
    pub panicking: bool,
}

#[test]
fn pilot_power_depends_on_readiness_and_health() {
    let mut crew = Crew::new(false);
    crew.delegate(true);
    assert_eq!(crew.authority(), Authority::Captain);
    for (hp, panicking, expected) in [
        (0, false, 0.),
        (64, false, 0.6),
        (65, false, 1.),
        (100, true, 0.6),
    ] {
        crew.update_pilot(Some(Pilot { hp, panicking }));
        assert_eq!(crew.pilot_factor(), expected);
    }
}
