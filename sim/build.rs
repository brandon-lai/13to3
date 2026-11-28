//! Compiles sim/model/*.json into Rust constants so the browser build, the server build and
//! native tests all embed exactly the same numbers.

use std::env;
use std::fmt::Write as _;
use std::fs;
use std::path::Path;

fn num(v: &serde_json::Value) -> f64 {
    v.as_f64().unwrap_or_else(|| panic!("expected a number, got {v}"))
}

fn lit(x: f64) -> String {
    let s = format!("{x:?}");
    if s.contains('.') || s.contains('e') || s.contains("inf") || s.contains("NaN") { s } else { format!("{s}.0") }
}

fn main() {
    println!("cargo:rerun-if-changed=model/params.json");
    println!("cargo:rerun-if-changed=model/winds.json");
    let out = env::var("OUT_DIR").unwrap();
    let mut code = String::new();

    let params: serde_json::Value = serde_json::from_str(&fs::read_to_string("model/params.json").unwrap()).unwrap();
    for group in params["groups"].as_array().unwrap() {
        for p in group["params"].as_array().unwrap() {
            let key = p["key"].as_str().unwrap();
            let unit = p["unit"].as_str().unwrap_or("");
            let label = p["label"].as_str().unwrap_or("");
            let name = p["name"].as_str().unwrap_or("");
            writeln!(code, "/// {name} [{unit}] ({label})").unwrap();
            match &p["value"] {
                serde_json::Value::Array(a) => {
                    let items: Vec<String> = a.iter().map(|v| lit(num(v))).collect();
                    writeln!(code, "pub const {key}: [f64; {}] = [{}];", items.len(), items.join(", ")).unwrap();
                }
                v => writeln!(code, "pub const {key}: f64 = {};", lit(num(v))).unwrap(),
            }
        }
    }

    let winds: serde_json::Value = serde_json::from_str(&fs::read_to_string("model/winds.json").unwrap()).unwrap();
    let alts: Vec<String> = winds["altitudes"].as_array().unwrap().iter().map(|v| lit(num(v))).collect();
    let n = alts.len();
    writeln!(code, "pub const WIND_LEVELS: usize = {n};").unwrap();
    writeln!(code, "pub const WIND_ALTITUDES: [f64; {n}] = [{}];", alts.join(", ")).unwrap();
    let profiles = winds["profiles"].as_array().unwrap();
    writeln!(code, "pub const WIND_PROFILES: [crate::wind::Profile; {}] = [", profiles.len()).unwrap();
    for p in profiles {
        let kind = match p["kind"].as_str().unwrap() {
            "flight" => 0,
            "typical" => 1,
            _ => 2,
        };
        let comps = |k: &str| -> String {
            p[k].as_array().unwrap().iter().map(|v| format!("{}f32", lit(num(v)))).collect::<Vec<_>>().join(", ")
        };
        writeln!(
            code,
            "    crate::wind::Profile {{ id: {:?}, kind: {kind}, flight: {}, u: [{}], v: [{}] }},",
            p["id"].as_str().unwrap(),
            p["flight"].as_u64().unwrap_or(0),
            comps("u"),
            comps("v")
        )
        .unwrap();
    }
    writeln!(code, "];").unwrap();

    fs::write(Path::new(&out).join("model.rs"), code).unwrap();
}
