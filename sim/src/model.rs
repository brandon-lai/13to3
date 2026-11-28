//! Physical constants and tables compiled from `model/params.json` and `model/winds.json`.
//! The JSON files are the source of truth; edit them, not this module.

#![allow(clippy::excessive_precision, clippy::unreadable_literal)]

include!(concat!(env!("OUT_DIR"), "/model.rs"));
