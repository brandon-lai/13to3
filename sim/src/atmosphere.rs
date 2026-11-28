//! U.S. Standard Atmosphere, 1976 (NOAA-S/T 76-1562).
//!
//! Below 86 km geometric altitude this is the standard's own layer model: seven
//! geopotential layers with linear temperature lapse rates and the hydrostatic pressure
//! relation. Above 86 km the standard's tabulated densities are joined by exponential
//! segments, which is ample for a vehicle whose aerodynamic loads there are negligible.

use crate::math::{exp, pow, sqrt};

pub const G0: f64 = 9.80665;
/// Gas constant for air, R* / M0 = 8314.32 / 28.9644 J/(kg K).
pub const R_AIR: f64 = 287.053_1;
pub const GAMMA: f64 = 1.4;
/// Effective Earth radius used by the standard for geopotential altitude (m).
const R0: f64 = 6_356_766.0;

/// Layer bases: geopotential altitude (m), base temperature (K), lapse rate (K/m), base pressure (Pa).
const LAYERS: [(f64, f64, f64, f64); 7] = [
    (0.0, 288.15, -0.0065, 101_325.0),
    (11_000.0, 216.65, 0.0, 22_632.06),
    (20_000.0, 216.65, 0.001, 5_474.889),
    (32_000.0, 228.65, 0.0028, 868.018_7),
    (47_000.0, 270.65, 0.0, 110.906_3),
    (51_000.0, 270.65, -0.0028, 66.938_87),
    (71_000.0, 214.65, -0.002, 3.956_420),
];

/// Upper atmosphere: geometric altitude (m), density (kg/m^3) from the standard's tables.
const UPPER: [(f64, f64); 8] = [
    (86_000.0, 6.958e-6),
    (91_000.0, 2.860e-6),
    (100_000.0, 5.604e-7),
    (110_000.0, 9.708e-8),
    (120_000.0, 2.222e-8),
    (150_000.0, 2.076e-9),
    (200_000.0, 2.541e-10),
    (300_000.0, 1.916e-11),
];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Air {
    /// Static temperature (K).
    pub temperature: f64,
    /// Static pressure (Pa).
    pub pressure: f64,
    /// Density (kg/m^3).
    pub density: f64,
    /// Speed of sound (m/s).
    pub sound: f64,
}

/// Geopotential altitude for a geometric altitude, both in metres.
pub fn geopotential(z: f64) -> f64 {
    R0 * z / (R0 + z)
}

/// Air properties at geometric altitude `z` (m). Below sea level the lowest layer extends.
pub fn air(z: f64) -> Air {
    if z < 86_000.0 {
        let h = geopotential(z);
        let mut i = LAYERS.len() - 1;
        while i > 0 && h < LAYERS[i].0 {
            i -= 1;
        }
        let (hb, tb, lapse, pb) = LAYERS[i];
        let dh = h - hb;
        let t = tb + lapse * dh;
        let p = if lapse == 0.0 {
            pb * exp(-G0 * dh / (R_AIR * tb))
        } else {
            pb * pow(tb / t, G0 / (R_AIR * lapse))
        };
        let rho = p / (R_AIR * t);
        return Air { temperature: t, pressure: p, density: rho, sound: sqrt(GAMMA * R_AIR * t) };
    }
    // Above 86 km the gas is no longer well mixed; carry the 86 km temperature for the speed
    // of sound (irrelevant at these densities) and interpolate density exponentially.
    let t = 186.946;
    let mut rho = UPPER[UPPER.len() - 1].1 * exp(-(z - UPPER[UPPER.len() - 1].0) / 50_000.0);
    for w in UPPER.windows(2) {
        let (z0, r0) = w[0];
        let (z1, r1) = w[1];
        if z < z1 {
            let scale = (z1 - z0) / crate::math::ln(r0 / r1);
            rho = r0 * exp(-(z - z0) / scale);
            break;
        }
    }
    Air { temperature: t, pressure: rho * R_AIR * t, density: rho, sound: sqrt(GAMMA * R_AIR * t) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f64, b: f64, rel: f64) -> bool {
        ((a - b) / b).abs() < rel
    }

    #[test]
    fn sea_level() {
        let a = air(0.0);
        assert!(close(a.pressure, 101_325.0, 1e-9));
        assert!(close(a.density, 1.225, 1e-4));
        assert!(close(a.sound, 340.294, 1e-5));
    }

    /// Spot values from the published 1976 tables (geometric altitude).
    #[test]
    fn matches_published_tables() {
        let cases = [
            (1_000.0, 89_876.0, 1.111_64, 281.651),
            (5_000.0, 54_048.0, 0.736_43, 255.676),
            (11_000.0, 22_699.9, 0.364_801, 216.774),
            (20_000.0, 5_529.30, 0.088_910_3, 216.650),
            (32_000.0, 889.063, 0.013_555_5, 228.490),
            (50_000.0, 79.778_6, 0.001_026_9, 270.650),
            (70_000.0, 5.220_9, 8.282_9e-5, 219.585),
            (85_000.0, 0.445_68, 8.219_6e-6, 188.893),
        ];
        for (z, p, rho, t) in cases {
            let a = air(z);
            assert!(close(a.pressure, p, 2e-4), "p at {z}: {} vs {p}", a.pressure);
            assert!(close(a.density, rho, 2e-4), "rho at {z}: {} vs {rho}", a.density);
            assert!(close(a.temperature, t, 1e-4), "T at {z}: {} vs {t}", a.temperature);
        }
    }

    #[test]
    fn upper_atmosphere_is_continuous_and_thin() {
        let below = air(85_999.0).density;
        let above = air(86_001.0).density;
        assert!(close(below, above, 0.02));
        assert!(close(air(100_000.0).density, 5.604e-7, 1e-6));
        assert!(air(150_000.0).density < 3e-9);
    }
}
