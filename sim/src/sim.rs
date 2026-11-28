//! The simulation: state, fixed-step integration, phases, outcomes and scoring.
//!
//! One tick is 1 ms. Every 20 ticks is a 50 Hz control frame where player input is latched
//! and the flight software (guidance.rs) updates actuator commands, exactly as a step()
//! function in a real flight computer would. Physics in between is a classic fourth-order
//! Runge-Kutta step of the rigid body and the slosh modes, with actuators, engine states and
//! propellant advanced once per tick.

use crate::aero::{self, Aero, Flow};
use crate::atmosphere::{air, Air};
use crate::earth::Earth;
use crate::engines::{EngineState, Engines};
use crate::guidance::Guidance;
use crate::math::{acos, approach, cos, sin, Quat, Sym3, V3, DEG};
use crate::model;
use crate::replay::{Input, InputLog};
use crate::rng::{fnv1a, Rng};
use crate::tower::{self, Contact, Pose, Tower};
use crate::vehicle::{self, fin_layout, FinMount, MassProps, SloshMode, Structure, Tank, N_FINS, N_TANKS};
use crate::wind::{self, Turbulence, Wind};

pub const DT: f64 = 0.001;
pub const TICKS_PER_FRAME: u64 = 20;
pub const FRAME_DT: f64 = DT * TICKS_PER_FRAME as f64;
const FIN_RATE: f64 = model::FIN_RATE * DEG;
/// First-contact descent rate at which the arms buckle or the booster bounces (m/s).
pub const HARD_CONTACT_SPEED: f64 = 3.5;
/// Ocean divert aim point, east of the tower in the Gulf (m).
pub const DIVERT_OFFSET: f64 = 6_000.0;
pub const VERSION: u32 = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Condition {
    Calm = 0,
    Typical = 1,
    Bad = 2,
    Daily = 3,
    /// Flight 5's own morning, nominal engines: the validation run.
    Flight5 = 4,
}

