//! Flight software: guidance, the assist levels and control allocation.
//!
//! Runs once per 50 Hz control frame. Level 0 flies everything; level 1 hands the player the
//! throttle, the engine switches and the aim point; level 2 adds pitch and yaw, with only rate
//! damping underneath. Roll alignment of the catch pins, propellant settling and arm closing
//! stay automatic at every level, as they do on the real vehicle.

use crate::aero::{self, Flow, FIN_AREA};
use crate::atmosphere::air;
use crate::engines::{EngineState, T_VAC};
use crate::math::{sqrt, Quat, V3, DEG};
use crate::model;
use crate::predict::{self, Point};
use crate::replay::{button, Input};
use crate::sim::{health, EventKind, Phase, Sim, DIVERT_OFFSET, FRAME_DT};
use crate::vehicle::{self, N_FINS, RADIUS};

const FLIP_RATE: f64 = 24.0 * DEG;
const L2_RATE: f64 = 8.0 * DEG;
const RCS_LEVER_TOP: f64 = 68.0;
/// Tilt limit on 13 engines, where the translation toward the tower happens.
const LANDING_TILT: f64 = 25.0 * DEG;
/// Seconds before the 13-to-3 switch by which the sideways approach should be finished, so
/// the booster can stand upright and still before ten engines shut down.
const LANDING_SETTLE: f64 = 2.5;
/// Tilt rate on 13 engines, which limits how fast the sideways braking can taper off.
const LANDING_RATE: f64 = 12.0 * DEG;
/// Seconds to stand upright over the arms before the switch to three engines.
const UPRIGHT_TIME: f64 = 1.0;
/// Seconds before the switch by which the booster stands upright regardless.
const UPRIGHT_LEAD: f64 = 1.2;

#[derive(Clone, Debug)]
pub struct Guidance {
    pub v_req: V3,
    pub dv_go: V3,
    pub solve_frame: u64,
    pub solved: bool,
    pub trim: bool,
    pub aim: V3,
    /// Where the booster would come down if it stopped steering now.
    pub predicted: V3,
    pub commit_deadline: f64,
    pub lost_control: bool,
    /// 0 none, 2 = a centre engine failed to light for the landing burn (level 0 only).
    pub decision: u8,
    pub decision_t: f64,
    pub decision_engine: usize,
    pub substitute: Option<usize>,
    pub two_engine: bool,
    pub ring_drop_t: f64,
    pub cutoff_t: f64,
    pub axis_cmd: V3,
    pub steer_frame: u64,
    pub want_inner: bool,
    pub want_center: bool,
    pub throttle: f64,
    pub fuel_frame: u64,
    failed_seen: u64,
    pub ignite_t: f64,
    pub three_t: f64,
    pub hold: bool,
    pub ignition_check: f64,
    pub lateral_integral: V3,
    /// Last commanded acceleration (debug and HUD).
    pub a_cmd: V3,
    /// When the booster arrived over the arms on 13 engines and began standing upright.
    pub upright_t: f64,
    /// When the booster came to rest on the rails with the arms shut.
    pub resting_t: f64,
}

impl Guidance {
    pub fn new() -> Guidance {
        Guidance {
            v_req: V3::ZERO,
            dv_go: V3::ZERO,
            solve_frame: 0,
            solved: false,
            trim: false,
            aim: V3::ZERO,
            predicted: V3::ZERO,
            commit_deadline: 0.0,
            lost_control: false,
            decision: 0,
            decision_t: 0.0,
            decision_engine: 0,
            substitute: None,
            two_engine: false,
            ring_drop_t: f64::INFINITY,
            cutoff_t: f64::INFINITY,
            axis_cmd: V3::Z,
            steer_frame: 0,
            want_inner: false,
            want_center: true,
            throttle: model::SEP_THROTTLE,
            fuel_frame: 0,
            failed_seen: 0,
            ignite_t: f64::INFINITY,
            three_t: f64::INFINITY,
            hold: false,
            ignition_check: f64::INFINITY,
            lateral_integral: V3::ZERO,
            a_cmd: V3::ZERO,
            upright_t: f64::INFINITY,
            resting_t: f64::INFINITY,
        }
    }

    pub fn init(&mut self, s: &crate::sim::State) {
        self.axis_cmd = s.q.axis_z();
    }
}

impl Default for Guidance {
    fn default() -> Self {
        Guidance::new()
    }
}

/// Booster mass properties the guidance needs, sampled once per frame.
struct Snapshot {
    p: V3,
    v: V3,
    m: f64,
    h: f64,
    up: V3,
}

impl Sim {
    fn snap(&self) -> Snapshot {
        let h = self.altitude();
        Snapshot { p: self.s.p, v: self.s.v, m: self.props.mass, h, up: self.earth.up(self.s.p) }
    }

    /// Tower catch target for the CG: centred over the mount, pins on the rail.
    pub fn catch_cg_height(&self) -> f64 {
        self.tower.rail_z - (model::PIN_Z - 0.15 - self.props.cg.z)
    }

    fn tower_aim(&self) -> V3 {
        V3::new(model::OFFSHORE_AIM, 0.0, 0.0)
    }

    fn divert_aim(&self) -> V3 {
        V3::new(DIVERT_OFFSET, 0.0, 0.0)
    }

    pub fn current_aim(&self) -> V3 {
        if self.committed && !self.diverted { self.tower_aim() } else { self.divert_aim() }
    }

    /// Player aim offset on the arms (level 1), metres east and north.
    fn aim_offset(&self) -> V3 {
        if self.config.assist == 1 {
            V3::new(self.input.aim_x as f64 * 0.1, self.input.aim_y as f64 * 0.1, 0.0)
        } else {
            V3::ZERO
        }
    }

    /// Booster position as the navigation system believes it to be.
    fn nav_p(&self) -> V3 {
        self.s.p + self.nav_bias
    }

    pub(crate) fn guide(&mut self, input: Input) {
        self.handle_failures();
        self.handle_buttons(input);
        self.update_health();
        let player_flies = self.config.assist > 0 && !self.diverted;

        match self.phase {
            Phase::Flip => self.phase_flip(player_flies),
            Phase::Boostback => self.phase_boostback(player_flies),
            Phase::Coast => self.phase_coast(),
            Phase::Descent => self.phase_descent(player_flies),
            Phase::LandingBurn => self.phase_landing(player_flies),
            Phase::Final => self.phase_final(player_flies),
            Phase::Caught | Phase::Done => {
                self.want_engines(false, false);
                self.fin_cmd = [0.0; N_FINS];
                self.rcs_torque = V3::ZERO;
                return;
            }
        }

        if self.t >= self.g.ring_drop_t && self.ring_attached {
            self.ring_attached = false;
            self.emit(EventKind::RingJettison, self.altitude(), 0.0);
        }
        self.apply_engines();
        let rates = if self.config.assist == 2 && !self.diverted && self.phase != Phase::Caught {
            Some(self.player_rates())
        } else {
            None
        };
        self.attitude_control(rates);
    }

