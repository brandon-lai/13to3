//! Aerodynamics of a 9 m cylinder falling engines first, plus four grid fins.
//!
//! - Axial force: the DLR RETALT1 tail-first booster table against Mach, on the axial
//!   component of the airflow, divided down by plume blockage while engines fire.
//! - Side force and damping: viscous crossflow strip theory along ten body stations, each
//!   seeing its own local flow including rotation, so pitch damping falls out of the same sum.
//! - Grid fins: a normal force on each fin from its local angle of attack, scaled by a
//!   Mach-dependent effectiveness that dips where the cells choke near Mach 1.
//! - Heating: Sutton-Graves stagnation heating on the engine bay, for glow and damage.

use crate::atmosphere::Air;
use crate::math::{atan2, cos, sin, sqrt, table, V3, DEG};
use crate::model;
use crate::vehicle::{FinMount, N_FINS, RADIUS};

pub const BASE_AREA: f64 = core::f64::consts::PI * RADIUS * RADIUS;
pub const FIN_AREA: f64 = model::GRIDFIN_SPAN * model::GRIDFIN_WIDTH;
pub const FIN_MAX: f64 = model::FIN_MAX * DEG;
const STATIONS: usize = 10;

#[derive(Clone, Copy, Debug, Default)]
pub struct Aero {
    /// Force on the vehicle, body axes (N).
    pub force: V3,
    /// Moment about the centre of mass, body axes (N m).
    pub torque: V3,
    pub mach: f64,
    /// Dynamic pressure (Pa).
    pub q: f64,
    /// Angle between the flight direction and engines-first (rad).
    pub alpha: f64,
    /// Stagnation heat flux on the engine bay (W/m^2).
    pub heat_flux: f64,
    /// Grid fin effectiveness at this Mach number (1 = Mach 0.5 level).
    pub fin_effect: f64,
    /// Drag divisor from the engine plume.
    pub blockage: f64,
}

pub fn fin_effectiveness(mach: f64) -> f64 {
    table(&model::FIN_MACH, &model::FIN_EFFECTIVENESS, mach)
}

pub fn axial_coefficient(mach: f64) -> f64 {
    table(&model::CA_MACH, &model::CA_TABLE, mach) * model::CA_SCALE
}

/// Inputs that describe the airflow over the vehicle at one instant.
pub struct Flow<'a> {
    /// Velocity of the vehicle relative to the air, body axes (m/s).
    pub v_air: V3,
    /// Body angular velocity (rad/s).
    pub omega: V3,
    pub cg: V3,
    pub air: &'a Air,
    pub length: f64,
    pub fins: &'a [FinMount; N_FINS],
    pub fin_deflection: &'a [f64; N_FINS],
    /// Total engine thrust (N), for plume blockage.
    pub thrust: f64,
}

