//! Earth model: a spherical, rotating Earth seen from a local East-North-Up frame at the pad.
//!
//! The simulation integrates in the pad's ENU frame, which rotates with the Earth, so the
//! equations of motion carry Coriolis and centrifugal terms. Gravity is inverse-square from
//! the Earth's centre, so it weakens with altitude and tilts as the booster moves downrange.

use crate::math::{cos, sin, sqrt, V3, DEG};
use crate::model;

/// Earth's gravitational parameter (m^3/s^2), WGS 84 / IERS value.
pub const MU: f64 = model::EARTH_MU;
/// Mean Earth radius (m), IUGG.
pub const RADIUS: f64 = model::EARTH_RADIUS;
/// Sidereal rotation rate (rad/s), WGS 84.
pub const OMEGA: f64 = model::EARTH_OMEGA;
/// Pad latitude (degrees north).
pub const PAD_LATITUDE_DEG: f64 = model::PAD_LATITUDE;

#[derive(Clone, Copy, Debug)]
pub struct Earth {
    /// Earth's angular velocity expressed in the pad ENU frame (rad/s).
    pub omega: V3,
}

impl Default for Earth {
    fn default() -> Self {
        Earth::at_latitude(PAD_LATITUDE_DEG)
    }
}

impl Earth {
    pub fn at_latitude(lat_deg: f64) -> Earth {
        let phi = lat_deg * DEG;
        Earth { omega: V3::new(0.0, OMEGA * cos(phi), OMEGA * sin(phi)) }
    }

    /// Position relative to the Earth's centre, in ENU axes, for a pad-frame position.
    #[inline]
    pub fn from_centre(&self, p: V3) -> V3 {
        V3::new(p.x, p.y, p.z + RADIUS)
    }

    /// Height above the spherical surface (m).
    #[inline]
    pub fn altitude(&self, p: V3) -> f64 {
        self.from_centre(p).norm() - RADIUS
    }

    /// Local vertical (unit, pointing away from the Earth's centre).
    #[inline]
    pub fn up(&self, p: V3) -> V3 {
        self.from_centre(p).normalized()
    }

    /// Newtonian gravity at pad-frame position `p` (m/s^2).
    #[inline]
    pub fn gravity(&self, p: V3) -> V3 {
        let r = self.from_centre(p);
        let r2 = r.norm2();
        r * (-MU / (r2 * sqrt(r2)))
    }

    /// Coriolis plus centrifugal acceleration for velocity `v` relative to the rotating frame.
    #[inline]
    pub fn frame_acceleration(&self, p: V3, v: V3) -> V3 {
        let r = self.from_centre(p);
        let coriolis = self.omega.cross(v) * -2.0;
        let centrifugal = -self.omega.cross(self.omega.cross(r));
        coriolis + centrifugal
    }

    /// Total non-contact acceleration felt by a free body: gravity and frame terms.
    #[inline]
    pub fn acceleration(&self, p: V3, v: V3) -> V3 {
        self.gravity(p) + self.frame_acceleration(p, v)
    }

    /// Effective gravity magnitude on the surface at the pad, including centrifugal relief.
    pub fn surface_gravity(&self) -> f64 {
        -self.acceleration(V3::ZERO, V3::ZERO).z
    }

    /// Great-circle ground distance (m) from the pad to the point under `p`.
    pub fn ground_range(&self, p: V3) -> f64 {
        let r = self.from_centre(p);
        let up = V3::Z;
        let c = (r.normalized().dot(up)).clamp(-1.0, 1.0);
        crate::math::acos(c) * RADIUS
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn surface_gravity_matches_latitude() {
        // International gravity formula at 26.0 N gives 9.7903 m/s^2; a spherical Earth with
        // the mean radius lands within 0.05% once centrifugal relief is included.
        let g = Earth::default().surface_gravity();
        assert!((g - 9.7903).abs() / 9.7903 < 5e-4, "g = {g}");
    }

    #[test]
    fn gravity_weakens_with_altitude() {
        let e = Earth::default();
        let g0 = e.gravity(V3::ZERO).norm();
        let g100 = e.gravity(V3::new(0.0, 0.0, 100_000.0)).norm();
        let expected = (RADIUS / (RADIUS + 100_000.0)).powi(2);
        assert!((g100 / g0 - expected).abs() < 1e-12);
    }

    #[test]
    fn coriolis_deflects_eastward_motion() {
        // Moving east in the northern hemisphere, Coriolis pushes south and slightly up.
        let e = Earth::default();
        let a = e.frame_acceleration(V3::ZERO, V3::new(1000.0, 0.0, 0.0)) - e.frame_acceleration(V3::ZERO, V3::ZERO);
        assert!(a.y < 0.0 && a.z > 0.0);
        assert!((a.norm() - 2.0 * OMEGA * 1000.0).abs() < 1e-9);
    }

    #[test]
    fn surface_curves_away_downrange() {
        let e = Earth::default();
        // A point 70 km east at z = 0 sits about 385 m above the curved surface.
        let h = e.altitude(V3::new(70_000.0, 0.0, 0.0));
        assert!((h - 384.6).abs() < 1.0, "h = {h}");
    }
}