    fn enter(&mut self, phase: Phase) {
        self.phase = phase;
        self.emit(EventKind::Phase, phase as u8 as f64, 0.0);
    }

    // ---------------------------------------------------------------- phases

    fn phase_flip(&mut self, player: bool) {
        if !self.g.solved || self.frame() - self.g.solve_frame >= 25 {
            self.solve_boostback();
        }
        self.g.want_center = true;
        self.g.throttle = model::FLIP_THROTTLE;
        if self.config.assist == 2 && !self.diverted {
            self.g.throttle = model::THROTTLE_MIN + (1.0 - model::THROTTLE_MIN) * self.input.lever();
            return;
        }
        self.g.axis_cmd = self.g.dv_go.normalized();
        let err = crate::math::acos(self.s.q.axis_z().dot(self.g.axis_cmd));
        let _ = player;
        if err < 14.0 * DEG && self.t > model::SEP_TIME + 4.0 {
            self.light_boostback();
        }
    }

    fn light_boostback(&mut self) {
        self.g.want_inner = true;
        self.g.want_center = true;
        self.enter(Phase::Boostback);
        self.commit_open = true;
        self.emit(EventKind::CommitOpen, 0.0, 0.0);
    }

    fn phase_boostback(&mut self, player: bool) {
        if self.frame() - self.g.solve_frame >= 25 {
            self.solve_boostback();
        } else {
            self.refresh_dv_go();
        }
        let snap = self.snap();
        let dv = self.g.dv_go.norm();
        let to_aim = self.current_aim() - snap.p;
        let heading_home = snap.v.horizontal().dot(to_aim.horizontal()) > 0.0;

        // Flight 15's lesson: a low-fuel alarm ends boostback and the booster goes to sea.
        if self.health & health::FUEL != 0 && !self.diverted && self.config.assist == 0 {
            self.divert(1.0);
        }

        if !player {
            self.g.axis_cmd = self.g.dv_go.normalized();
            if !self.g.trim && dv < model::BB_TRIM_DV {
                self.g.trim = true;
                self.g.want_inner = false;
            }
            let burning = self.engines.e.iter().filter(|e| e.burning()).map(|e| e.perf).sum::<f64>().max(1.0);
            let accel = if self.g.trim { model::BB_TRIM_ACCEL } else if heading_home { model::BB_ACCEL_LATE } else { model::BB_ACCEL };
            self.g.throttle = (accel * snap.m / (burning * T_VAC)).clamp(model::THROTTLE_MIN, 1.0);
            let behind = self.g.dv_go.dot(self.s.q.axis_z()) < 0.0;
            let starved = self.feed_empty() && self.engines.burning_count() == 0;
            if dv < 0.3 || (self.g.trim && behind) || starved {
                self.end_boostback();
            }
            // Deadline for the commit call: when the divert-bound burn would end.
            if !self.committed {
                let a = accel.max(1.0);
                self.g.commit_deadline = self.t + (dv - model::BB_TRIM_DV).max(0.0) / a + model::BB_TRIM_DV.min(dv) / model::BB_TRIM_ACCEL;
            }
        } else {
            if self.config.assist == 1 {
                self.g.axis_cmd = self.g.dv_go.normalized();
            }
            self.g.throttle = model::THROTTLE_MIN + (1.0 - model::THROTTLE_MIN) * self.input.lever();
            if self.engines.burning_count() == 0 && self.engines.e.iter().all(|e| e.state != EngineState::Starting) {
                self.end_boostback();
            }
        }
    }

    fn end_boostback(&mut self) {
        self.want_engines(false, false);
        self.commit_open = false;
        if !self.committed && !self.diverted {
            self.divert(0.0);
        }
        self.feed_header = true;
        // Running the main tanks dry on the boostback says nothing about the landing tank.
        self.fuel_out = self.feed_empty();
        self.g.cutoff_t = self.t;
        self.g.ring_drop_t = self.t + 4.0;
        self.enter(Phase::Coast);
    }

    fn divert(&mut self, reason: f64) {
        self.diverted = true;
        self.commit_open = false;
        self.emit(EventKind::Divert, reason, 0.0);
    }

    fn phase_coast(&mut self) {
        let snap = self.snap();
        // Orient engines-first for the predicted entry, on cold-gas thrusters.
        if self.frame() % 25 == 0 {
            let start = Point { p: snap.p, v: snap.v, m: snap.m, t: self.t };
            let entry = predict::coast_to(start, 45_000.0, 400.0, &self.earth, &self.wind, None);
            let va = entry.v - self.wind.mean(45_000.0);
            self.g.axis_cmd = -va.normalized();
            self.g.predicted = predict::coast_to(entry, 2_000.0, 400.0, &self.earth, &self.wind, None).p;
        }
        self.ullage = self.settle < 0.95;
        if snap.h < 55_000.0 && snap.v.dot(snap.up) < 0.0 {
            self.ullage = false;
            self.enter(Phase::Descent);
        }
    }

    fn phase_descent(&mut self, player: bool) {
        let snap = self.snap();
        let aim = self.current_aim();
        if self.frame() - self.g.steer_frame >= 5 {
            self.g.steer_frame = self.frame();
            let start = Point { p: snap.p, v: snap.v, m: snap.m, t: self.t };
            // Steer for where a nominal landing burn would bring the booster to rest, not
            // where it crosses some altitude: it keeps drifting while it brakes.
            let ignition_h = model::LB_IGNITION_ESTIMATE.min(snap.h);
            let coast = predict::coast_to(start, ignition_h, 400.0, &self.earth, &self.wind, None);
            let rest = predict::landing_rest(coast, self.gate_height(), LANDING_TILT, LANDING_SETTLE, &self.earth, &self.wind);
            self.g.predicted = rest.p;
            if !player || self.config.assist == 1 {
                let miss = (aim - rest.p).horizontal();
                let t_go = (coast.t - self.t).max(8.0);
                let a_des = (miss * (2.0 / (t_go * t_go))).clamp_norm(12.0);
                self.g.axis_cmd = self.steering_axis(a_des);
            }
        }

        if self.config.assist == 0 || self.diverted {
            if snap.h < 9_000.0 {
                let gate = self.gate_height();
                let start = Point { p: snap.p, v: snap.v, m: snap.m, t: self.t };
                let b = predict::stop_if_lit_now(start, model::LB_THROTTLE, model::LB_GATE_SPEED, &self.earth, &self.wind);
                let stop_h = self.earth.altitude(b.end.p);
                self.g.ignition_check = stop_h - gate;
                if !b.stopped || stop_h <= gate + 25.0 {
                    self.ignite_landing();
                }
            }
        } else if self.input.pressed(button::IGNITE) {
            self.ignite_landing();
        }
    }

