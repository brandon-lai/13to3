//! Fast point-mass predictors for guidance and the HUD.
//!
//! These integrate translation only (gravity, Earth rotation, the mean wind profile and
//! engines-first axial drag), at a coarse step, from a copy of the state. The guidance uses
//! them deterministically inside the simulation; the HUD calls them between frames.

use crate::aero::{axial_coefficient, BASE_AREA};
use crate::atmosphere::air;
use crate::earth::Earth;
use crate::engines::{A_EXIT, MDOT_FULL, T_VAC};
use crate::math::V3;
use crate::model;
use crate::wind::Wind;

#[derive(Clone, Copy, Debug)]
pub struct Point {
    pub p: V3,
    pub v: V3,
    pub m: f64,
    pub t: f64,
}

fn drag_accel(p: V3, v: V3, m: f64, earth: &Earth, wind: &Wind, thrust: f64) -> V3 {
    let h = earth.altitude(p);
    if h > 120_000.0 {
        return V3::ZERO;
    }
    let a = air(h);
    let va = v - wind.mean(h);
    let s = va.norm();
    if s < 0.1 || a.density < 1e-10 {
        return V3::ZERO;
    }
    let q = 0.5 * a.density * s * s;
    let block = 1.0 + model::RETRO_DRAG_K * thrust / (q * BASE_AREA);
    // Body drag is shielded by the plume; the grid fins sit out in the free stream.
    let area = BASE_AREA * axial_coefficient(s / a.sound) / block + 4.0 * crate::aero::FIN_AREA * model::FIN_CA;
    va * (-q * area / (m * s))
}

/// Coasts with engines off until altitude `h_stop`, or for at most `t_max` seconds.
pub fn coast_to(start: Point, h_stop: f64, t_max: f64, earth: &Earth, wind: &Wind, mut path: Option<&mut Vec<V3>>) -> Point {
    let mut x = start;
    let mut elapsed = 0.0;
    while elapsed < t_max {
        let h = earth.altitude(x.p);
        if h <= h_stop && x.v.dot(earth.up(x.p)) < 0.0 {
            break;
        }
        let dt = if h > 60_000.0 { 1.0 } else if h > 15_000.0 { 0.5 } else { 0.2 };
        // Midpoint step.
        let a1 = earth.acceleration(x.p, x.v) + drag_accel(x.p, x.v, x.m, earth, wind, 0.0);
        let pm = x.p + x.v * (dt * 0.5);
        let vm = x.v + a1 * (dt * 0.5);
        let a2 = earth.acceleration(pm, vm) + drag_accel(pm, vm, x.m, earth, wind, 0.0);
        let p_next = x.p + vm * dt;
        let v_next = x.v + a2 * dt;
        // Land exactly on the stop altitude.
        let h_next = earth.altitude(p_next);
        if h_next < h_stop && h > h_stop {
            let f = (h - h_stop) / (h - h_next);
            x.p = x.p + (p_next - x.p) * f;
            x.v = x.v + (v_next - x.v) * f;
            x.t += dt * f;
            if let Some(path) = path.as_deref_mut() {
                path.push(x.p);
            }
            break;
        }
        x.p = p_next;
        x.v = v_next;
        x.t += dt;
        elapsed += dt;
        if let Some(path) = path.as_deref_mut() {
            path.push(x.p);
        }
    }
    x
}

/// Result of a simulated retrograde burn.
#[derive(Clone, Copy, Debug)]
pub struct Burn {
    pub end: Point,
    /// Propellant used (kg).
    pub used: f64,
    /// True if speed reached `v_end` before the ground.
    pub stopped: bool,
}