pub fn evaluate(f: &Flow) -> Aero {
    let rho = f.air.density;
    let speed = f.v_air.norm();
    if rho < 1e-9 || speed < 0.01 {
        return Aero { blockage: 1.0, fin_effect: 1.0, ..Aero::default() };
    }
    let mach = speed / f.air.sound;
    let q = 0.5 * rho * speed * speed;
    let alpha = crate::math::acos((-f.v_air.z / speed).clamp(-1.0, 1.0));
    let mut force = V3::ZERO;
    let mut torque = V3::ZERO;

    // Axial force on the axial component of the flow. Engines first means v_air.z < 0.
    let uz = f.v_air.z;
    let mut blockage = 1.0;
    let axial = if uz < 0.0 {
        let ct = f.thrust / (q * BASE_AREA);
        blockage = 1.0 + model::RETRO_DRAG_K * ct;
        0.5 * rho * uz * uz * BASE_AREA * axial_coefficient(mach) / blockage
    } else {
        -0.5 * rho * uz * uz * BASE_AREA * model::CA_NOSE_FIRST
    };
    force.z += axial;
    // The axial force acts at the base centre; it only makes a moment when the CG sits off
    // the axis, as it does while propellant sloshes.
    torque += (V3::ZERO - f.cg).cross(V3::new(0.0, 0.0, axial));

    // Crossflow strips.
    let dz = f.length / STATIONS as f64;
    for i in 0..STATIONS {
        let z = (i as f64 + 0.5) * dz;
        let r = V3::new(0.0, 0.0, z) - f.cg;
        let u = f.v_air + f.omega.cross(r);
        let c = V3::new(u.x, u.y, 0.0);
        let cn = c.norm();
        if cn < 1e-6 {
            continue;
        }
        let cd = table(&model::CROSSFLOW_MACH, &model::CROSSFLOW_CD, cn / f.air.sound);
        let df = c * (-0.5 * rho * cn * cd * model::DIAMETER * dz);
        force += df;
        torque += r.cross(df);
    }

    // Grid fins.
    let fin_effect = fin_effectiveness(mach);
    for (k, fin) in f.fins.iter().enumerate() {
        let r = fin.pos - f.cg;
        let u = f.v_air + f.omega.cross(r);
        let w = -u; // airflow seen by the fin
        let wn = w.norm();
        if wn < 1e-6 {
            continue;
        }
        let d = f.fin_deflection[k];
        // The cell axis starts along +Z and turns about the radial hinge by the deflection.
        let axis = V3::new(0.0, 0.0, 1.0) * cos(d) + fin.tangential * sin(d);
        let normal = fin.tangential * cos(d) - V3::new(0.0, 0.0, 1.0) * sin(d);
        let along = w.dot(axis);
        let across = w.dot(normal);
        let a = atan2(across, along.abs());
        let qf = 0.5 * rho * wn * wn;
        // Flow turned by the cells pushes the fin along its crossflow; no stall below 45 degrees.
        let normal_force = qf * FIN_AREA * model::FIN_CNA * fin_effect * sin(a) * cos(a);
        let drag = qf * FIN_AREA * model::FIN_CA;
        let df = normal * normal_force + w * (drag / wn);
        force += df;
        torque += r.cross(df);
    }

    let heat_flux = model::HEAT_K * sqrt(rho / model::HEAT_RADIUS) * speed * speed * speed;
    Aero { force, torque, mach, q, alpha, heat_flux, fin_effect, blockage }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::atmosphere::air;
    use crate::vehicle::fin_layout;

    fn flow_at(v_air: V3, z: f64, defl: [f64; 4]) -> Aero {
        let a = air(z);
        let fins = fin_layout();
        evaluate(&Flow {
            v_air,
            omega: V3::ZERO,
            cg: V3::new(0.0, 0.0, 22.0),
            air: &a,
            length: 69.2,
            fins: &fins,
            fin_deflection: &defl,
            thrust: 0.0,
        })
    }

    #[test]
    fn engines_first_drag_pushes_toward_the_nose() {
        let a = flow_at(V3::new(0.0, 0.0, -300.0), 3_000.0, [0.0; 4]);
        assert!(a.force.z > 0.0);
        assert!(a.force.x.abs() < 1.0 && a.force.y.abs() < 1.0);
        assert!(a.alpha.abs() < 1e-9);
    }

    #[test]
    fn engines_first_is_statically_stable() {
        // Flow from slightly off-axis: the restoring moment must rotate the base into the wind.
        let tilt = 5.0 * DEG;
        let v = V3::new(300.0 * sin(tilt), 0.0, -300.0 * cos(tilt));
        let a = flow_at(v, 3_000.0, [0.0; 4]);
        // Moving toward +X at the base: a stable body pitches so its base swings toward +X,
        // which is a negative rotation about +Y for a base below the CG.
        assert!(a.torque.y < 0.0, "{:?}", a.torque);
    }

    #[test]
    fn fins_make_roll_torque_together() {
        let d = 10.0 * DEG;
        let a = flow_at(V3::new(0.0, 0.0, -300.0), 3_000.0, [d, d, d, d]);
        assert!(a.torque.z.abs() > 1e5, "{:?}", a.torque);
    }

    #[test]
    fn fins_lose_some_authority_through_mach_one() {
        assert!(fin_effectiveness(0.8) < fin_effectiveness(0.5));
        assert!(fin_effectiveness(1.2) > fin_effectiveness(0.8));
    }
}
