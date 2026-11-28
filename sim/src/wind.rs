//! Wind: a real Brownsville radiosonde profile plus Dryden turbulence.
//!
//! Turbulence follows the MIL-HDBK-1797 Dryden model: each component is a first-order
//! Gauss-Markov process whose correlation length and intensity depend on altitude, driven by
//! the run's seeded random stream. The lateral and vertical Dryden spectra are second order;
//! a first-order process with the same variance and length scale is used for all three
//! components, which preserves gust intensity and time scale.

use crate::math::{exp, pow, sqrt, table, V3};
use crate::model;
use crate::rng::Rng;

#[derive(Clone, Copy, Debug)]
pub struct Profile {
    pub id: &'static str,
    /// 0 = a catch flight's own morning, 1 = typical day, 2 = jet-stream day.
    pub kind: u8,
    pub flight: u64,
    pub u: [f32; model::WIND_LEVELS],
    pub v: [f32; model::WIND_LEVELS],
}

/// Turbulence intensity presets, as the probability-of-exceedance bands of MIL-HDBK-1797.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Turbulence {
    None,
    Light,
    Moderate,
    Severe,
}

impl Turbulence {
    /// Wind speed at 20 ft that defines the low-altitude intensity (m/s).
    fn w20(self) -> f64 {
        match self {
            Turbulence::None => 0.0,
            Turbulence::Light => 7.7,
            Turbulence::Moderate => 15.4,
            Turbulence::Severe => 23.1,
        }
    }
    /// High-altitude (above 2,000 ft) RMS intensity (m/s), held to 9 km then tapering.
    fn sigma_high(self) -> f64 {
        match self {
            Turbulence::None => 0.0,
            Turbulence::Light => 1.5,
            Turbulence::Moderate => 3.0,
            Turbulence::Severe => 6.5,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Wind {
    profile: Option<usize>,
    pub turbulence: Turbulence,
    gust: V3,
    rng: Rng,
    /// A discrete gust (1 - cos shape) centred at this altitude, for bad days.
    pub shear_altitude: f64,
    pub shear_speed: f64,
    pub shear_dir: V3,
}

const FT: f64 = 0.3048;

impl Wind {
    pub fn calm() -> Wind {
        Wind {
            profile: None,
            turbulence: Turbulence::None,
            gust: V3::ZERO,
            rng: Rng::new(0),
            shear_altitude: 0.0,
            shear_speed: 0.0,
            shear_dir: V3::ZERO,
        }
    }

    pub fn new(profile: Option<usize>, turbulence: Turbulence, seed: u64) -> Wind {
        Wind { profile, turbulence, rng: Rng::stream(seed, 0x57_49_4E_44), ..Wind::calm() }
    }

    pub fn profile_index(&self) -> Option<usize> {
        self.profile
    }

    /// Mean wind (m/s, ENU, the direction it blows toward) at altitude `h`.
    pub fn mean(&self, h: f64) -> V3 {
        let mut w = match self.profile {
            None => V3::ZERO,
            Some(i) => {
                let p = &model::WIND_PROFILES[i];
                let mut u = [0.0; model::WIND_LEVELS];
                let mut v = [0.0; model::WIND_LEVELS];
                for k in 0..model::WIND_LEVELS {
                    u[k] = p.u[k] as f64;
                    v[k] = p.v[k] as f64;
                }
                // Above the balloon's ceiling the wind fades to nothing by 60 km, where the air
                // is too thin for it to matter.
                let fade = if h > 30_000.0 { (1.0 - (h - 30_000.0) / 30_000.0).max(0.0) } else { 1.0 };
                let hh = h.max(0.0);
                V3::new(table(&model::WIND_ALTITUDES, &u, hh) * fade, table(&model::WIND_ALTITUDES, &v, hh) * fade, 0.0)
            }
        };
        if self.shear_speed > 0.0 {
            let d = (h - self.shear_altitude).abs();
            if d < 400.0 {
                let shape = 0.5 * (1.0 + crate::math::cos(crate::math::PI * d / 400.0));
                w += self.shear_dir * (self.shear_speed * shape);
            }
        }
        w
    }

    /// Current wind including turbulence.
    pub fn at(&self, h: f64) -> V3 {
        self.mean(h) + self.gust
    }

    /// Advances the turbulence state by `dt` for a body at altitude `h` moving at airspeed `v`.
    pub fn step(&mut self, h: f64, airspeed: f64, dt: f64) {
        if self.turbulence == Turbulence::None || h > 40_000.0 {
            self.gust = V3::ZERO;
            return;
        }
        let hf = (h.max(3.0)) / FT;
        let (sigma, length) = if hf < 1000.0 {
            // Low altitude: lengths and intensities from MIL-HDBK-1797 (feet), vertical shown.
            let w20 = self.turbulence.w20();
            let sw = 0.1 * w20;
            let su = sw / pow(0.177 + 0.000823 * hf, 0.4);
            let lu = hf / pow(0.177 + 0.000823 * hf, 1.2) * FT;
            (su.max(sw), lu)
        } else if hf < 2000.0 {
            let t = (hf - 1000.0) / 1000.0;
            let w20 = self.turbulence.w20();
            let low = 0.1 * w20 / pow(0.177 + 0.823, 0.4);
            (low + (self.turbulence.sigma_high() - low) * t, (1000.0 + 750.0 * t) * FT)
        } else {
            let taper = if h > 9_000.0 { exp(-(h - 9_000.0) / 8_000.0) } else { 1.0 };
            (self.turbulence.sigma_high() * taper, 1750.0 * FT)
        };
        let v = airspeed.max(10.0);
        let a = exp(-v * dt / length);
        let b = sigma * sqrt(1.0 - a * a);
        self.gust = V3::new(
            a * self.gust.x + b * self.rng.gauss(),
            a * self.gust.y + b * self.rng.gauss(),
            a * self.gust.z + b * 0.6 * self.rng.gauss(),
        );
    }

    pub fn gust(&self) -> V3 {
        self.gust
    }
}

/// Index of the profile recorded on a given catch flight's morning.
pub fn flight_profile(flight: u64) -> Option<usize> {
    model::WIND_PROFILES.iter().position(|p| p.kind == 0 && p.flight == flight)
}

pub fn profiles_of_kind(kind: u8) -> impl Iterator<Item = usize> {
    model::WIND_PROFILES.iter().enumerate().filter(move |(_, p)| p.kind == kind).map(|(i, _)| i)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flight5_profile_matches_balloon() {
        let i = flight_profile(5).expect("flight 5 sounding");
        let w = Wind::new(Some(i), Turbulence::None, 1);
        // The balloon reported 16.4 m/s from 268 degrees near 10 km: blowing toward the east.
        let m = w.mean(10_000.0);
        assert!(m.x > 12.0 && m.x < 20.0, "{m:?}");
    }

    #[test]
    fn turbulence_has_requested_intensity() {
        let mut w = Wind::new(None, Turbulence::Moderate, 9);
        let mut s2 = 0.0;
        let n = 200_000;
        for _ in 0..n {
            w.step(5_000.0, 300.0, 0.001);
            s2 += w.gust().x * w.gust().x;
        }
        let rms = (s2 / n as f64).sqrt();
        assert!((rms - 3.0).abs() < 0.6, "rms {rms}");
    }
}