    /// CG height at which the 13-to-3 switch should happen.
    fn gate_height(&self) -> f64 {
        if self.diverted { model::LB_GATE_HEIGHT * 0.6 + self.props.cg.z } else { self.catch_cg_height() + model::LB_GATE_HEIGHT }
    }

    fn ignite_landing(&mut self) {
        self.g.want_inner = true;
        self.g.want_center = true;
        self.g.throttle = model::LB_THROTTLE;
        self.g.ignite_t = self.t;
        self.emit(EventKind::LandingBurn, self.altitude(), 0.0);
        self.enter(Phase::LandingBurn);
    }

    /// Upward acceleration (gravity included) that brakes at a constant rate from the current
    /// sink speed to `v_t`'s sink speed exactly at `r_t`'s height, or holds that speed once
    /// slower. Unlike a fixed-time law it stays finite all the way to the gate.
    fn vertical_brake(&self, r_t: V3, v_t: V3) -> f64 {
        let up = self.earth.up(self.s.p);
        let g = -self.earth.acceleration(self.s.p, self.s.v).dot(up);
        let sink = -self.s.v.dot(up);
        let v_gate = -v_t.dot(up);
        let dz = (self.nav_p() - r_t).dot(up);
        g + predict::vertical_brake_need(dz, sink, 0.0, v_gate)
    }

    /// Vertical: constant deceleration to the gate height and speed. Lateral: constant-deceleration
    /// braking onto the target, v^2 / 2d, which asks for a steady tilt the attitude loop can
    /// hold, and corrects itself if braking falls behind. Below the braking curve for
    /// `a_plan` it blends into closing at sqrt(2 a d), so the booster never needs more than
    /// `a_plan` later on. A fixed-time law would instead accelerate first and brake at the
    /// end, and the end gets cut off when ten engines shut down.
    fn split_guidance(&self, r_t: V3, v_t: V3, a_plan: f64, k_v: f64) -> V3 {
        let up = self.earth.up(self.s.p);
        let vertical = self.vertical_brake(r_t, v_t);
        let e = (r_t - self.nav_p()).horizontal();
        let d = e.norm();
        let v_h = self.s.v.horizontal();
        if d < 1e-3 {
            return up * vertical - v_h * k_v;
        }
        let u = e / d;
        let v_along = v_h.dot(u);
        let v_perp = v_h - u * v_along;
        let v_curve = sqrt(2.0 * a_plan.max(0.1) * d).min(0.5 * d);
        // Braking has to fade out as the booster arrives, at the rate the tilt can unwind
        // (jerk j), or it overshoots while standing back up: at closing speed u that allows at
        // most sqrt(2 j u), and fading out from a brake b covers b^3 / 6 j^2 metres, which the
        // constant-rate brake leaves room for.
        let u_c = v_along.max(0.0);
        let j = (vertical.max(5.0) * LANDING_RATE * 0.6).max(1.0);
        let b0 = u_c * u_c / (2.0 * d.max(3.0));
        let fade = b0 * b0 * b0 / (6.0 * j * j);
        // The tilt answers about 0.7 s late, so the braking already under way keeps eating
        // closing speed for that long whatever is asked now: fade out for the speed that
        // will be left then, or it overshoots.
        let braking_now = -self.s.q.rotate(self.diag.specific_force).horizontal().dot(u);
        let u_late = (u_c - braking_now.max(0.0) * 0.7).max(0.0);
        let brake = (u_c * u_c / (2.0 * (d - fade.min(0.5 * d)).max(3.0))).min(sqrt(2.0 * j * u_late));
        let a_along = if v_along > v_curve { -brake } else { -brake + (v_curve - v_along) * k_v };
        let lateral = u * a_along - v_perp * (2.0 * k_v);
        lateral + up * vertical
    }

    fn phase_landing(&mut self, player: bool) {
        let snap = self.snap();
        let gate_h = self.gate_height();
        let target_xy = if self.diverted { self.divert_aim() } else { crate::tower::Tower::target() + self.aim_offset() };
        let r_g = V3::new(target_xy.x, target_xy.y, gate_h);
        let v_g = V3::new(0.0, 0.0, -model::LB_GATE_SPEED);
        // Vertical: brake to the gate speed by the gate height, then hold that speed.
        // Lateral: constant-rate braking onto the arms while there are 13 engines to tilt.
        let vertical_now = self.vertical_brake(r_g, v_g).max(5.0);
        let a_plan = model::LB_LATERAL_SHARE * vertical_now * crate::math::tan(LANDING_TILT);
        let mut a_cmd = self.split_guidance(r_g, v_g, a_plan, 0.3);
        // Once over the arms and slow, stand up: hold position gently with the tilt limit
        // shrinking, so the booster is upright and still when ten engines shut down. Three
        // engines take a long time to undo a tilt or a turn, and meanwhile the tilt pushes the
        // booster sideways.
        let up = self.earth.up(self.s.p);
        let e = (r_g - self.nav_p()).horizontal();
        let v_h = snap.v.horizontal();
        let over = if self.g.upright_t.is_finite() { e.norm() < 12.0 && v_h.norm() < 6.0 } else { e.norm() < 6.0 && v_h.norm() < 3.5 };
        if !over {
            self.g.upright_t = f64::INFINITY;
        } else if !self.g.upright_t.is_finite() {
            self.g.upright_t = self.t;
        }
        let mut standing = if self.g.upright_t.is_finite() { ((self.t - self.g.upright_t) / UPRIGHT_TIME).min(1.0) } else { 0.0 };
        // Upright by the switch whatever the approach has left: three engines can work off
        // some drift, but a tilt at the switch keeps shoving the booster sideways while they
        // slowly undo it.
        let to_gate_s = predict::time_to_gate(snap.p.z, -snap.v.z, gate_h, model::LB_GATE_SPEED);
        standing = standing.max(1.0 - ((to_gate_s - 0.4) / UPRIGHT_LEAD).clamp(0.0, 1.0));
        let mut max_tilt = LANDING_TILT;
        if standing > 0.0 {
            let vertical = up * a_cmd.dot(up);
            let hold = (e * 0.12 - v_h * 0.8).clamp_norm(4.0);
            a_cmd = vertical + (a_cmd - vertical) * (1.0 - standing) + hold * standing;
            max_tilt = LANDING_TILT + (1.5 * DEG - LANDING_TILT) * standing;
        }
        self.g.a_cmd = a_cmd;
        let thrust = self.thrust_vector(a_cmd, max_tilt);
        let n = self.engines.e.iter().filter(|e| e.burning()).map(|e| e.perf).sum::<f64>().max(1.0);
        let p_amb = air(snap.h).pressure;
        if !player {
            self.g.axis_cmd = thrust.normalized();
            self.g.throttle = ((thrust.norm() / n + p_amb * crate::engines::A_EXIT) / T_VAC).clamp(model::THROTTLE_MIN, 1.0);
            // Thirteen engines at minimum throttle still brake at about four g, so the switch
            // cannot wait for the approach: the gate is where the vertical says it is.
            let at_gate = snap.p.z <= gate_h || snap.v.norm() <= model::LB_GATE_SPEED * 1.02;
            if at_gate && self.t - self.g.ignite_t > model::START_DELAY + model::START_RAMP {
                self.switch_to_three();
            }
        } else {
            self.g.throttle = model::THROTTLE_MIN + (1.0 - model::THROTTLE_MIN) * self.input.lever();
            if self.config.assist == 1 {
                self.g.axis_cmd = self.lateral_axis(a_cmd, n);
            }
            if self.input.pressed(button::THREE) {
                self.switch_to_three();
            }
            if self.input.pressed(button::CUTOFF) {
                self.want_engines(false, false);
            }
        }
    }