impl Condition {
    pub fn from_u8(v: u8) -> Condition {
        match v {
            1 => Condition::Typical,
            2 => Condition::Bad,
            3 => Condition::Daily,
            4 => Condition::Flight5,
            _ => Condition::Calm,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Phase {
    Flip = 0,
    Boostback = 1,
    Coast = 2,
    Descent = 3,
    LandingBurn = 4,
    Final = 5,
    Caught = 6,
    Done = 7,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Outcome {
    Flying = 0,
    Caught = 1,
    OceanDivert = 2,
    FuelOut = 3,
    HardLanding = 4,
    TowerStrike = 5,
    Miss = 6,
    LossOfControl = 7,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum EventKind {
    Phase = 1,
    EngineNoLight = 2,
    CommitOpen = 3,
    Committed = 4,
    Divert = 5,
    Decision = 6,
    DecisionTaken = 7,
    RingJettison = 8,
    MachOne = 9,
    PinContact = 10,
    ArmsClosing = 11,
    Outcome = 12,
    FuelOut = 13,
    SensorDamage = 14,
    EnginesShutdown = 15,
    LandingBurn = 16,
    ThreeEngines = 17,
}

#[derive(Clone, Copy, Debug)]
pub struct Event {
    pub t: f64,
    pub kind: EventKind,
    pub a: f64,
    pub b: f64,
}

/// Why the commit call cannot be GO.
pub mod health {
    pub const ENGINES: u32 = 1;
    pub const FUEL: u32 = 2;
    pub const TOWER: u32 = 4;
    pub const HEAT: u32 = 8;
}

#[derive(Clone, Copy, Debug)]
pub struct Config {
    pub seed: u64,
    pub condition: Condition,
    pub assist: u8,
    pub tower_damaged: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct State {
    pub p: V3,
    pub v: V3,
    pub q: Quat,
    pub w: V3,
    pub sd: [[f64; 2]; N_TANKS],
    pub sv: [[f64; 2]; N_TANKS],
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Score {
    pub centering: f64,
    pub contact: f64,
    pub attitude: f64,
    pub fuel: f64,
    pub load: f64,
    pub base: f64,
    pub multiplier: f64,
    pub total: f64,
    /// Raw measurements behind the components.
    pub pin_offset: f64,
    pub contact_speed: f64,
    pub tilt_deg: f64,
    pub spin_dps: f64,
    pub hover_seconds: f64,
    pub peak_load: f64,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct ContactRecord {
    pub t: f64,
    pub vz: f64,
    pub v_lat: f64,
    pub pin_offset: f64,
    pub tilt: f64,
    pub spin: f64,
}

/// Everything the derivative needs that stays fixed across one tick.
struct Frozen<'a> {
    props: MassProps,
    modes: [SloshMode; N_TANKS],
    engines: &'a Engines,
    fins: &'a [FinMount; N_FINS],
    fin_deflection: [f64; N_FINS],
    rcs_torque: V3,
    ullage: bool,
    wind: V3,
    tower: &'a Tower,
    length: f64,
    mdot: f64,
    earth: Earth,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Diagnostics {
    pub aero: Aero,
    pub contact: Contact,
    /// Non-gravitational acceleration, body axes (m/s^2).
    pub specific_force: V3,
    pub angular_accel: V3,
    pub thrust: f64,
}

#[derive(Clone, Copy, Debug)]
struct Deriv {
    dp: V3,
    dv: V3,
    dq: Quat,
    dw: V3,
    dsd: [[f64; 2]; N_TANKS],
    dsv: [[f64; 2]; N_TANKS],
}

pub struct Sim {
    pub config: Config,
    pub t: f64,
    pub tick: u64,
    pub s: State,
    pub tanks: [Tank; N_TANKS],
    pub ring_attached: bool,
    structure: Structure,
    pub props: MassProps,
    pub modes: [SloshMode; N_TANKS],
    pub engines: Engines,
    pub fins: [FinMount; N_FINS],
    pub fin: [f64; N_FINS],
    pub fin_cmd: [f64; N_FINS],
    pub rcs_torque: V3,
    pub ullage: bool,
    pub wind: Wind,
    pub earth: Earth,
    pub tower: Tower,
    /// After boostback the centre 13 draw oxygen from the landing tank.
    pub feed_header: bool,
    /// 0 = propellant floating, 1 = settled on the tank floors.
    pub settle: f64,
    pub heat_peak: f64,
    pub heat_damage: bool,
    pub phase: Phase,
    pub outcome: Outcome,
    pub outcome_t: f64,
    pub diverted: bool,
    pub committed: bool,
    pub commit_open: bool,
    pub health: u32,
    pub fuel_out: bool,
    pub passed_arms: bool,
    pub contact_record: Option<ContactRecord>,
    pub shutdown_t: Option<f64>,
    pub hover_at_shutdown: f64,
    pub score: Option<Score>,
    pub diag: Diagnostics,
    pub g: Guidance,
    pub input: Input,
    pending: Input,
    pending_buttons: u8,
    pub log: InputLog,
    replay: Option<(InputLog, usize)>,
    pub events: Vec<Event>,
    pub nav_bias: V3,
    pub max_q: f64,
    supersonic: bool,
    pub frozen_physics: bool,
}

impl Sim {
    pub fn new(config: Config) -> Sim {
        let earth = Earth::default();
        let cond = config.condition;
        let seed = config.seed;
        let mut setup = Rng::stream(seed, 0x43_4F_4E_44);

        let (wind, engines) = match cond {
            Condition::Calm => (Wind::calm(), Engines::new(seed, 0.0, 0.0, 0.0)),
            Condition::Flight5 => (Wind::new(wind::flight_profile(5), Turbulence::None, seed), Engines::new(seed, 0.0, 0.0, 0.0)),
            Condition::Typical | Condition::Daily | Condition::Bad => {
                let bad = cond == Condition::Bad || (cond == Condition::Daily && setup.uniform() < 0.4);
                let kind = if bad { 2 } else { 1 };
                let choices: Vec<usize> = wind::profiles_of_kind(kind).collect();
                let profile = choices[setup.below(choices.len() as u64) as usize];
                let turb = if bad {
                    if setup.uniform() < 0.5 { Turbulence::Moderate } else { Turbulence::Severe }
                } else {
                    Turbulence::Light
                };
                let mut w = Wind::new(Some(profile), turb, seed);
                let mut e = if bad {
                    Engines::new(seed, model::ENGINE_SPREAD, model::BAD_DAY_WEAKNESS, model::RELIGHT_FAIL)
                } else {
                    Engines::new(seed, model::ENGINE_SPREAD, 0.0, model::RELIGHT_FAIL)
                };
                if bad {
                    // One engine fails to relight: either for boostback or for the landing burn.
                    let engine = 3 + setup.below(10) as usize;
                    let landing = setup.uniform() < 0.5;
                    let target = if landing && setup.uniform() < 0.5 { setup.below(3) as usize } else { engine };
                    let start = if target < 3 { 1 } else if landing { 2 } else { 1 };
                    e.scripted_failure = Some((target, start));
                    // A low-level gust front in the last two kilometres.
                    w.shear_altitude = setup.range(250.0, 1800.0);
                    w.shear_speed = setup.range(6.0, 12.0);
                    let a = setup.range(0.0, 2.0 * crate::math::PI);
                    w.shear_dir = V3::new(cos(a), sin(a), 0.0);
                }
                (w, e)
            }
        };

        let nav_bias = match cond {
            Condition::Calm | Condition::Flight5 => V3::ZERO,
            _ => V3::new(setup.gauss() * 1.2, setup.gauss() * 1.2, 0.0),
        };

        let s = Self::separation_state(&earth);
        let structure = Structure::new();
        let tanks = vehicle::tanks_at_separation();
        let (props, modes) = structure.props(&tanks, true, 5.0);
        let fins = fin_layout();
        let mut sim = Sim {
            config,
            t: model::SEP_TIME,
            tick: 0,
            s,
            tanks,
            ring_attached: true,
            structure,
            props,
            modes,
            engines,
            fins,
            fin: [0.0; N_FINS],
            fin_cmd: [0.0; N_FINS],
            rcs_torque: V3::ZERO,
            ullage: false,
            wind,
            earth,
            tower: Tower::new(config.tower_damaged),
            feed_header: false,
            settle: 1.0,
            heat_peak: 0.0,
            heat_damage: false,
            phase: Phase::Flip,
            outcome: Outcome::Flying,
            outcome_t: 0.0,
            diverted: false,
            committed: false,
            commit_open: false,
            health: 0,
            fuel_out: false,
            passed_arms: false,
            contact_record: None,
            shutdown_t: None,
            hover_at_shutdown: 0.0,
            score: None,
            diag: Diagnostics::default(),
            g: Guidance::new(),
            input: Input::default(),
            pending: Input::default(),
            pending_buttons: 0,
            log: InputLog::new(),
            replay: None,
            events: Vec::new(),
            nav_bias,
            max_q: 0.0,
            supersonic: true,
            frozen_physics: false,
        };
        // The centre three run through hot staging.
        for i in 0..3 {
            sim.engines.e[i].state = EngineState::Running;
            sim.engines.e[i].level = model::SEP_THROTTLE;
            sim.engines.e[i].throttle_cmd = model::SEP_THROTTLE;
        }
        sim.g.init(&sim.s);
        sim
    }

    /// Flight 5's booster state at stage separation, reconstructed from webcast telemetry.
    pub fn separation_state(earth: &Earth) -> State {
        let az = model::LAUNCH_AZIMUTH * DEG;
        let east = V3::new(sin(az), cos(az), 0.0);
        // Place the booster SEP_DOWNRANGE along the great circle and SEP_ALTITUDE above it.
        let theta = model::SEP_DOWNRANGE / model::EARTH_RADIUS;
        let r = model::EARTH_RADIUS + model::SEP_ALTITUDE;
        let centre_dir = V3::Z * cos(theta) + east * sin(theta);
        let p = centre_dir * r - V3::new(0.0, 0.0, model::EARTH_RADIUS);
        let up = centre_dir;
        let horiz = (east * cos(theta) - V3::Z * sin(theta)).normalized();
        let g = model::SEP_GAMMA * DEG;
        let v = horiz * (model::SEP_SPEED * cos(g)) + up * (model::SEP_SPEED * sin(g));
        // Pointing along the velocity, as through ascent; pin A toward north.
        let q = Quat::from_axes(v.normalized(), V3::Y);
        let _ = earth;
        State { p, v, q, w: V3::ZERO, sd: [[0.0; 2]; N_TANKS], sv: [[0.0; 2]; N_TANKS] }
    }

    pub fn start_replay(&mut self, log: InputLog) {
        self.replay = Some((log, 0));
    }

    pub fn set_input(&mut self, input: Input) {
        self.pending = Input { buttons: 0, ..input };
    }

    pub fn press(&mut self, buttons: u8) {
        self.pending_buttons |= buttons;
    }

    pub fn length(&self) -> f64 {
        if self.ring_attached { model::LENGTH } else { model::LENGTH - model::HSR_HEIGHT }
    }

    pub fn altitude(&self) -> f64 {
        self.earth.altitude(self.s.p)
    }

    pub fn air(&self) -> Air {
        air(self.altitude())
    }

    pub fn frame(&self) -> u64 {
        self.tick / TICKS_PER_FRAME
    }

    pub fn emit(&mut self, kind: EventKind, a: f64, b: f64) {
        self.events.push(Event { t: self.t, kind, a, b });
    }

    pub fn finished(&self) -> bool {
        self.phase == Phase::Done
    }

    /// Advances up to `n` ticks; stops early when the run finishes.
    pub fn run(&mut self, n: u64) {
        for _ in 0..n {
            if self.finished() {
                return;
            }
            self.step();
        }
    }

    pub fn step(&mut self) {
        if self.tick % TICKS_PER_FRAME == 0 {
            self.control_frame();
        }
        self.engines.step(DT);
        for k in 0..N_FINS {
            self.fin[k] = approach(self.fin[k], self.fin_cmd[k].clamp(-aero::FIN_MAX, aero::FIN_MAX), FIN_RATE * DT);
        }
        self.tower.step(DT);

        if !self.frozen_physics {
            let f_axial = self.diag.specific_force.z;
            let (props, modes) = self.structure.props(&self.tanks, self.ring_attached, f_axial);
            self.props = props;
            self.modes = modes;
            self.integrate();
            self.burn_propellant();
            let h = self.altitude();
            let airspeed = (self.s.v - self.wind.at(h)).norm();
            self.wind.step(h, airspeed, DT);
            self.update_settling();
            self.update_heating();
        }
        self.t += DT;
        self.tick += 1;
        self.check_outcomes();
    }

    fn control_frame(&mut self) {
        let frame = self.frame();
        let input = match &mut self.replay {
            Some((log, cursor)) => log.input_at(frame, cursor),
            None => {
                let i = Input { buttons: self.pending_buttons, ..self.pending };
                self.pending_buttons = 0;
                i
            }
        };
        if self.replay.is_none() {
            self.log.record(frame, input);
        }
        self.input = input;
        if self.outcome == Outcome::Flying || self.phase == Phase::Caught {
            self.guide(input);
        } else {
            self.fin_cmd = [0.0; N_FINS];
            self.rcs_torque = V3::ZERO;
        }
    }

    fn frozen(&self) -> Frozen<'_> {
        Frozen {
            props: self.props,
            modes: self.modes,
            engines: &self.engines,
            fins: &self.fins,
            fin_deflection: self.fin,
            rcs_torque: self.rcs_torque,
            ullage: self.ullage,
            wind: self.wind.at(self.altitude()),
            tower: &self.tower,
            length: self.length(),
            mdot: self.engines.total_mdot(),
            earth: self.earth,
        }
    }

    fn integrate(&mut self) {
        let fz = self.frozen();
        let s0 = self.s;
        let (k1, diag) = derivative(&fz, &s0);
        let s1 = add(&s0, &k1, DT * 0.5);
        let (k2, _) = derivative(&fz, &s1);
        let s2 = add(&s0, &k2, DT * 0.5);
        let (k3, _) = derivative(&fz, &s2);
        let s3 = add(&s0, &k3, DT);
        let (k4, _) = derivative(&fz, &s3);
        let mut s = s0;
        let w6 = DT / 6.0;
        s.p += (k1.dp + k2.dp * 2.0 + k3.dp * 2.0 + k4.dp) * w6;
        s.v += (k1.dv + k2.dv * 2.0 + k3.dv * 2.0 + k4.dv) * w6;
        s.w += (k1.dw + k2.dw * 2.0 + k3.dw * 2.0 + k4.dw) * w6;
        let dq = Quat::new(
            k1.dq.w + 2.0 * k2.dq.w + 2.0 * k3.dq.w + k4.dq.w,
            k1.dq.x + 2.0 * k2.dq.x + 2.0 * k3.dq.x + k4.dq.x,
            k1.dq.y + 2.0 * k2.dq.y + 2.0 * k3.dq.y + k4.dq.y,
            k1.dq.z + 2.0 * k2.dq.z + 2.0 * k3.dq.z + k4.dq.z,
        );
        s.q = s.q.add_scaled(dq, w6).normalized();
        for i in 0..N_TANKS {
            for c in 0..2 {
                s.sd[i][c] += (k1.dsd[i][c] + 2.0 * k2.dsd[i][c] + 2.0 * k3.dsd[i][c] + k4.dsd[i][c]) * w6;
                s.sv[i][c] += (k1.dsv[i][c] + 2.0 * k2.dsv[i][c] + 2.0 * k3.dsv[i][c] + k4.dsv[i][c]) * w6;
            }
            // The slosh mass cannot pass through the tank wall.
            let lim = self.tanks[i].radius * 0.7;
            let r = crate::math::sqrt(s.sd[i][0] * s.sd[i][0] + s.sd[i][1] * s.sd[i][1]);
            if r > lim {
                s.sd[i][0] *= lim / r;
                s.sd[i][1] *= lim / r;
                let n = [s.sd[i][0] / lim, s.sd[i][1] / lim];
                let vn = s.sv[i][0] * n[0] + s.sv[i][1] * n[1];
                if vn > 0.0 {
                    s.sv[i][0] -= vn * n[0];
                    s.sv[i][1] -= vn * n[1];
                }
            }
            self.tanks[i].slosh_d = s.sd[i];
            self.tanks[i].slosh_v = s.sv[i];
        }
        self.s = s;
        self.diag = diag;
        self.tower.load = diag.contact.load;
        self.tower.pin_contact = diag.contact.pin_contact;
        self.tower.seated = diag.contact.pin_contact;
        self.tower.hull_on_arm = diag.contact.hull_on_arm;
        for a in 0..2 {
            self.tower.peak_load[a] = self.tower.peak_load[a].max(diag.contact.load[a]);
        }
        self.max_q = self.max_q.max(diag.aero.q);
    }

    fn burn_propellant(&mut self) {
        let mdot = self.engines.total_mdot();
        if mdot <= 0.0 {
            return;
        }
        let mr = model::MIXTURE_RATIO;
        let lox = mdot * DT * mr / (1.0 + mr);
        let ch4 = mdot * DT / (1.0 + mr);
        let lox_tank = if self.feed_header { vehicle::HEADER_LOX } else { vehicle::MAIN_LOX };
        let starved = self.tanks[lox_tank].mass < lox || self.tanks[vehicle::MAIN_CH4].mass < ch4;
        self.tanks[lox_tank].mass = (self.tanks[lox_tank].mass - lox).max(0.0);
        self.tanks[vehicle::MAIN_CH4].mass = (self.tanks[vehicle::MAIN_CH4].mass - ch4).max(0.0);
        if starved {
            // Every engine on this feed flames out, every time it runs dry.
            self.engines.starve();
            if !self.fuel_out {
                self.fuel_out = true;
                self.emit(EventKind::FuelOut, lox_tank as f64, 0.0);
            }
        }
    }

    fn update_settling(&mut self) {
        let f = self.diag.specific_force.z;
        // Only the tanks feeding the engines matter for a relight.
        let feeding = if self.feed_header { [vehicle::HEADER_LOX, vehicle::MAIN_CH4] } else { [vehicle::MAIN_LOX, vehicle::MAIN_CH4] };
        let mut slosh: f64 = 0.0;
        for i in feeding {
            let t = &self.tanks[i];
            if t.mass < 2_000.0 {
                continue;
            }
            let r = crate::math::sqrt(t.slosh_d[0] * t.slosh_d[0] + t.slosh_d[1] * t.slosh_d[1]);
            slosh = slosh.max(r / t.radius);
        }
        if f > model::SETTLE_ACCEL {
            self.settle = (self.settle + DT * (f / model::SETTLE_ACCEL).min(20.0) / model::SETTLE_TIME).min(1.0);
        } else if f < model::SETTLE_ACCEL * 0.2 {
            self.settle = (self.settle - DT / 25.0).max(0.0);
        }
        if slosh > 0.45 {
            self.settle = self.settle.min(1.0 - (slosh - 0.45) * 1.5);
        }
    }

    fn update_heating(&mut self) {
        let q = self.diag.aero.heat_flux;
        self.heat_peak = self.heat_peak.max(q);
        if q > model::HEAT_DAMAGE_FLUX && !self.heat_damage {
            self.heat_damage = true;
            // A scorched engine bay makes relights less reliable.
            self.engines.base_fail = (self.engines.base_fail + 0.15).min(0.9);
        }
        let mach = self.diag.aero.mach;
        if self.supersonic && mach < 1.0 && self.diag.aero.q > 100.0 {
            self.supersonic = false;
            self.emit(EventKind::MachOne, self.altitude(), 0.0);
        }
    }

    /// True when the tanks feeding the engines right now hold too little to light them.
    pub fn feed_empty(&self) -> bool {
        let lox = if self.feed_header { vehicle::HEADER_LOX } else { vehicle::MAIN_LOX };
        self.tanks[lox].mass < 50.0 || self.tanks[vehicle::MAIN_CH4].mass < 15.0
    }

    /// Extra relight failure chance from unsettled propellant and heat damage.
    pub fn relight_penalty(&self) -> f64 {
        (1.0 - self.settle) * model::UNSETTLED_FAIL
    }

    pub fn tilt(&self) -> f64 {
        acos(self.s.q.axis_z().dot(self.earth.up(self.s.p)))
    }

    /// World positions of the two catch pins.
    pub fn pin_world(&self) -> [V3; 2] {
        let pins = vehicle::pin_points();
        let cg = self.props.cg;
        [self.s.p + self.s.q.rotate(pins[0] - cg), self.s.p + self.s.q.rotate(pins[1] - cg)]
    }

    /// Horizontal distance of each pin from its arm's rail centre line at the catch station.
    pub fn pin_offsets(&self) -> [f64; 2] {
        let pins = self.pin_world();
        let mut out = [0.0; 2];
        for (i, p) in pins.iter().enumerate() {
            let (hinge, dir, out_dir) = self.tower.arm_frame(i);
            let rel = *p - hinge;
            let station = -tower::TOWER_FACE_X;
            let along = rel.dot(dir) - station;
            let across = rel.dot(out_dir);
            out[i] = crate::math::sqrt(along * along + across * across);
        }
        out
    }

    fn set_outcome(&mut self, o: Outcome) {
        if self.outcome != Outcome::Flying {
            return;
        }
        self.outcome = o;
        self.outcome_t = self.t;
        self.emit(EventKind::Outcome, o as u8 as f64, 0.0);
        if matches!(o, Outcome::TowerStrike | Outcome::LossOfControl | Outcome::HardLanding) || (o != Outcome::Caught && o != Outcome::OceanDivert) {
            // Destroyed: hold the wreck where it is and let the renderer take over.
            if o != Outcome::HardLanding {
                self.frozen_physics = true;
            }
            self.engines.starve();
        }
    }

    fn check_outcomes(&mut self) {
        if self.phase == Phase::Done {
            return;
        }
        if self.outcome != Outcome::Flying {
            let linger = match self.outcome {
                Outcome::Caught => 4.0,
                Outcome::OceanDivert => 6.0,
                Outcome::HardLanding => 5.0,
                _ => 3.0,
            };
            if self.t - self.outcome_t > linger {
                self.phase = Phase::Done;
            }
            if self.outcome == Outcome::HardLanding && self.diag.contact.on_ground {
                self.frozen_physics = true;
            }
            return;
        }
        let c = self.diag.contact;
        let h = self.altitude();

        // Catch pins dropping below the rails without being caught.
        let pins = self.pin_world();
        let rail = self.tower.rail_z;
        if pins[0].z < rail - 2.0 && pins[1].z < rail - 2.0 && !(c.pin_contact[0] || c.pin_contact[1]) && self.s.p.hnorm() < 60.0 {
            self.passed_arms = true;
        }

        if c.strike_speed > 0.0 && (c.strike_speed > 0.8 || c.strike_depth > 0.25) {
            let mount = self.s.p.hnorm() < model::MOUNT_RADIUS + 6.0 && pins[0].z < rail;
            self.set_outcome(if mount && self.passed_arms { Outcome::Miss } else { Outcome::TowerStrike });
            return;
        }

        // First pin contact: record what the scoring uses.
        if (c.pin_contact[0] || c.pin_contact[1]) && self.contact_record.is_none() {
            let offsets = self.pin_offsets();
            let vz = self.s.v.z;
            self.contact_record = Some(ContactRecord {
                t: self.t,
                vz,
                v_lat: self.s.v.hnorm(),
                pin_offset: (offsets[0] + offsets[1]) * 0.5,
                tilt: self.tilt(),
                spin: self.s.w.norm(),
            });
            self.emit(EventKind::PinContact, -vz, (offsets[0] + offsets[1]) * 0.5);
            if -vz > HARD_CONTACT_SPEED {
                self.set_outcome(Outcome::HardLanding);
                return;
            }
        }
        let load = self.tower.load[0].max(self.tower.load[1]);
        if load > model::ARM_SENSOR_LOAD && !self.tower.sensor_damaged {
            self.tower.sensor_damaged = true;
            self.emit(EventKind::SensorDamage, load, 0.0);
        }
        if load > model::ARM_LOAD_LIMIT {
            self.set_outcome(Outcome::HardLanding);
            return;
        }

        if c.on_ground && (c.ground_speed > 3.0 || h < -2.0) || (c.on_ground && self.s.v.norm() < 0.5) {
            let o = if self.diverted {
                Outcome::OceanDivert
            } else if self.fuel_out {
                Outcome::FuelOut
            } else if self.g.lost_control {
                Outcome::LossOfControl
            } else {
                Outcome::Miss
            };
            self.set_outcome(o);
            return;
        }

        // Breakup or tumbling. Aerodynamic bending scales with dynamic pressure times angle of
        // attack; a lit plume shields the base, so only unpowered flight is held to it.
        let a = self.diag.aero;
        let rate = self.s.w.norm();
        let q_alpha = a.q / 1000.0 * a.alpha.min(crate::math::PI - a.alpha) / DEG / a.blockage;
        let breakup = q_alpha > model::QALPHA_LIMIT;
        let tumbling = rate > 45.0 * DEG;
        if breakup || rate > 30.0 * DEG || (h < 3000.0 && self.tilt() > 60.0 * DEG && !self.diverted) {
            self.g.lost_control = true;
        }
        if breakup || tumbling {
            self.set_outcome(if self.fuel_out { Outcome::FuelOut } else { Outcome::LossOfControl });
            return;
        }

        // Settled on the arms with engines off.
        if self.phase == Phase::Caught && c.pin_contact[0] && c.pin_contact[1] && self.s.v.norm() < 0.3 && self.s.w.norm() < 0.6 * DEG {
            if let Some(t0) = self.shutdown_t {
                if self.t - t0 > 2.0 {
                    self.compute_score();
                    self.set_outcome(Outcome::Caught);
                }
            }
        }
        if self.t - model::SEP_TIME > 600.0 {
            self.set_outcome(Outcome::Miss);
        }
    }

    pub fn compute_score(&mut self) {
        let Some(c) = self.contact_record else { return };
        let peak = self.tower.peak_load[0].max(self.tower.peak_load[1]);
        let static_load = self.props.mass * 9.79 * 0.5;
        let clamp01 = |x: f64| x.clamp(0.0, 1.0);
        let centering = clamp01(1.0 - c.pin_offset / 2.5);
        let contact = clamp01(1.0 - (-c.vz).max(0.0) / HARD_CONTACT_SPEED) * 0.75 + clamp01(1.0 - c.v_lat / 1.5) * 0.25;
        let tilt_deg = c.tilt / DEG;
        let spin_dps = c.spin / DEG;
        let attitude = clamp01(1.0 - tilt_deg / 4.0) * 0.7 + clamp01(1.0 - spin_dps / 2.0) * 0.3;
        let fuel = clamp01(self.hover_at_shutdown / 12.0);
        let load = clamp01(1.0 - (peak - static_load).max(0.0) / (model::ARM_LOAD_LIMIT - static_load));
        let base = 1000.0 * (3.0 * centering + 3.0 * contact + 2.0 * attitude + 2.0 * fuel + 1.0 * load) / 11.0;
        let multiplier = match self.config.assist {
            0 => 1.0,
            1 => 1.5,
            _ => 2.0,
        };
        self.score = Some(Score {
            centering,
            contact,
            attitude,
            fuel,
            load,
            base,
            multiplier,
            total: (base * multiplier).round(),
            pin_offset: c.pin_offset,
            contact_speed: -c.vz,
            tilt_deg,
            spin_dps,
            hover_seconds: self.hover_at_shutdown,
            peak_load: peak,
        });
    }

    /// A hash of the full state, for determinism checks across builds.
    pub fn hash(&self) -> u64 {
        let mut bytes = Vec::with_capacity(256);
        let mut put = |x: f64| bytes.extend_from_slice(&x.to_bits().to_le_bytes());
        put(self.t);
        for v in [self.s.p, self.s.v, self.s.w] {
            put(v.x);
            put(v.y);
            put(v.z);
        }
        put(self.s.q.w);
        put(self.s.q.x);
        put(self.s.q.y);
        put(self.s.q.z);
        for t in &self.tanks {
            put(t.mass);
            put(t.slosh_d[0]);
            put(t.slosh_d[1]);
        }
        for e in &self.engines.e {
            put(e.level);
            put(e.gimbal[0]);
            put(e.gimbal[1]);
        }
        put(self.outcome as u8 as f64);
        fnv1a(&bytes)
    }

    /// Hover time the remaining landing propellant buys on three engines (s).
    pub fn hover_seconds(&self) -> f64 {
        let weight = self.props.mass * self.earth.surface_gravity();
        let p = self.air().pressure;
        let per_engine = weight / 3.0;
        // Throttle at which three engines hold the booster still, or the floor if lower.
        let level = ((per_engine + p * crate::engines::A_EXIT) / crate::engines::T_VAC).clamp(model::THROTTLE_MIN, 1.0);
        let mdot = 3.0 * level * crate::engines::MDOT_FULL;
        let mr = model::MIXTURE_RATIO;
        let lox_tank = if self.feed_header { vehicle::HEADER_LOX } else { vehicle::MAIN_LOX };
        let lox_t = self.tanks[lox_tank].mass / (mdot * mr / (1.0 + mr));
        let ch4_t = self.tanks[vehicle::MAIN_CH4].mass / (mdot / (1.0 + mr));
        lox_t.min(ch4_t)
    }

    /// Thrust-to-weight of three engines at minimum throttle here; above 1 means no hover.
    pub fn min_twr_three(&self) -> f64 {
        let weight = self.props.mass * self.earth.surface_gravity();
        let p = self.air().pressure;
        let t = 3.0 * (model::THROTTLE_MIN * crate::engines::T_VAC - p * crate::engines::A_EXIT);
        t / weight
    }

    pub fn inertia(&self) -> Sym3 {
        self.props.inertia
    }
}

fn add(s: &State, d: &Deriv, h: f64) -> State {
    let mut o = *s;
    o.p += d.dp * h;
    o.v += d.dv * h;
    o.q = s.q.add_scaled(d.dq, h).normalized();
    o.w += d.dw * h;
    for i in 0..N_TANKS {
        for c in 0..2 {
            o.sd[i][c] += d.dsd[i][c] * h;
            o.sv[i][c] += d.dsv[i][c] * h;
        }
    }
    o
}

fn derivative(fz: &Frozen, s: &State) -> (Deriv, Diagnostics) {
    let props = fz.props;
    let cg = props.cg;
    let h = fz.earth.altitude(s.p);
    let a = air(h);
    let v_air_world = s.v - fz.wind;
    let v_air = s.q.rotate_inv(v_air_world);

    let mut force = V3::ZERO;
    let mut torque = V3::ZERO;
    let mut thrust_total = 0.0;
    for e in fz.engines.e.iter() {
        if !e.lit() {
            continue;
        }
        let t = e.thrust(a.pressure);
        if t <= 0.0 {
            continue;
        }
        let f = e.direction() * t;
        force += f;
        torque += (e.pivot() - cg).cross(f);
        thrust_total += t;
    }
    // Jet damping: exhaust leaving the nozzles carries away angular momentum.
    let lever = cg.z;
    torque += V3::new(s.w.x, s.w.y, 0.0) * (-fz.mdot * lever * lever);

    let aero = aero::evaluate(&Flow {
        v_air,
        omega: s.w,
        cg,
        air: &a,
        length: fz.length,
        fins: fz.fins,
        fin_deflection: &fz.fin_deflection,
        thrust: thrust_total,
    });
    force += aero.force;
    torque += aero.torque;
    torque += fz.rcs_torque;
    if fz.ullage {
        force.z += 2.0 * model::RCS_THRUST;
    }

    let pose = Pose { p: s.p, v: s.v, q: s.q, w: s.w, cg, mass: props.mass, length: fz.length };
    let contact = tower::contacts(fz.tower, &fz.earth, &pose);
    torque += contact.torque;

    // Slosh reaction: the springs holding each slosh mass push back on the tank walls.
    let mut slosh_force = [[0.0; 2]; N_TANKS];
    for i in 0..N_TANKS {
        let m = fz.modes[i];
        if m.mass <= 0.0 {
            continue;
        }
        let k = m.mass * m.omega * m.omega;
        let c = 2.0 * model::SLOSH_DAMPING * m.mass * m.omega;
        let fx = k * s.sd[i][0] + c * s.sv[i][0];
        let fy = k * s.sd[i][1] + c * s.sv[i][1];
        slosh_force[i] = [fx, fy];
        let r = V3::new(0.0, 0.0, m.z) - cg;
        torque += r.cross(V3::new(fx, fy, 0.0));
    }

    let total_mass = props.mass;
    let force_world = s.q.rotate(force) + contact.force;
    let dv = force_world / total_mass + fz.earth.acceleration(s.p, s.v);
    let iw = props.inertia.mul(s.w);
    let dw = props.inv_inertia.mul(torque - s.w.cross(iw));
    // Attitude is relative to the rotating pad frame, so the Earth's rotation is removed.
    let omega_earth_body = s.q.rotate_inv(fz.earth.omega);
    let dq = s.q.derivative(s.w - omega_earth_body);

    let specific = force / total_mass + s.q.rotate_inv(contact.force) / total_mass;
    let mut dsd = [[0.0; 2]; N_TANKS];
    let mut dsv = [[0.0; 2]; N_TANKS];
    for i in 0..N_TANKS {
        let m = fz.modes[i];
        if m.mass <= 0.0 {
            continue;
        }
        let r = V3::new(0.0, 0.0, m.z) - cg;
        let att = specific + dw.cross(r) + s.w.cross(s.w.cross(r));
        let k_over_m = m.omega * m.omega;
        let c_over_m = 2.0 * model::SLOSH_DAMPING * m.omega;
        dsd[i] = s.sv[i];
        dsv[i] = [
            -k_over_m * s.sd[i][0] - c_over_m * s.sv[i][0] - att.x,
            -k_over_m * s.sd[i][1] - c_over_m * s.sv[i][1] - att.y,
        ];
        let _ = slosh_force[i];
    }

    (
        Deriv { dp: s.v, dv, dq, dw, dsd, dsv },
        Diagnostics { aero, contact, specific_force: specific, angular_accel: dw, thrust: thrust_total },
    )
}
