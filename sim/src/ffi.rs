//! C ABI for WebAssembly. The browser worker and the leaderboard server load the same
//! binary and drive it through these functions; data moves through linear memory.
//!
//! The telemetry block layout is mirrored in lib/sim/layout.ts. Change both together.

use std::cell::RefCell;

use crate::engines::EngineState;
use crate::model;
use crate::predict::{self, Point};
use crate::replay::{Input, InputLog};
use crate::sim::{Condition, Config, Outcome, Phase, Sim, VERSION};
use crate::vehicle::{self, N_ENGINES};

pub const TEL_LEN: usize = 240;
pub const ENGINE_BASE: usize = 96;
pub const PATH_MAX: usize = 600;

struct Handle {
    sim: Sim,
    tel: Vec<f64>,
    path: Vec<f64>,
    events: Vec<f64>,
    log: Vec<u8>,
}

thread_local! {
    static SIMS: RefCell<Vec<Option<Box<Handle>>>> = const { RefCell::new(Vec::new()) };
    static RESULT: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
}

fn with<R>(h: u32, f: impl FnOnce(&mut Handle) -> R) -> Option<R> {
    SIMS.with(|s| {
        let mut s = s.borrow_mut();
        s.get_mut(h as usize).and_then(|x| x.as_mut()).map(|x| f(x))
    })
}

fn seed(lo: u32, hi: u32) -> u64 {
    (hi as u64) << 32 | lo as u64
}

#[unsafe(no_mangle)]
pub extern "C" fn version() -> u32 {
    VERSION
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: u32) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len as usize);
    let p = v.as_mut_ptr();
    core::mem::forget(v);
    p
}

