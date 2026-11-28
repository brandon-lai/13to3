//! Raptor engine model: 33 engines, each with its own start sequence, throttle and gimbal.
//!
//! Thrust follows the ideal-nozzle relation T = T_vac - p_ambient * A_exit, so the same engine
//! gives 2.26 MN at sea level and 2.39 MN in vacuum for one propellant flow. The exit area is
//! derived from the published sea-level and vacuum specific impulses.

use crate::math::{approach, sqrt, V3, DEG};
use crate::model;
use crate::rng::Rng;
use crate::vehicle::{engine_layout, EngineMount, Ring, N_ENGINES};

/// Vacuum thrust of one engine at full throttle (N).
pub const T_VAC: f64 = model::THRUST_SL * model::ISP_VAC / model::ISP_SL;
/// Nozzle exit area implied by the sea-level and vacuum figures (m^2).
pub const A_EXIT: f64 = (T_VAC - model::THRUST_SL) / 101_325.0;
/// Propellant flow of one engine at full throttle (kg/s).
pub const MDOT_FULL: f64 = T_VAC / (model::ISP_VAC * model::G0);
pub const GIMBAL_MAX: f64 = model::GIMBAL_MAX * DEG;
const GIMBAL_RATE: f64 = model::GIMBAL_RATE * DEG;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum EngineState {
    Off = 0,
    Starting = 1,
    Running = 2,
    Stopping = 3,
    Failed = 4,
}

#[derive(Clone, Copy, Debug)]
pub struct Engine {
    pub mount: EngineMount,
    pub state: EngineState,
    pub timer: f64,
    /// Fraction of full propellant flow actually burning.
    pub level: f64,
    pub throttle_cmd: f64,
    /// Thrust vector tilt toward body +X and +Y (rad).
    pub gimbal: [f64; 2],
    pub gimbal_cmd: [f64; 2],
    /// Thrust multiplier at fixed flow (1.0 nominal, below 1 means weak).
    pub perf: f64,
    /// The next start of this engine will fail, decided when the start is commanded.
    pub doomed: bool,
    pub starts: u32,
    /// Shut down because its propellant supply ran dry.
    pub starved: bool,
}

impl Engine {
    pub fn gimbaled(&self) -> bool {
        self.mount.ring != Ring::Outer
    }

    pub fn lit(&self) -> bool {
        matches!(self.state, EngineState::Starting | EngineState::Running | EngineState::Stopping) && self.level > 0.0
    }

    pub fn burning(&self) -> bool {
        matches!(self.state, EngineState::Starting | EngineState::Running)
    }

    /// Thrust (N) at ambient pressure `p` (Pa).
    pub fn thrust(&self, p: f64) -> f64 {
        if self.level <= 0.0 {
            return 0.0;
        }
        // Back-pressure loss grows in as chamber pressure builds during start-up.
        let deficit = p * A_EXIT * (self.level / 0.3).min(1.0);
        (self.perf * self.level * T_VAC - deficit).max(0.0)
    }

    pub fn mdot(&self) -> f64 {
        self.level * MDOT_FULL
    }

    /// Unit thrust direction in body axes.
    pub fn direction(&self) -> V3 {
        let (sx, sy) = (crate::math::sin(self.gimbal[0]), crate::math::sin(self.gimbal[1]));
        V3::new(sx, sy, sqrt((1.0 - sx * sx - sy * sy).max(0.0)))
    }

    /// Where the thrust acts, in body axes.
    pub fn pivot(&self) -> V3 {
        V3::new(self.mount.x, self.mount.y, model::GIMBAL_POINT_Z)
    }
}

#[derive(Clone, Debug)]
pub struct Engines {
    pub e: [Engine; N_ENGINES],
    rng: Rng,
    /// Probability any start fails before settling and damage penalties.
    pub base_fail: f64,
    /// Engine index and start number that is scripted to fail on a bad day.
    pub scripted_failure: Option<(usize, u32)>,
    /// Engines that failed to light since the guidance last looked.
    pub new_failures: u32,
}

impl Engines {
    pub fn new(seed: u64, spread: f64, bias: f64, base_fail: f64) -> Engines {
        let mut perf_rng = Rng::stream(seed, 0x50_45_52_46);
        let layout = engine_layout();
        let mut e = [Engine {
            mount: layout[0],
            state: EngineState::Off,
            timer: 0.0,
            level: 0.0,
            throttle_cmd: 0.0,
            gimbal: [0.0; 2],
            gimbal_cmd: [0.0; 2],
            perf: 1.0,
            doomed: false,
            starts: 0,
            starved: false,
        }; N_ENGINES];
        for (i, eng) in e.iter_mut().enumerate() {
            eng.mount = layout[i];
            eng.perf = 1.0 - bias + spread * perf_rng.gauss();
        }
        Engines { e, rng: Rng::stream(seed, 0x52_45_4C_49), base_fail, scripted_failure: None, new_failures: 0 }
    }