/// Lights `n` engines after `delay` seconds and burns retrograde at `level` until the speed
/// falls to `v_end` or the booster reaches the ground.
pub fn retro_burn(start: Point, n: f64, level: f64, delay: f64, v_end: f64, earth: &Earth, wind: &Wind, mut path: Option<&mut Vec<V3>>) -> Burn {
    let mut x = start;
    let mut used = 0.0;
    let dt = 0.05;
    let mut t = 0.0;
    loop {
        let h = earth.altitude(x.p);
        if h <= 0.0 {
            return Burn { end: x, used, stopped: false };
        }
        let speed = x.v.norm();
        if t > delay && speed <= v_end {
            return Burn { end: x, used, stopped: true };
        }
        if t > 120.0 {
            return Burn { end: x, used, stopped: false };
        }
        let ramp = if t < delay { 0.0 } else { ((t - delay) / model::START_RAMP * 2.0).min(1.0) };
        let p_amb = air(h).pressure;
        let thrust = n * (level * T_VAC - p_amb * A_EXIT).max(0.0) * ramp;
        let mdot = n * level * MDOT_FULL * ramp;
        let dir = if speed > 0.1 { -x.v / speed } else { earth.up(x.p) };
        let a = earth.acceleration(x.p, x.v) + drag_accel(x.p, x.v, x.m, earth, wind, thrust) + dir * (thrust / x.m);
        x.v += a * dt;
        x.p += x.v * dt;
        x.m -= mdot * dt;
        used += mdot * dt;
        x.t += dt;
        t += dt;
        if let Some(path) = path.as_deref_mut() {
            path.push(x.p);
        }
    }
}

/// Upward acceleration that brakes at a constant rate to `v_gate` at height `gate_h` (gravity
/// not included), the landing guidance's vertical law.
pub fn vertical_brake_need(h: f64, sink: f64, gate_h: f64, v_gate: f64) -> f64 {
    if sink > v_gate { (sink * sink - v_gate * v_gate) / (2.0 * (h - gate_h).max(30.0)) } else { (sink - v_gate) * 0.8 }
}

/// Seconds a constant-rate brake from `sink` takes to reach the gate at `v_gate`.
pub fn time_to_gate(h: f64, sink: f64, gate_h: f64, v_gate: f64) -> f64 {
    2.0 * (h - gate_h).max(0.0) / (sink.max(1.0) + v_gate)
}

/// Where the landing burn will bring the booster to rest sideways, mirroring the guidance:
/// vertically it brakes at a constant rate to the gate, and sideways at the constant rate
/// that has it stopped `settle` seconds before the gate, so it can stand upright before ten
/// engines shut down. Sideways braking never exceeds `share` of the tilt limit.
pub fn landing_rest(start: Point, gate_h: f64, max_tilt: f64, settle: f64, earth: &Earth, wind: &Wind) -> Point {
    let dt = 0.05;
    let delay = model::START_DELAY + model::START_RAMP * 0.5;
    let tan = crate::math::tan(max_tilt) * model::LB_PREDICT_SHARE;
    let step = |x: &mut Point, t: f64, lateral: &mut dyn FnMut(&Point, f64, V3, f64) -> V3| -> bool {
        let h = earth.altitude(x.p);
        if h <= gate_h {
            return false;
        }
        let up = earth.up(x.p);
        let g = earth.acceleration(x.p, x.v);
        let lit = t > delay;
        let mut drag = drag_accel(x.p, x.v, x.m, earth, wind, if lit { 1e7 } else { 0.0 });
        let mut a = g;
        if lit {
            // The plume shields the body; the small sideways push it leaves is ignored.
            drag = up * drag.dot(up);
            let sink = -x.v.dot(up);
            let a_v = (vertical_brake_need(h, sink, gate_h, model::LB_GATE_SPEED) - g.dot(up)).clamp(5.0, 70.0);
            a += up * a_v + lateral(x, t, up, a_v);
        }
        a += drag;
        x.v += a * dt;
        x.p += x.v * dt;
        x.t += dt;
        true
    };
    // Pass 1: the vertical alone times the gate.
    let mut x = start;
    let mut t = 0.0;
    while t < 60.0 && step(&mut x, t, &mut |_, _, _, _| V3::ZERO) {
        t += dt;
    }
    let t_gate = t;
    // Pass 2: sideways braking at the rate that finishes early.
    let mut x = start;
    let mut t = 0.0;
    let mut rate: Option<f64> = None;
    let mut stopped = false;
    while t < 60.0 && !stopped {
        let moving = step(&mut x, t, &mut |x: &Point, t: f64, up: V3, a_v: f64| {
            let vh = x.v - up * x.v.dot(up);
            let s = vh.norm();
            if s < 1e-6 {
                return V3::ZERO;
            }
            let b = *rate.get_or_insert_with(|| s / (t_gate - settle - t).max(1.0));
            -vh * (b.min(a_v * tan).min(s / dt) / s)
        });
        t += dt;
        let up = earth.up(x.p);
        stopped = !moving || (t > delay + dt && (x.v - up * x.v.dot(up)).norm() < 0.2);
    }
    x
}