/// # Safety
/// `ptr` must come from `alloc(len)` and not be used afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: u32) {
    unsafe { drop(Vec::from_raw_parts(ptr, 0, len as usize)) };
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_new(seed_lo: u32, seed_hi: u32, condition: u32, assist: u32, tower_damaged: u32) -> u32 {
    let config = Config {
        seed: seed(seed_lo, seed_hi),
        condition: Condition::from_u8(condition as u8),
        assist: assist.min(2) as u8,
        tower_damaged: tower_damaged != 0,
    };
    let handle = Box::new(Handle { sim: Sim::new(config), tel: vec![0.0; TEL_LEN], path: Vec::new(), events: Vec::new(), log: Vec::new() });
    SIMS.with(|s| {
        let mut s = s.borrow_mut();
        if let Some(i) = s.iter().position(|x| x.is_none()) {
            s[i] = Some(handle);
            i as u32
        } else {
            s.push(Some(handle));
            (s.len() - 1) as u32
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_free(h: u32) {
    SIMS.with(|s| {
        if let Some(x) = s.borrow_mut().get_mut(h as usize) {
            *x = None;
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_set_input(h: u32, throttle: u32, pitch: i32, yaw: i32, aim_x: i32, aim_y: i32) {
    with(h, |x| {
        x.sim.set_input(Input {
            throttle: throttle.min(200) as u8,
            pitch: pitch.clamp(-100, 100) as i8,
            yaw: yaw.clamp(-100, 100) as i8,
            aim_x: aim_x.clamp(-100, 100) as i8,
            aim_y: aim_y.clamp(-100, 100) as i8,
            buttons: 0,
        })
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_press(h: u32, buttons: u32) {
    with(h, |x| x.sim.press(buttons as u8));
}

/// Runs up to `ticks` milliseconds of flight. Returns 1 when the run has finished.
#[unsafe(no_mangle)]
pub extern "C" fn sim_run(h: u32, ticks: u32) -> u32 {
    with(h, |x| {
        x.sim.run(ticks as u64);
        x.sim.finished() as u32
    })
    .unwrap_or(1)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_telemetry(h: u32) -> *const f64 {
    with(h, |x| {
        fill_telemetry(&x.sim, &mut x.tel);
        x.tel.as_ptr()
    })
    .unwrap_or(core::ptr::null())
}

/// Copies events from index `from` on; returns how many were written to the event buffer.
#[unsafe(no_mangle)]
pub extern "C" fn sim_events(h: u32, from: u32) -> u32 {
    with(h, |x| {
        x.events.clear();
        for e in x.sim.events.iter().skip(from as usize) {
            x.events.extend_from_slice(&[e.t, e.kind as u8 as f64, e.a, e.b]);
        }
        (x.events.len() / 4) as u32
    })
    .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_events_ptr(h: u32) -> *const f64 {
    with(h, |x| x.events.as_ptr()).unwrap_or(core::ptr::null())
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_log_len(h: u32) -> u32 {
    with(h, |x| {
        x.log = x.sim.log.encode();
        x.log.len() as u32
    })
    .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_log_ptr(h: u32) -> *const u8 {
    with(h, |x| x.log.as_ptr()).unwrap_or(core::ptr::null())
}

/// Switches a fresh sim to replaying an encoded input log. Returns 0 if the log is malformed.
///
/// # Safety
/// `ptr` must point to `len` readable bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sim_replay(h: u32, ptr: *const u8, len: u32) -> u32 {
    let bytes = unsafe { core::slice::from_raw_parts(ptr, len as usize) };
    let Some(log) = InputLog::decode(bytes) else { return 0 };
    with(h, |x| {
        x.sim.start_replay(log);
        1
    })
    .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_hash_lo(h: u32) -> u32 {
    with(h, |x| x.sim.hash() as u32).unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_hash_hi(h: u32) -> u32 {
    with(h, |x| (x.sim.hash() >> 32) as u32).unwrap_or(0)
}

/// HUD prediction. Fills the path buffer with points and returns the point count.
/// Buffer header (8 values): [count, end_x, end_y, end_z, in_box, fuel_margin_s, stop_if_lit_m, mode].
#[unsafe(no_mangle)]
pub extern "C" fn sim_predict(h: u32) -> u32 {
    with(h, |x| {
        let (pts, header) = hud_prediction(&x.sim);
        x.path.clear();
        x.path.extend_from_slice(&header);
        for p in pts.iter().take(PATH_MAX) {
            x.path.extend_from_slice(&[p.x, p.y, p.z]);
        }
        x.path[0] = pts.len().min(PATH_MAX) as f64;
        pts.len().min(PATH_MAX) as u32
    })
    .unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_path_ptr(h: u32) -> *const f64 {
    with(h, |x| x.path.as_ptr()).unwrap_or(core::ptr::null())
}

/// Re-simulates a submitted run to the end and returns a pointer to
/// [outcome, score_total, base, multiplier, centering, contact, attitude, fuel, load,
///  hash_lo, hash_hi, end_time, sensor_damaged, valid].
///
/// # Safety
/// `ptr` must point to `len` readable bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn verify(seed_lo: u32, seed_hi: u32, condition: u32, assist: u32, tower_damaged: u32, ptr: *const u8, len: u32) -> *const f64 {
    let bytes = unsafe { core::slice::from_raw_parts(ptr, len as usize) };
    let out = match InputLog::decode(bytes) {
        None => vec![0.0; 14],
        Some(log) => {
            let mut sim = Sim::new(Config {
                seed: seed(seed_lo, seed_hi),
                condition: Condition::from_u8(condition as u8),
                assist: assist.min(2) as u8,
                tower_damaged: tower_damaged != 0,
            });
            sim.start_replay(log);
            sim.run(700_000);
            let s = sim.score.unwrap_or_default();
            let hash = sim.hash();
            vec![
                sim.outcome as u8 as f64,
                s.total,
                s.base,
                s.multiplier,
                s.centering,
                s.contact,
                s.attitude,
                s.fuel,
                s.load,
                (hash & 0xffff_ffff) as f64,
                (hash >> 32) as f64,
                sim.t,
                sim.tower.sensor_damaged as u8 as f64,
                sim.finished() as u8 as f64,
            ]
        }
    };
    RESULT.with(|r| {
        *r.borrow_mut() = out;
        r.borrow().as_ptr()
    })
}

fn fill_telemetry(sim: &Sim, t: &mut [f64]) {
    let s = &sim.s;
    let up = sim.earth.up(s.p);
    let a = sim.diag.aero;
    let w = sim.wind.at(sim.altitude());
    let score = sim.score.unwrap_or_default();
    let pins = sim.pin_world();
    let vals: [f64; 96] = [
        sim.t,
        sim.phase as u8 as f64,
        sim.outcome as u8 as f64,
        s.p.x,
        s.p.y,
        s.p.z,
        s.v.x,
        s.v.y,
        s.v.z,
        s.q.w,
        s.q.x,
        s.q.y,
        s.q.z,
        s.w.x,
        s.w.y,
        s.w.z,
        sim.props.mass,
        sim.altitude(),
        s.v.norm(),
        a.mach,
        a.q,
        a.alpha,
        a.heat_flux,
        sim.tanks[vehicle::MAIN_LOX].mass,
        sim.tanks[vehicle::MAIN_CH4].mass,
        sim.tanks[vehicle::HEADER_LOX].mass,
        sim.settle,
        sim.hover_seconds(),
        sim.min_twr_three(),
        sim.tower.angle,
        sim.tower.rail_z,
        sim.tower.load[0],
        sim.tower.load[1],
        sim.committed as u8 as f64,
        sim.commit_open as u8 as f64,
        sim.g.commit_deadline,
        sim.health as f64,
        sim.g.decision as f64,
        sim.g.decision_engine as f64,
        if sim.g.decision != 0 { (5.0 - (sim.t - sim.g.decision_t)).max(0.0) } else { 0.0 },
        sim.diverted as u8 as f64,
        sim.ring_attached as u8 as f64,
        sim.fin[0],
        sim.fin[1],
        sim.fin[2],
        sim.fin[3],
        sim.props.cg.z,
        w.x,
        w.y,
        w.z,
        sim.diag.thrust,
        s.v.dot(up),
        (s.v - up * s.v.dot(up)).norm(),
        sim.earth.ground_range(s.p),
        score.total,
        score.centering,
        score.contact,
        score.attitude,
        score.fuel,
        score.load,
        score.multiplier,
        score.base,
        score.pin_offset,
        score.contact_speed,
        score.tilt_deg,
        score.spin_dps,
        score.hover_seconds,
        score.peak_load,
        sim.input.aim_x as f64 * 0.1,
        sim.input.aim_y as f64 * 0.1,
        sim.g.predicted.x,
        sim.g.predicted.y,
        sim.g.predicted.z,
        a.fin_effect,
        sim.fuel_out as u8 as f64,
        sim.tower.closing as u8 as f64,
        sim.tower.closed() as u8 as f64,
        (sim.tower.pin_contact[0] as u8 | (sim.tower.pin_contact[1] as u8) << 1) as f64,
        sim.g.lost_control as u8 as f64,
        sim.engines.burning_count() as f64,
        sim.g.throttle,
        sim.config.assist as f64,
        sim.config.condition as u8 as f64,
        sim.heat_peak,
        sim.max_q,
        sim.tilt(),
        sim.ullage as u8 as f64,
        sim.g.ignition_check,
        sim.g.axis_cmd.x,
        sim.g.axis_cmd.y,
        sim.g.axis_cmd.z,
        sim.tower.sensor_damaged as u8 as f64,
        sim.tower.damaged_at_start as u8 as f64,
        sim.g.dv_go.norm(),
        if sim.outcome != Outcome::Flying { sim.t - sim.outcome_t } else { 0.0 },
        sim.passed_arms as u8 as f64,
    ];
    t[..96].copy_from_slice(&vals);
    for (i, e) in sim.engines.e.iter().enumerate() {
        let k = ENGINE_BASE + i * 4;
        t[k] = e.state as u8 as f64;
        t[k + 1] = e.level;
        t[k + 2] = e.gimbal[0];
        t[k + 3] = e.gimbal[1];
    }
    let k = ENGINE_BASE + N_ENGINES * 4;
    t[k] = pins[0].x;
    t[k + 1] = pins[0].y;
    t[k + 2] = pins[0].z;
    t[k + 3] = pins[1].x;
    t[k + 4] = pins[1].y;
    t[k + 5] = pins[1].z;
    t[k + 6] = sim.tanks[vehicle::MAIN_LOX].fraction();
    t[k + 7] = sim.tanks[vehicle::MAIN_CH4].fraction();
    t[k + 8] = sim.tanks[vehicle::HEADER_LOX].fraction();
    t[k + 9] = sim.engines.e.iter().filter(|e| e.state == EngineState::Failed).count() as f64;
    t[k + 10] = sim.g.hold as u8 as f64;
    t[k + 11] = sim.frozen_physics as u8 as f64;
}

/// The HUD's guidance-computer readouts: the predicted path to zero speed, whether it ends
/// in the catch box, and the fuel margin in seconds of hover after a nominal landing.
fn hud_prediction(sim: &Sim) -> (Vec<crate::math::V3>, [f64; 8]) {
    let mut pts = Vec::with_capacity(PATH_MAX);
    let start = Point { p: sim.s.p, v: sim.s.v, m: sim.props.mass, t: sim.t };
    let earth = &sim.earth;
    let wind = &sim.wind;
    let rail = sim.tower.rail_z;
    let catch_z = sim.catch_cg_height();
    let mut header = [0.0; 8];
    let burning = sim.engines.burning_count() as f64;
    let mode;
    let end;
    let mut stop_if_lit = f64::NAN;
    match sim.phase {
        Phase::Flip | Phase::Boostback | Phase::Coast => {
            // Where the booster comes down if the burn stopped now, landing burn included.
            let coast = predict::coast_to(start, 2_000.0, 600.0, earth, wind, Some(&mut pts));
            let b = predict::retro_burn(coast, 13.0, model::LB_THROTTLE, 0.0, 1.0, earth, wind, Some(&mut pts));
            end = b.end.p;
            mode = 0.0;
        }
        Phase::Descent => {
            let b = predict::stop_if_lit_now(start, model::LB_THROTTLE, 1.0, earth, wind);
            stop_if_lit = earth.altitude(b.end.p) - catch_z;
            if sim.altitude() < 9_000.0 && sim.config.assist > 0 {
                // The hoverslam cue: where 13 engines lit now would bring it to rest.
                predict::retro_burn(start, 13.0, model::LB_THROTTLE, model::START_DELAY + model::START_RAMP * 0.5, 1.0, earth, wind, Some(&mut pts));
                end = b.end.p;
                mode = 1.0;
            } else {
                let coast = predict::coast_to(start, 2_000.0, 600.0, earth, wind, Some(&mut pts));
                let b = predict::retro_burn(coast, 13.0, model::LB_THROTTLE, 0.0, 1.0, earth, wind, Some(&mut pts));
                end = b.end.p;
                mode = 0.0;
            }
        }
        Phase::LandingBurn | Phase::Final => {
            let level = sim.g.throttle;
            let b = predict::retro_burn(start, burning.max(1.0), level, 0.0, 0.3, earth, wind, Some(&mut pts));
            end = b.end.p;
            mode = 2.0;
        }
        _ => {
            end = sim.s.p;
            mode = 3.0;
        }
    }
    let lateral = end.hnorm();
    let in_box = match mode as u8 {
        0 => lateral < 1_500.0 && sim.committed,
        1 | 2 => lateral < 4.0 && (earth.altitude(end) - catch_z).abs() < 25.0 + rail * 0.0,
        _ => false,
    } && !sim.diverted;
    // Fuel margin: hover time left after a nominal landing from this exact state.
    let fuel = if matches!(sim.phase, Phase::Final | Phase::Caught | Phase::Done) {
        sim.hover_seconds()
    } else {
        let need = if sim.phase == Phase::LandingBurn {
            // The rest of the 13-engine braking plus the three-engine finish.
            let b = predict::retro_burn(start, 13.0, sim.g.throttle.max(model::THROTTLE_MIN), 0.0, model::LB_GATE_SPEED, earth, wind, None);
            b.used + 3.0 * 0.5 * crate::engines::MDOT_FULL * (model::LB_GATE_HEIGHT / (model::LB_GATE_SPEED * 0.5) + 4.0)
        } else {
            predict::nominal_landing_prop(start, rail, earth, wind)
        };
        let mdot_hover = 3.0 * 0.45 * crate::engines::MDOT_FULL;
        let mr = model::MIXTURE_RATIO;
        let lox_avail = if sim.feed_header { sim.tanks[vehicle::HEADER_LOX].mass } else { model::HEADER_LOX_CAPACITY };
        let ch4_avail = sim.tanks[vehicle::MAIN_CH4].mass - if sim.phase == Phase::Boostback || sim.phase == Phase::Flip {
            // Methane the rest of the boostback will burn.
            let used = sim.props.mass * (1.0 - crate::math::exp(-sim.g.dv_go.norm() / (model::ISP_VAC * model::G0)));
            used / (1.0 + mr)
        } else {
            0.0
        };
        let lox_left = lox_avail - need * mr / (1.0 + mr);
        let ch4_left = ch4_avail - need / (1.0 + mr);
        (lox_left / (mdot_hover * mr / (1.0 + mr))).min(ch4_left / (mdot_hover / (1.0 + mr)))
    };
    header[0] = pts.len() as f64;
    header[1] = end.x;
    header[2] = end.y;
    header[3] = end.z;
    header[4] = in_box as u8 as f64;
    header[5] = fuel;
    header[6] = stop_if_lit;
    header[7] = mode;
    // Keep the path light: thin long coasts to at most PATH_MAX points.
    if pts.len() > PATH_MAX {
        let step = pts.len() as f64 / PATH_MAX as f64;
        pts = (0..PATH_MAX).map(|i| pts[(i as f64 * step) as usize]).collect();
    }
    (pts, header)
}