    fn switch_to_three(&mut self) {
        self.g.want_inner = false;
        self.g.want_center = true;
        self.g.three_t = self.t;
        self.emit(EventKind::ThreeEngines, self.altitude(), self.s.v.norm());
        self.enter(Phase::Final);
    }

    fn phase_final(&mut self, player: bool) {
        let snap = self.snap();
        let target_xy = if self.diverted { self.divert_aim() } else { crate::tower::Tower::target() + self.aim_offset() };
        let pins = self.pin_world();
        let pin_above = (pins[0].z.min(pins[1].z)) - self.tower.rail_z;
        let nav = self.nav_p();
        let e = (V3::new(target_xy.x, target_xy.y, 0.0) - nav).horizontal();
        let lateral_err = e.norm();
        let v_h = snap.v.horizontal();
        // The closing arms' bumpers centre the booster across them and the rails run 36 m
        // along them, so a few metres off still catches. Short of propellant, take the chance.
        let low_fuel = self.hover_seconds() < 6.0;
        let centred = (lateral_err < 3.0 || low_fuel && lateral_err < 5.0) && v_h.norm() < 1.5 && self.tilt() < 4.0 * DEG;
        const WINDOW: f64 = 5.0;

        // Tower automation: the arms take about two seconds, so they start closing while the
        // pins are still a few metres up and the booster is centred and steady.
        if !self.diverted && !self.tower.closing && pin_above < WINDOW + 1.5 && pin_above > 0.5 && centred && snap.v.z > -3.0 {
            self.tower.closing = true;
            self.emit(EventKind::ArmsClosing, pin_above, lateral_err);
        }

        // Vertical: brisk high up, a walking pace into the arms; hold at the window until the
        // booster is centred, and just above the rails until the arms are shut.
        let v_f = model::LB_FINAL_SPEED;
        let vz_des = if self.diverted {
            let dz = (snap.p.z - self.props.cg.z).max(0.0);
            -((2.0 * model::LB_FINAL_DECEL * dz).sqrt().min(0.3 * dz) + 2.0)
        } else if pin_above > WINDOW {
            let above = pin_above - WINDOW;
            // The base passes the open arms' level about 66 m before the pins reach the rails;
            // well off centre, slow down to sort it out before the hull gets near them.
            let cap = f64::INFINITY;
            -((2.0 * model::LB_FINAL_DECEL * above).sqrt().min(0.5 * above) + v_f).min(cap)
        } else if self.tower.closing {
            if !self.tower.closed() && pin_above < 1.5 { ((1.0 - pin_above) * 0.8).clamp(-0.6, 0.6) } else { -v_f }
        } else {
            ((WINDOW - pin_above) * 0.6).clamp(-1.0, 1.0)
        };
        self.g.hold = !self.diverted && pin_above <= WINDOW && (!self.tower.closing || (!self.tower.closed() && pin_above < 1.5));
        let vertical = (vz_des - snap.v.z) * 1.4;

        // Lateral: a braking profile toward the target that three engines can always stop, a
        // slow integral for steady wind and navigation bias, and the whole loop kept well
        // below the attitude loop, because gimballing to tilt first pushes the base the
        // other way.
        // Only near and slow: an integral running through the whole approach would wind up.
        if lateral_err < 6.0 && v_h.norm() < 2.0 {
            self.g.lateral_integral = (self.g.lateral_integral + e * FRAME_DT).clamp_norm(30.0);
        }
        // On three engines, sideways response to a tilt has a right-half-plane zero near
        // sqrt(T L / I), about 0.8 rad/s: gimballing to tilt first shoves the base the wrong
        // way. The position loop runs at 0.2 rad/s, well under it.
        // A braking curve toward the arms, sqrt(2 a d) far out and 0.2 d close in, followed
        // by a velocity loop at 0.45 rad/s: fast enough to work off drift left over from the
        // approach, still well under the zero. High above the arms there is room to work
        // harder; close in the loop gentles to keep the base from swinging.
        let (lat_max, k_v, k_p) = if pin_above > 40.0 { (3.0, 0.45, 0.2) } else { (1.5, 0.36, 0.12) };
        let d = lateral_err;
        let v_toward = if d > 1e-3 { e * (sqrt(2.0 * 1.2 * d).min(k_p * d) / d) } else { V3::ZERO };
        let horizontal = ((v_toward - v_h) * k_v + self.g.lateral_integral * 0.01).clamp_norm(lat_max);
        let a_cmd = V3::new(horizontal.x, horizontal.y, vertical) - self.earth.acceleration(snap.p, snap.v);
        self.g.a_cmd = a_cmd;
        // Stay upright near the arms: a tilted booster swings its base metres sideways.
        let max_tilt = if pin_above < 15.0 { 4.0 * DEG } else if pin_above < 40.0 { 8.0 * DEG } else { 14.0 * DEG };
        let thrust = self.thrust_vector(a_cmd, max_tilt);
        let n = self.engines.e.iter().filter(|e| e.burning()).map(|e| e.perf).sum::<f64>().max(0.5);
        let p_amb = air(snap.h).pressure;
        if !player {
            self.g.axis_cmd = thrust.normalized();
            self.g.throttle = ((thrust.norm() / n + p_amb * crate::engines::A_EXIT) / T_VAC).clamp(model::THROTTLE_MIN, 1.0);
        } else {
            self.g.throttle = model::THROTTLE_MIN + (1.0 - model::THROTTLE_MIN) * self.input.lever();
            if self.config.assist == 1 {
                self.g.axis_cmd = self.lateral_axis(a_cmd, n);
            }
            if self.input.pressed(button::CUTOFF) {
                self.want_engines(false, false);
            }
        }

        if self.diverted && self.diag.contact.on_ground {
            self.want_engines(false, false);
        }

        // Caught: once the arms carry most of the weight the engines shut down, and the
        // physics decides whether it stays there.
        let weight = snap.m * self.earth.surface_gravity();
        let load = self.tower.load[0] + self.tower.load[1];
        let on_pins = self.tower.pin_contact[0] || self.tower.pin_contact[1];
        // Resting on the rails with the arms shut counts too: near empty, three engines at
        // minimum throttle carry most of the weight themselves.
        if on_pins && self.tower.closed() && snap.v.z.abs() < 0.3 {
            self.g.resting_t = self.g.resting_t.min(self.t);
        } else {
            self.g.resting_t = f64::INFINITY;
        }
        let resting = self.t - self.g.resting_t > 0.6;
        if on_pins && (load > 0.5 * weight || resting) {
            self.hover_at_shutdown = self.hover_seconds();
            self.want_engines(false, false);
            self.shutdown_t = Some(self.t);
            self.emit(EventKind::EnginesShutdown, self.hover_at_shutdown, 0.0);
            self.enter(Phase::Caught);
        }
    }

