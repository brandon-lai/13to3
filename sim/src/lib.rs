//! Thirteen to Three: a deterministic 6-DOF simulation of a Super Heavy-class booster
//! returning from stage separation to a catch by two tower arms.
//!
//! Every physical number lives in `model/params.json` with its source. The same compiled
//! WebAssembly runs the game in the browser, re-simulates submitted runs on the server, and
//! runs the telemetry validation in tests.

pub mod aero;
pub mod atmosphere;
pub mod earth;
pub mod engines;
pub mod ffi;
pub mod guidance;
pub mod math;
pub mod model;
pub mod predict;
pub mod replay;
pub mod rng;
pub mod sim;
pub mod tower;
pub mod vehicle;
pub mod wind;