/// Altitude at which a 13-engine burn lit now (after the start delay) would slow the booster
/// to `v_gate`, and the propellant it would take.
pub fn stop_if_lit_now(start: Point, level: f64, v_gate: f64, earth: &Earth, wind: &Wind) -> Burn {
    let delay = model::START_DELAY + model::START_RAMP * 0.5;
    retro_burn(start, 13.0, level, delay, v_gate, earth, wind, None)
}

/// Propellant a nominal landing from this state would use: coast to the planned ignition,
/// 13 engines to the gate, then three to the arms.
pub fn nominal_landing_prop(start: Point, arm_height: f64, earth: &Earth, wind: &Wind) -> f64 {
    // Find the ignition altitude by bisection on the stop height of a 13-engine burn.
    let target = arm_height + model::LB_GATE_HEIGHT;
    let coast_from = if earth.altitude(start.p) > 12_000.0 { coast_to(start, 12_000.0, 400.0, earth, wind, None) } else { start };
    let mut lo = 0.0;
    let mut hi = earth.altitude(coast_from.p).min(12_000.0);
    let mut best = None;
    for _ in 0..14 {
        let mid = 0.5 * (lo + hi);
        let ign = coast_to(coast_from, mid, 400.0, earth, wind, None);
        let b = stop_if_lit_now(ign, model::LB_THROTTLE, model::LB_GATE_SPEED, earth, wind);
        let stop_h = earth.altitude(b.end.p);
        if b.stopped && stop_h >= target {
            hi = mid;
            best = Some(b);
        } else {
            lo = mid;
        }
    }
    let thirteen = best.map(|b| b.used).unwrap_or(f64::INFINITY);
    // Three engines from the gate to the arms: decelerate, then a slow final descent.
    let m = start.m - thirteen.min(start.m * 0.5);
    let weight = m * 9.79;
    let three_level = ((weight * 1.25 / 3.0 + 101_325.0 * A_EXIT) / T_VAC).clamp(model::THROTTLE_MIN, 1.0);
    let t_three = model::LB_GATE_HEIGHT / (model::LB_GATE_SPEED * 0.5) + 4.0;
    thirteen + 3.0 * three_level * MDOT_FULL * t_three
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vacuum_coast_matches_ballistics() {
        let earth = Earth::default();
        let wind = Wind::calm();
        let start = Point { p: V3::new(0.0, 0.0, 150_000.0), v: V3::new(0.0, 0.0, 500.0), m: 300_000.0, t: 0.0 };
        let apex = coast_to(start, 150_000.0, 200.0, &earth, &wind, None);
        // Up and back down to the same height takes about 2 v / g in near vacuum.
        let g = earth.gravity(V3::new(0.0, 0.0, 150_000.0)).norm();
        assert!((apex.t - 2.0 * 500.0 / g).abs() < 3.0, "t = {}", apex.t);
    }

    #[test]
    fn a_late_light_cannot_stop_in_time() {
        let earth = Earth::default();
        let wind = Wind::calm();
        let start = Point { p: V3::new(0.0, 0.0, 300.0), v: V3::new(0.0, 0.0, -300.0), m: 340_000.0, t: 0.0 };
        let b = stop_if_lit_now(start, 0.62, 60.0, &earth, &wind);
        assert!(!b.stopped);
    }
}