    // ------------------------------------------------------------- targeting

    /// Solves the boostback for the velocity that lands the booster on the aim point.
    fn solve_boostback(&mut self) {
        let snap = self.snap();
        let aim = self.current_aim();
        let g = self.earth.gravity(snap.p).norm();
        let v_up = if snap.h < model::BB_APOGEE { sqrt(2.0 * g * (model::BB_APOGEE - snap.h)) } else { 0.0 };
        let up = snap.up;
        let east = V3::Y.cross(up).normalized();
        let north = up.cross(east).normalized();
        // Mass after the rest of the burn and the ring drop sets how hard the air slows it.
        let isp = model::ISP_VAC * model::G0;
        let m_end = snap.m * crate::math::exp(-self.g.dv_go.norm() / isp) - if self.ring_attached { model::HSR_MASS } else { 0.0 };
        let m_end = m_end.max(model::DRY_MASS);
        let miss = |vh: [f64; 2]| -> ([f64; 2], V3) {
            let v = east * vh[0] + north * vh[1] + up * v_up;
            let coast = predict::coast_to(Point { p: snap.p, v, m: m_end, t: 0.0 }, model::LB_IGNITION_ESTIMATE, 600.0, &self.earth, &self.wind, None);
            let end = predict::retro_burn(coast, 13.0, model::LB_THROTTLE, 0.0, model::LB_GATE_SPEED, &self.earth, &self.wind, None).end;
            let d = end.p - aim;
            ([d.dot(east), d.dot(north)], end.p)
        };
        let mut x = if self.g.solved {
            [self.g.v_req.dot(east), self.g.v_req.dot(north)]
        } else {
            // First guess: cover the distance home in about three minutes.
            let d = aim - snap.p;
            [d.dot(east) / 190.0, d.dot(north) / 190.0]
        };
        let mut last = snap.p;
        for _ in 0..4 {
            let (f0, p0) = miss(x);
            last = p0;
            if f0[0].abs() < 20.0 && f0[1].abs() < 20.0 {
                break;
            }
            let h = 5.0;
            let (fx, _) = miss([x[0] + h, x[1]]);
            let (fy, _) = miss([x[0], x[1] + h]);
            let j = [[(fx[0] - f0[0]) / h, (fy[0] - f0[0]) / h], [(fx[1] - f0[1]) / h, (fy[1] - f0[1]) / h]];
            let det = j[0][0] * j[1][1] - j[0][1] * j[1][0];
            if det.abs() < 1e-9 {
                break;
            }
            let dx = (j[1][1] * f0[0] - j[0][1] * f0[1]) / det;
            let dy = (-j[1][0] * f0[0] + j[0][0] * f0[1]) / det;
            x[0] -= dx.clamp(-400.0, 400.0);
            x[1] -= dy.clamp(-400.0, 400.0);
        }
        self.g.v_req = east * x[0] + north * x[1] + up * v_up;
        self.g.predicted = last;
        self.g.solved = true;
        self.g.solve_frame = self.frame();
        self.refresh_dv_go();
    }

    fn refresh_dv_go(&mut self) {
        // The vertical requirement is recomputed every frame from the apogee aim.
        let snap = self.snap();
        let g = self.earth.gravity(snap.p).norm();
        let v_up = if snap.h < model::BB_APOGEE { sqrt(2.0 * g * (model::BB_APOGEE - snap.h)) } else { 0.0 };
        let up = snap.up;
        let horizontal = self.g.v_req - up * self.g.v_req.dot(up);
        self.g.dv_go = horizontal + up * v_up - snap.v;
    }

    /// Thrust vector (N) for an acceleration command, with the tilt from vertical limited.
    /// Thrust vector (N, world) for a commanded non-gravitational acceleration. The engines
    /// can only give thrust between their throttle limits, so the magnitude is clamped first
    /// and the direction then chosen to keep the sideways part as asked: pointing the thrust
    /// for an acceleration the engines cannot throttle down to would tilt the booster far too
    /// much, and at minimum throttle the extra thrust would push it sideways much harder
    /// than asked.
    fn thrust_vector(&self, a_cmd: V3, max_tilt: f64) -> V3 {
        let snap = self.snap();
        let aero_accel = self.s.q.rotate(self.diag.aero.force) / snap.m;
        let a = a_cmd - aero_accel;
        let up = snap.up;
        let lat = a - up * a.dot(up);
        let p = air(snap.h).pressure;
        let (mut t_min, mut t_max) = (0.0, 0.0);
        for e in self.engines.e.iter().filter(|e| e.burning()) {
            t_min += (e.perf * model::THROTTLE_MIN * T_VAC - p * crate::engines::A_EXIT).max(0.0);
            t_max += (e.perf * T_VAC - p * crate::engines::A_EXIT).max(0.0);
        }
        let want = a.norm() * snap.m;
        let t = if t_max > 0.0 { want.clamp(t_min, t_max) } else { want };
        let lat_n = (lat.norm() * snap.m).min(t * crate::math::sin(max_tilt));
        let vert_n = sqrt((t * t - lat_n * lat_n).max(0.0));
        let dir = if lat.norm() > 1e-9 { lat / lat.norm() } else { V3::ZERO };
        dir * lat_n + up * vert_n
    }