    /// Commands a start. `extra_fail` adds the settling and heat-damage penalties.
    pub fn start(&mut self, i: usize, throttle: f64, extra_fail: f64) {
        let eng = &mut self.e[i];
        if eng.mount.ring == Ring::Outer || eng.state == EngineState::Failed || eng.burning() {
            return;
        }
        eng.starts += 1;
        let p = (self.base_fail + extra_fail).clamp(0.0, 0.95);
        let roll = self.rng.uniform();
        let scripted = matches!(self.scripted_failure, Some((k, n)) if k == i && n == eng.starts);
        eng.doomed = scripted || roll < p;
        eng.state = EngineState::Starting;
        eng.timer = 0.0;
        eng.throttle_cmd = throttle;
        eng.starved = false;
    }

    pub fn stop(&mut self, i: usize) {
        let eng = &mut self.e[i];
        if eng.burning() {
            eng.state = EngineState::Stopping;
            eng.timer = 0.0;
        }
    }

    /// Advances start sequences, throttles and gimbals by `dt`.
    pub fn step(&mut self, dt: f64) {
        for eng in self.e.iter_mut() {
            eng.timer += dt;
            match eng.state {
                EngineState::Off | EngineState::Failed => eng.level = 0.0,
                EngineState::Starting => {
                    if eng.timer >= model::START_DELAY {
                        if eng.doomed {
                            eng.state = EngineState::Failed;
                            eng.level = 0.0;
                            self.new_failures += 1;
                        } else {
                            let target = eng.throttle_cmd.clamp(model::THROTTLE_MIN, 1.0);
                            eng.level = approach(eng.level, target, dt / model::START_RAMP);
                            if eng.level >= target - 1e-9 {
                                eng.state = EngineState::Running;
                            }
                        }
                    }
                }
                EngineState::Running => {
                    let target = eng.throttle_cmd.clamp(model::THROTTLE_MIN, 1.0);
                    eng.level = approach(eng.level, target, model::THROTTLE_RATE * dt);
                }
                EngineState::Stopping => {
                    eng.level = approach(eng.level, 0.0, dt / model::SHUTDOWN_TIME);
                    if eng.level <= 0.0 {
                        eng.state = EngineState::Off;
                    }
                }
            }
            if eng.gimbaled() {
                let step = GIMBAL_RATE * dt;
                eng.gimbal[0] = approach(eng.gimbal[0], eng.gimbal_cmd[0], step);
                eng.gimbal[1] = approach(eng.gimbal[1], eng.gimbal_cmd[1], step);
                let n = sqrt(eng.gimbal[0] * eng.gimbal[0] + eng.gimbal[1] * eng.gimbal[1]);
                if n > GIMBAL_MAX {
                    eng.gimbal[0] *= GIMBAL_MAX / n;
                    eng.gimbal[1] *= GIMBAL_MAX / n;
                }
            }
        }
    }

    /// Cuts every burning engine at once because its feed ran dry.
    pub fn starve(&mut self) {
        for eng in self.e.iter_mut() {
            if eng.burning() || eng.state == EngineState::Stopping {
                eng.state = EngineState::Off;
                eng.level = 0.0;
                eng.starved = true;
            }
        }
    }

    pub fn total_mdot(&self) -> f64 {
        self.e.iter().map(|e| e.mdot()).sum()
    }

    pub fn burning_count(&self) -> usize {
        self.e.iter().filter(|e| e.burning()).count()
    }

    pub fn running_count(&self) -> usize {
        self.e.iter().filter(|e| e.state == EngineState::Running).count()
    }

    pub fn available(&self, i: usize) -> bool {
        self.e[i].state != EngineState::Failed && self.e[i].mount.ring != Ring::Outer
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derived_engine_numbers() {
        assert!((T_VAC - 2_393_450.0).abs() < 100.0, "{T_VAC}");
        assert!((A_EXIT - 1.3615).abs() < 0.001, "{A_EXIT}");
        let isp_sl = model::THRUST_SL / (MDOT_FULL * model::G0);
        assert!((isp_sl - model::ISP_SL).abs() < 1e-6);
    }

    #[test]
    fn start_sequence_reaches_commanded_thrust() {
        let mut en = Engines::new(1, 0.0, 0.0, 0.0);
        en.start(0, 0.8, 0.0);
        let mut t = 0.0;
        while t < model::START_DELAY + model::START_RAMP + 0.5 {
            en.step(0.001);
            t += 0.001;
        }
        assert_eq!(en.e[0].state, EngineState::Running);
        assert!((en.e[0].level - 0.8).abs() < 1e-9);
        assert!((en.e[0].thrust(0.0) - 0.8 * T_VAC).abs() < 1.0);
    }

    #[test]
    fn outer_ring_never_relights() {
        let mut en = Engines::new(1, 0.0, 0.0, 0.0);
        en.start(20, 1.0, 0.0);
        assert_eq!(en.e[20].state, EngineState::Off);
    }

    #[test]
    fn scripted_failure_fails_that_start() {
        let mut en = Engines::new(1, 0.0, 0.0, 0.0);
        en.scripted_failure = Some((5, 1));
        en.start(5, 1.0, 0.0);
        for _ in 0..3000 {
            en.step(0.001);
        }
        assert_eq!(en.e[5].state, EngineState::Failed);
        assert_eq!(en.new_failures, 1);
    }
}
