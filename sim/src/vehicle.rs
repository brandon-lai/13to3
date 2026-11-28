//! The booster's layout, propellant tanks and mass properties.
//!
//! Body frame: origin on the axis at the nozzle exit plane, +Z up the booster toward the top,
//! +X through catch pin A, +Y completing a right-handed set. Pin B sits on -X. Grid fins sit
//! in two pairs, 30 degrees either side of each pin.

use crate::math::{cos, sin, sqrt, tanh, Sym3, V3, DEG, PI};
use crate::model;

pub const N_ENGINES: usize = 33;
pub const N_GIMBALED: usize = 13;
pub const N_FINS: usize = 4;
pub const N_TANKS: usize = 3;
pub const RADIUS: f64 = model::DIAMETER * 0.5;

/// First root of J1'(x) = 0, the cylinder's first lateral slosh mode.
const XI: f64 = 1.841_2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ring {
    Center,
    Inner,
    Outer,
}

#[derive(Clone, Copy, Debug)]
pub struct EngineMount {
    pub ring: Ring,
    /// Nozzle centre in the body XY plane (m).
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct FinMount {
    pub azimuth: f64,
    /// Centre of pressure in body coordinates.
    pub pos: V3,
    /// Radial unit vector (the fin's hinge axis).
    pub radial: V3,
    /// Tangential unit vector (the direction its normal force acts).
    pub tangential: V3,
}

pub fn engine_layout() -> [EngineMount; N_ENGINES] {
    let mut out = [EngineMount { ring: Ring::Outer, x: 0.0, y: 0.0 }; N_ENGINES];
    let mut k = 0;
    for i in 0..3 {
        let a = (90.0 + 120.0 * i as f64) * DEG;
        out[k] = EngineMount { ring: Ring::Center, x: model::RING_CENTER_R * cos(a), y: model::RING_CENTER_R * sin(a) };
        k += 1;
    }
    for i in 0..10 {
        let a = (18.0 + 36.0 * i as f64) * DEG;
        out[k] = EngineMount { ring: Ring::Inner, x: model::RING_INNER_R * cos(a), y: model::RING_INNER_R * sin(a) };
        k += 1;
    }
    for i in 0..20 {
        let a = (9.0 + 18.0 * i as f64) * DEG;
        out[k] = EngineMount { ring: Ring::Outer, x: model::RING_OUTER_R * cos(a), y: model::RING_OUTER_R * sin(a) };
        k += 1;
    }
    out
}

pub fn fin_layout() -> [FinMount; N_FINS] {
    let half = model::GRIDFIN_PAIR_ANGLE * 0.5;
    let azimuths = [half, -half, 180.0 - half, 180.0 + half];
    let r = RADIUS + model::GRIDFIN_SPAN * 0.5;
    let mut out = [FinMount { azimuth: 0.0, pos: V3::ZERO, radial: V3::X, tangential: V3::Y }; N_FINS];
    for (i, a) in azimuths.iter().enumerate() {
        let az = a * DEG;
        let radial = V3::new(cos(az), sin(az), 0.0);
        out[i] = FinMount {
            azimuth: az,
            pos: V3::new(r * radial.x, r * radial.y, model::GRIDFIN_Z),
            radial,
            tangential: V3::new(-radial.y, radial.x, 0.0),
        };
    }
    out
}

/// Contact points under the two catch pins, in body coordinates.
pub fn pin_points() -> [V3; 2] {
    let r = RADIUS + model::PIN_LENGTH * 0.6;
    [V3::new(r, 0.0, model::PIN_Z - 0.15), V3::new(-r, 0.0, model::PIN_Z - 0.15)]
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Prop {
    Lox,
    Ch4,
}

#[derive(Clone, Copy, Debug)]
pub struct Tank {
    pub prop: Prop,
    pub radius: f64,
    pub bottom: f64,
    pub density: f64,
    pub capacity: f64,
    pub mass: f64,
    /// First lateral slosh mode: displacement and velocity of the slosh mass (body X, Y).
    pub slosh_d: [f64; 2],
    pub slosh_v: [f64; 2],
}

/// The slosh mode of one tank at its current fill and axial acceleration.
#[derive(Clone, Copy, Debug, Default)]
pub struct SloshMode {
    pub mass: f64,
    pub omega: f64,
    /// Height of the slosh mass above the body origin.
    pub z: f64,
}

impl Tank {
    pub fn fill_height(&self) -> f64 {
        self.mass / (self.density * PI * self.radius * self.radius)
    }

    pub fn fraction(&self) -> f64 {
        if self.capacity > 0.0 { self.mass / self.capacity } else { 0.0 }
    }

    /// Spring-mass equivalent of the first slosh mode for a flat-bottomed upright cylinder
    /// (Abramson, NASA SP-106). `f_axial` is the specific force along +Z (m/s^2).
    pub fn slosh_mode(&self, f_axial: f64) -> SloshMode {
        let h = self.fill_height();
        if self.mass < 1.0 || h < 1e-3 {
            return SloshMode::default();
        }
        let r = self.radius;
        let th = tanh(XI * h / r);
        let ratio = (2.0 * r / (XI * (XI * XI - 1.0) * h)) * th;
        let mass = self.mass * ratio.min(0.95);
        let omega = if f_axial > 1e-3 { sqrt(f_axial * XI / r * th) } else { 0.0 };
        let z = self.bottom + h - (r / XI) * tanh(XI * h / (2.0 * r));
        SloshMode { mass, omega, z }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct MassProps {
    pub mass: f64,
    pub cg: V3,
    pub inertia: Sym3,
    pub inv_inertia: Sym3,
}

/// Mass, first moment and second moment about the body origin of a set of mass elements.
#[derive(Clone, Copy, Debug, Default)]
struct Moments {
    mass: f64,
    first: V3,
    second: Sym3,
}

impl Moments {
    fn add(&mut self, m: f64, at: V3, own: Sym3) {
        self.mass += m;
        self.first += at * m;
        self.second = self.second.add(own).add(Sym3::point(m, at));
    }
    fn merge(&mut self, o: &Moments) {
        self.mass += o.mass;
        self.first += o.first;
        self.second = self.second.add(o.second);
    }
    fn props(&self) -> MassProps {
        let cg = self.first / self.mass;
        let shift = Sym3::point(self.mass, cg);
        let inertia = Sym3 {
            xx: self.second.xx - shift.xx,
            yy: self.second.yy - shift.yy,
            zz: self.second.zz - shift.zz,
            xy: self.second.xy - shift.xy,
            xz: self.second.xz - shift.xz,
            yz: self.second.yz - shift.yz,
        };
        MassProps { mass: self.mass, cg, inertia, inv_inertia: inertia.inverse() }
    }
}

fn thin_shell(m: f64, r: f64, len: f64) -> Sym3 {
    let lateral = m * (r * r / 2.0 + len * len / 12.0);
    Sym3::diag(lateral, lateral, m * r * r)
}

fn solid_cylinder(m: f64, r: f64, len: f64, spins: bool) -> Sym3 {
    let lateral = m * (3.0 * r * r + len * len) / 12.0;
    Sym3::diag(lateral, lateral, if spins { m * r * r / 2.0 } else { 0.0 })
}

/// Fixed structure: everything except propellant and the hot-stage ring.
#[derive(Clone, Debug)]
pub struct Structure {
    dry: Moments,
    ring: Moments,
}

impl Structure {
    pub fn new() -> Structure {
        let mut dry = Moments::default();
        for e in engine_layout() {
            dry.add(model::ENGINE_MASS, V3::new(e.x, e.y, model::ENGINE_CG_Z), Sym3::diag(600.0, 600.0, 300.0));
        }
        dry.add(model::AFT_MASS, V3::new(0.0, 0.0, 3.5), solid_cylinder(model::AFT_MASS, RADIUS, 2.0, true));
        let tank_len = model::LENGTH - model::HSR_HEIGHT - 5.0;
        dry.add(model::TANK_MASS, V3::new(0.0, 0.0, 5.0 + tank_len * 0.5), thin_shell(model::TANK_MASS, RADIUS, tank_len));
        dry.add(model::DOWNCOMER_MASS, V3::new(0.0, 0.0, 30.0), solid_cylinder(model::DOWNCOMER_MASS, 0.9, 50.0, true));
        dry.add(model::MISC_MASS, V3::new(0.0, 0.0, 52.0), solid_cylinder(model::MISC_MASS, RADIUS * 0.8, 20.0, true));
        for f in fin_layout() {
            dry.add(model::GRIDFIN_MASS, f.pos, Sym3::diag(2000.0, 2000.0, 2000.0));
        }
        let fins_and_engines = N_ENGINES as f64 * model::ENGINE_MASS + N_FINS as f64 * model::GRIDFIN_MASS;
        let listed = fins_and_engines + model::AFT_MASS + model::TANK_MASS + model::DOWNCOMER_MASS + model::MISC_MASS;
        debug_assert!((listed - model::DRY_MASS).abs() < 1.0, "structure sums to {listed}");

        let mut ring = Moments::default();
        let z = model::LENGTH - model::HSR_HEIGHT * 0.5;
        ring.add(model::HSR_MASS, V3::new(0.0, 0.0, z), thin_shell(model::HSR_MASS, RADIUS, model::HSR_HEIGHT));
        Structure { dry, ring }
    }

    /// Mass properties of the rigid part: structure, ring if attached, and non-sloshing propellant.
    /// Returns the slosh modes so the caller can integrate them.
    pub fn props(&self, tanks: &[Tank; N_TANKS], ring_attached: bool, f_axial: f64) -> (MassProps, [SloshMode; N_TANKS]) {
        let mut m = self.dry;
        if ring_attached {
            m.merge(&self.ring);
        }
        let mut modes = [SloshMode::default(); N_TANKS];
        for (i, t) in tanks.iter().enumerate() {
            if t.mass < 1.0 {
                continue;
            }
            let h = t.fill_height();
            let mode = t.slosh_mode(f_axial.max(0.0));
            let rigid = t.mass - mode.mass;
            m.add(rigid, V3::new(0.0, 0.0, t.bottom + h * 0.5), solid_cylinder(rigid, t.radius, h, false));
            // The slosh mass is carried as a point at its displaced position.
            m.add(mode.mass, V3::new(t.slosh_d[0], t.slosh_d[1], mode.z), Sym3::default());
            modes[i] = mode;
        }
        (m.props(), modes)
    }
}

impl Default for Structure {
    fn default() -> Self {
        Structure::new()
    }
}

pub fn tanks_at_separation() -> [Tank; N_TANKS] {
    let lox = |capacity: f64, mass: f64, radius: f64, bottom: f64| Tank {
        prop: Prop::Lox,
        radius,
        bottom,
        density: model::LOX_DENSITY,
        capacity,
        mass,
        slosh_d: [0.0; 2],
        slosh_v: [0.0; 2],
    };
    [
        lox(model::PROP_LIFTOFF_LOX, model::SEP_LOX, model::TANK_RADIUS, model::LOX_TANK_BOTTOM),
        Tank {
            prop: Prop::Ch4,
            radius: model::TANK_RADIUS,
            bottom: model::CH4_TANK_BOTTOM,
            density: model::CH4_DENSITY,
            capacity: model::PROP_LIFTOFF_CH4,
            mass: model::SEP_CH4,
            slosh_d: [0.0; 2],
            slosh_v: [0.0; 2],
        },
        lox(model::HEADER_LOX_CAPACITY, model::HEADER_LOX_CAPACITY, model::HEADER_RADIUS, model::HEADER_BOTTOM),
    ]
}

pub const MAIN_LOX: usize = 0;
pub const MAIN_CH4: usize = 1;
pub const HEADER_LOX: usize = 2;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dry_structure_matches_published_mass() {
        let s = Structure::new();
        let empty = [Tank { mass: 0.0, ..tanks_at_separation()[0] }; N_TANKS];
        let (p, _) = s.props(&empty, false, 9.8);
        assert!((p.mass - model::DRY_MASS).abs() < 1.0);
        // Engines at the base pull the centre of mass well below mid-height.
        assert!(p.cg.z > 15.0 && p.cg.z < 32.0, "cg {}", p.cg.z);
        assert!(p.inertia.xx > 5e7 && p.inertia.xx < 3e8, "Ixx {}", p.inertia.xx);
    }

    #[test]
    fn slosh_frequency_matches_abramson() {
        // A deep fill in a 4.49 m tank under 1 g sloshes at sqrt(g xi / R) ~ 2.0 rad/s.
        let t = Tank { mass: 2.0e6, ..tanks_at_separation()[0] };
        let m = t.slosh_mode(9.81);
        assert!((m.omega - (9.81 * XI / 4.49f64).sqrt()).abs() < 0.01, "{}", m.omega);
        assert!(m.mass / t.mass < 0.2);
    }

    #[test]
    fn separation_load_is_fitted_budget() {
        let t = tanks_at_separation();
        let total: f64 = t.iter().map(|x| x.mass).sum();
        assert!(total > 250_000.0 && total < 450_000.0, "{total}");
    }
}