    /// Thrust axis for level 1: the game steers laterally, the player sets the thrust.
    fn lateral_axis(&self, a_cmd: V3, n: f64) -> V3 {
        let snap = self.snap();
        let t_over_m = (n * self.g.throttle * T_VAC / snap.m).max(1.0);
        let up = snap.up;
        let mut lat = (a_cmd - up * a_cmd.dot(up)).clamp_norm(t_over_m * 0.3);
        if lat.norm() >= t_over_m {
            lat = lat * 0.95;
        }
        let vert = sqrt((t_over_m * t_over_m - lat.norm2()).max(0.0));
        (lat + up * vert).normalized()
    }

    /// Body axis that makes the aerodynamic side force closest to `a_des` (m/s^2, horizontal).
    /// Base-first lift changes sign with Mach and angle, so this searches the real aero model.
    #[doc(hidden)]
    pub fn steering_axis(&self, a_des: V3) -> V3 {
        self.steering_search(a_des, false)
    }

    #[doc(hidden)]
    pub fn steering_search(&self, a_des: V3, debug: bool) -> V3 {
        let snap = self.snap();
        let wind = self.wind.mean(snap.h);
        let va = snap.v - wind;
        let base = -va.normalized();
        if a_des.norm() < 0.01 || va.norm() < 1.0 {
            return base;
        }
        let u = a_des.normalized();
        let k = base.cross(u);
        if k.norm() < 1e-6 {
            return base;
        }
        let k = k.normalized();
        let mut best = base;
        let mut best_err = f64::INFINITY;
        for i in -6i32..=6 {
            let theta = i as f64 * 2.0 * DEG;
            let axis = Quat::from_axis_angle(k, theta).rotate(base);
            let q = Quat::from_axes(axis, V3::Y);
            let v_air = q.rotate_inv(va);
            // Holding a tilt takes fin force against the body's restoring moment; score the
            // side force the booster actually gets once trimmed.
            let bare = self.aero_at(v_air, V3::ZERO, [0.0; N_FINS]);
            let fins = self.fin_trim(bare.torque, bare.q, bare.fin_effect);
            let r = self.aero_at(v_air, V3::ZERO, fins);
            // Only lift steers: drag along the airflow is already in the predictor.
            let f = q.rotate(r.force);
            let vhat = va.normalized();
            let lift = f - vhat * f.dot(vhat);
            let lat = lift.dot(u) / snap.m;
            if debug {
                let resid = q.rotate(r.torque);
                println!("    theta {:6.1} lat {:7.3} m/s2  fins {:?} residual {:?} bare_q {:.0}", theta.to_degrees(), lat, fins.map(|f| (f.to_degrees() * 10.0).round() / 10.0), (resid.x / 1e3).round(), bare.q);
            }
            let err = (lat - a_des.norm()).abs() + 0.05 * theta.abs();
            if err < best_err {
                best_err = err;
                best = axis;
            }
        }
        best
    }

    /// Aerodynamics at the current position for a given body-frame airflow, rates and fins.
    fn aero_at(&self, v_air: V3, omega: V3, fins: [f64; N_FINS]) -> aero::Aero {
        let a = air(self.altitude());
        let layout = self.fins;
        aero::evaluate(&Flow {
            v_air,
            omega,
            cg: self.props.cg,
            air: &a,
            length: self.length(),
            fins: &layout,
            fin_deflection: &fins,
            thrust: self.diag.thrust,
        })
    }

    /// Fin deflections that make `torque` (body axes) at dynamic pressure `q`, by the
    /// minimum-norm split across the four fins.
    fn fin_deflections(&self, torque: V3, q: f64, effect: f64) -> ([f64; N_FINS], V3) {
        let k_f = (q * FIN_AREA * model::FIN_CNA * effect).max(1.0);
        let mut u = [V3::ZERO; N_FINS];
        for (k, f) in self.fins.iter().enumerate() {
            u[k] = (f.pos - self.props.cg).cross(f.tangential);
        }
        let mut uu = crate::math::Sym3::default();
        for uk in &u {
            uu = uu.add(crate::math::Sym3 { xx: uk.x * uk.x, yy: uk.y * uk.y, zz: uk.z * uk.z, xy: uk.x * uk.y, xz: uk.x * uk.z, yz: uk.y * uk.z });
        }
        let lambda = uu.inverse().mul(torque);
        let mut out = [0.0; N_FINS];
        let mut delivered = V3::ZERO;
        for k in 0..N_FINS {
            let force = u[k].dot(lambda);
            let d = (-force / k_f).clamp(-aero::FIN_MAX, aero::FIN_MAX);
            out[k] = d;
            delivered += u[k] * (-d * k_f);
        }
        (out, delivered)
    }

    /// Fins that cancel a body aerodynamic moment.
    fn fin_trim(&self, body_torque: V3, q: f64, effect: f64) -> [f64; N_FINS] {
        if q < 300.0 {
            return [0.0; N_FINS];
        }
        self.fin_deflections(-body_torque, q, effect).0
    }

    // ------------------------------------------------------- engines & input

    fn want_engines(&mut self, inner: bool, center: bool) {
        self.g.want_inner = inner;
        self.g.want_center = center;
    }

    fn apply_engines(&mut self) {
        let penalty = self.relight_penalty();
        for i in 0..vehicle::N_GIMBALED {
            let center = i < 3;
            let substitute = self.g.substitute == Some(i);
            let want = if center { self.g.want_center } else { self.g.want_inner || (substitute && self.g.want_center) };
            let e = self.engines.e[i];
            if want && e.state == EngineState::Off && !self.feed_empty() {
                self.engines.start(i, self.g.throttle, penalty);
            } else if !want && e.burning() {
                self.engines.stop(i);
            }
            if self.engines.e[i].burning() {
                self.engines.e[i].throttle_cmd = self.g.throttle;
            }
        }
    }

    fn handle_failures(&mut self) {
        let mut mask = 0u64;
        for (i, e) in self.engines.e.iter().enumerate() {
            if e.state == EngineState::Failed {
                mask |= 1 << i;
            }
        }
        let new = mask & !self.g.failed_seen;
        if new == 0 {
            return;
        }
        self.g.failed_seen = mask;
        for i in 0..vehicle::N_ENGINES {
            if new & (1 << i) == 0 {
                continue;
            }
            self.emit(EventKind::EngineNoLight, i as f64, self.phase as u8 as f64);
            if i < 3 && self.phase == Phase::LandingBurn && self.config.assist == 0 && !self.diverted && self.g.decision == 0 {
                self.g.decision = 2;
                self.g.decision_t = self.t;
                self.g.decision_engine = i;
                self.emit(EventKind::Decision, 2.0, i as f64);
            }
        }
    }

    /// The inner-ring engine nearest a failed centre engine.
    fn nearest_inner(&self, center: usize) -> usize {
        let c = self.engines.e[center].mount;
        let mut best = 3;
        let mut best_d = f64::INFINITY;
        for i in 3..vehicle::N_GIMBALED {
            let m = self.engines.e[i].mount;
            let d = (m.x - c.x) * (m.x - c.x) + (m.y - c.y) * (m.y - c.y);
            if d < best_d && self.engines.available(i) {
                best_d = d;
                best = i;
            }
        }
        best
    }

    fn handle_buttons(&mut self, input: Input) {
        if self.commit_open && !self.committed {
            if input.pressed(button::GO) && self.health == 0 {
                self.committed = true;
                self.emit(EventKind::Committed, 0.0, 0.0);
                self.g.solve_frame = 0;
            } else if input.pressed(button::NOGO) {
                self.divert(2.0);
            }
        }
        if self.g.decision == 2 {
            let timeout = self.t - self.g.decision_t > 5.0;
            let choice = if input.pressed(button::OPTION_A) || (timeout && !input.pressed(button::OPTION_B)) {
                1
            } else if input.pressed(button::OPTION_B) {
                2
            } else {
                0
            };
            if choice != 0 {
                if choice == 1 {
                    self.g.substitute = Some(self.nearest_inner(self.g.decision_engine));
                } else {
                    self.g.two_engine = true;
                }
                self.g.decision = 0;
                self.emit(EventKind::DecisionTaken, 2.0, choice as f64);
            }
        }
        if self.config.assist == 2 && !self.diverted {
            match self.phase {
                Phase::Flip | Phase::Coast | Phase::Descent => {
                    if input.pressed(button::IGNITE) {
                        if self.phase == Phase::Flip {
                            self.light_boostback();
                        }
                    }
                }
                _ => {}
            }
        }
        if self.config.assist > 0 && !self.diverted && self.phase == Phase::Boostback {
            if input.pressed(button::THREE) {
                self.want_engines(false, true);
            }
            if input.pressed(button::CUTOFF) {
                self.want_engines(false, false);
                self.end_boostback();
            }
        }
    }

    fn update_health(&mut self) {
        let mut h = 0;
        let center_failed = (0..3).filter(|i| !self.engines.available(*i)).count();
        let gimbaled_failed = (0..vehicle::N_GIMBALED).filter(|i| !self.engines.available(*i)).count();
        if center_failed > 1 || gimbaled_failed > 2 {
            h |= health::ENGINES;
        }
        if self.tower.damaged_at_start {
            h |= health::TOWER;
        }
        if self.heat_damage {
            h |= health::HEAT;
        }
        if self.phase == Phase::Boostback && self.frame() - self.g.fuel_frame >= 50 {
            self.g.fuel_frame = self.frame();
            if self.boostback_fuel_short() {
                self.health |= health::FUEL;
            } else {
                self.health &= !health::FUEL;
            }
        }
        self.health = (self.health & health::FUEL) | h;
    }

    /// Would finishing the boostback to the tower leave too little methane for the landing?
    fn boostback_fuel_short(&self) -> bool {
        let snap = self.snap();
        // Until GO the burn is aimed 6 km out to sea; reaching the tower takes about 40 m/s more.
        let tower_dv = if self.committed { self.g.dv_go.norm() } else { self.g.dv_go.norm() + 40.0 };
        let isp = model::ISP_VAC * model::G0;
        let used = snap.m * (1.0 - crate::math::exp(-tower_dv / isp));
        let mr = model::MIXTURE_RATIO;
        let lox_need = used * mr / (1.0 + mr);
        let ch4_need = used / (1.0 + mr);
        let landing_ch4 = model::HEADER_LOX_CAPACITY / mr;
        // A tonne of slack: the alarm is for a real shortfall, not the last few m/s of trim.
        self.tanks[vehicle::MAIN_LOX].mass + 1_000.0 < lox_need || self.tanks[vehicle::MAIN_CH4].mass + 1_000.0 < ch4_need + landing_ch4 * 0.8
    }

    /// Angular acceleration (rad/s^2) the gimbals, fins and cold gas can supply, about a
    /// lateral axis and about the roll axis.
    fn angular_authority(&self) -> (f64, f64) {
        let props = self.props;
        let p_amb = air(self.altitude()).pressure;
        let lz = (model::GIMBAL_POINT_Z - props.cg.z).abs();
        let mut t_sum = 0.0;
        let mut tr = 0.0;
        for e in self.engines.e.iter().take(vehicle::N_GIMBALED) {
            if e.lit() {
                let t = e.thrust(p_amb);
                t_sum += t;
                tr += t * sqrt(e.mount.x * e.mount.x + e.mount.y * e.mount.y);
            }
        }
        let s = crate::math::sin(crate::engines::GIMBAL_MAX);
        let q = self.diag.aero.q;
        let fin = if q > 300.0 { 4.0 * q * FIN_AREA * model::FIN_CNA * self.diag.aero.fin_effect * crate::math::sin(aero::FIN_MAX) } else { 0.0 };
        let lever = (RCS_LEVER_TOP - props.cg.z).max(10.0);
        let lat = t_sum * lz * s + fin * (model::GRIDFIN_Z - props.cg.z) * 0.5 + 2.0 * model::RCS_THRUST * lever;
        let roll = tr * s + fin * (RADIUS + model::GRIDFIN_SPAN * 0.5) + 2.0 * model::RCS_THRUST * RADIUS;
        (lat / props.inertia.xx.max(1.0), roll / props.inertia.zz.max(1.0))
    }

    fn player_rates(&self) -> V3 {
        // Stick tilts the booster about world east (pitch) and north (yaw) axes.
        let world = V3::new(self.input.pitch as f64 / 100.0 * L2_RATE, -(self.input.yaw as f64) / 100.0 * L2_RATE, 0.0);
        self.s.q.rotate_inv(world)
    }

    // ----------------------------------------------------------- control

    /// Gimbal allocation matrix for the lit gimbaled engines. Column pair per engine: the
    /// torque (body axes, about the CG) of a unit deflection in body X and in body Y. An
    /// off-axis engine's sideways push also rolls the booster, so pitch, yaw and roll are
    /// solved together rather than one axis at a time.
    fn gimbal_columns(&self) -> ([(V3, V3, f64); vehicle::N_GIMBALED], crate::math::Sym3, V3, f64) {
        let lz = model::GIMBAL_POINT_Z - self.props.cg.z;
        let p_amb = air(self.altitude()).pressure;
        let mut cols = [(V3::ZERO, V3::ZERO, 0.0); vehicle::N_GIMBALED];
        let mut bb = crate::math::Sym3::default();
        let mut offset = V3::ZERO;
        let mut t_sum = 0.0;
        for (i, e) in self.engines.e.iter().enumerate() {
            if !e.lit() {
                continue;
            }
            let t = e.thrust(p_amb);
            offset += V3::new(e.mount.x, e.mount.y, lz).cross(V3::new(0.0, 0.0, t));
            if i >= vehicle::N_GIMBALED {
                continue;
            }
            t_sum += t;
            let c1 = V3::new(0.0, lz * t, -e.mount.y * t);
            let c2 = V3::new(-lz * t, 0.0, e.mount.x * t);
            cols[i] = (c1, c2, t);
            bb = bb.add(crate::math::Sym3 { xx: c1.x * c1.x + c2.x * c2.x, yy: c1.y * c1.y + c2.y * c2.y, zz: c1.z * c1.z + c2.z * c2.z, xy: c1.x * c1.y + c2.x * c2.y, xz: c1.x * c1.z + c2.x * c2.z, yz: c1.y * c1.z + c2.y * c2.z });
        }
        // A whisker of roll stiffness keeps the solve well posed with only the centre three.
        bb.zz += 1e-6 * (bb.xx + bb.yy) + 1.0;
        (cols, bb, offset, t_sum)
    }

    /// Average thrust deflection (body X, Y) the gimbals hold just to cancel the moment of
    /// off-axis engines, as after an engine-out substitution.
    fn gimbal_trim(&self) -> V3 {
        let (cols, bb, offset, t_sum) = self.gimbal_columns();
        if t_sum < 1e5 || offset.norm() < 1.0 {
            return V3::ZERO;
        }
        let lambda = bb.inverse().mul(-offset);
        let mut d = V3::ZERO;
        for (c1, c2, t) in cols.iter() {
            d += V3::new(c1.dot(lambda), c2.dot(lambda), 0.0) * *t;
        }
        d / t_sum
    }

    fn attitude_control(&mut self, player_rates: Option<V3>) {
        let s = self.s;
        let props = self.props;
        // Aim the thrust, not the body: with the gimbals holding a steady trim the two differ.
        let trim = s.q.rotate(self.gimbal_trim());
        let target = (self.g.axis_cmd - trim).normalized();
        let desired = Quat::from_axes(target, V3::Y);
        let err = s.q.conj().mul(desired).to_rotation_vector();
        let q_dyn = self.diag.aero.q;
        let powered = self.engines.burning_count() > 0;
        let (kp, rate_max) = match self.phase {
            Phase::Flip | Phase::Boostback => (0.9, FLIP_RATE),
            Phase::Coast => (0.25, 4.0 * DEG),
            Phase::Descent => (0.8, 6.0 * DEG),
            Phase::LandingBurn => (1.4, LANDING_RATE),
            // Hovering on three: gentle moves, or the gimbals' own side force takes over.
            _ => (1.0, 5.0 * DEG),
        };
        // What the actuators can do right now, so the rate command never asks for more than
        // can be stopped in the angle left: w = min(kp e, sqrt(2 a e)).
        let (alpha_lat, alpha_roll) = self.angular_authority();
        let share = if self.phase == Phase::Final { 0.25 } else { 0.6 };
        let shaped = |e: f64, a: f64| -> f64 {
            let m = e.abs();
            let w = (kp * m).min((2.0 * a * share * m).sqrt()).min(rate_max);
            if e >= 0.0 { w } else { -w }
        };
        let mut w_des = V3::new(shaped(err.x, alpha_lat), shaped(err.y, alpha_lat), shaped(err.z, alpha_roll));
        if let Some(r) = player_rates {
            // Rate damping only: the stick sets pitch and yaw rates, roll stays aligned.
            w_des = V3::new(r.x, r.y, w_des.z);
        }
        let k_rate = if self.phase == Phase::Final { 2.0 } else if powered { 2.2 } else if q_dyn > 2000.0 { 1.6 } else { 0.8 };
        let alpha = (w_des - s.w) * k_rate;
        let iw = props.inertia.mul(s.w);
        let mut tau = props.inertia.mul(alpha) + s.w.cross(iw);
        // Dynamic inversion: cancel the modelled moment of the bare body (fins neutral), so
        // the actuators only supply what the commanded motion needs.
        let mut trim = V3::ZERO;
        if q_dyn > 300.0 {
            let v_air = s.q.rotate_inv(s.v - self.wind.at(self.altitude()));
            let bare = self.aero_at(v_air, s.w, [0.0; N_FINS]);
            trim = -bare.torque;
            tau = tau + trim;
        }
        // Under power at high dynamic pressure the grid fins carry the aerodynamic trim. A
        // gimbal holding it would swing the thrust off the axis the guidance asked for, and
        // on the landing burn that costs a third of the sideways braking.
        let mut fin_request = V3::ZERO;
        if powered && q_dyn > 3000.0 {
            let (_, delivered) = self.fin_deflections(trim, q_dyn, self.diag.aero.fin_effect);
            fin_request = delivered;
            tau = tau - delivered;
        }

        // Gimbals: the minimum-norm deflections that make the needed moment and cancel that
        // of any off-axis engine, each clamped to its travel.
        let mut cmds = [[0.0f64; 2]; vehicle::N_GIMBALED];
        let (cols, bb, offset, t_sum) = self.gimbal_columns();
        if t_sum > 1e5 {
            let need = tau - offset;
            let lambda = bb.inverse().mul(need);
            let lim = crate::engines::GIMBAL_MAX;
            let mut delivered = V3::ZERO;
            for (i, c) in cmds.iter_mut().enumerate() {
                let (c1, c2, t) = cols[i];
                if t <= 0.0 {
                    continue;
                }
                let mut g = [c1.dot(lambda), c2.dot(lambda)];
                let n = sqrt(g[0] * g[0] + g[1] * g[1]);
                if n > lim {
                    g = [g[0] * lim / n, g[1] * lim / n];
                }
                delivered += c1 * g[0] + c2 * g[1];
                *c = g;
            }
            tau = need - delivered;
        }
        for (i, c) in cmds.iter().enumerate() {
            self.engines.e[i].gimbal_cmd = *c;
        }

        // Grid fins next, when there is air to work with: their trim share plus whatever the
        // gimbals could not deliver.
        let mut fin_cmd = [0.0; N_FINS];
        if q_dyn > 300.0 {
            let want = fin_request + tau;
            let (cmd, delivered) = self.fin_deflections(want, q_dyn, self.diag.aero.fin_effect);
            fin_cmd = cmd;
            tau = want - delivered;
        }
        self.fin_cmd = fin_cmd;

        // Cold-gas thrusters take what is left.
        let lever = (RCS_LEVER_TOP - props.cg.z).max(10.0);
        let pitch_max = 2.0 * model::RCS_THRUST * lever;
        let roll_max = 2.0 * model::RCS_THRUST * RADIUS;
        self.rcs_torque = V3::new(tau.x.clamp(-pitch_max, pitch_max), tau.y.clamp(-pitch_max, pitch_max), tau.z.clamp(-roll_max, roll_max));
    }
}
