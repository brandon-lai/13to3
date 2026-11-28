//! Flies one run with the Level 0 autopilot and prints a trace, next to the Flight 5 webcast
//! readings where they exist.
//!
//!   cargo run --release --example trace -- [condition] [seed] [-v]

use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Sim};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let condition = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(4u8);
    let seed = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1u64);
    let verbose = args.iter().any(|a| a == "-v");
    let mut sim = Sim::new(Config { seed, condition: Condition::from_u8(condition), assist: 0, tower_damaged: false });

    let f5 = telemetry::load();
    let mut seen = 0;
    let mut last_print = -1.0;
    while !sim.finished() {
        sim.run(20);
        let mut go = false;
        for e in &sim.events[seen..] {
            println!("  event t={:7.2} {:?} a={:.2} b={:.2}", e.t, e.kind, e.a, e.b);
            go |= e.kind == EventKind::CommitOpen;
        }
        if go {
            sim.press(button::GO);
        }
        seen = sim.events.len();
        let step = if verbose || sim.t > 385.0 { 0.5 } else { 2.0 };
        if sim.t - last_print >= step {
            last_print = sim.t;
            let up = sim.earth.up(sim.s.p);
            let vz = sim.s.v.dot(up);
            let vh = (sim.s.v - up * vz).norm();
            let real = f5.at(sim.t);
            println!(
                "T+{:6.1} {:?} alt {:7.3} km  v {:5.0} km/h (F5 {:>5} km/h, {:>3} km)  vh {:6.0} vz {:6.0}  x {:9.1} y {:7.1} vx {:6.1} vy {:5.1} m {:5.1} t  lox {:5.1} ch4 {:5.1} hdr {:4.1}  eng {:2} thr {:.2} tilt {:5.1} arms {:4.1} load {:4.2}",
                sim.t,
                sim.phase,
                sim.altitude() / 1000.0,
                sim.s.v.norm() * 3.6,
                real.map(|r| format!("{:.0}", r.0)).unwrap_or_default(),
                real.map(|r| format!("{:.0}", r.1)).unwrap_or_default(),
                vh,
                vz,
                sim.s.p.x,
                sim.s.p.y,
                sim.s.v.x,
                sim.s.v.y,
                sim.props.mass / 1000.0,
                sim.tanks[0].mass / 1000.0,
                sim.tanks[1].mass / 1000.0,
                sim.tanks[2].mass / 1000.0,
                sim.engines.burning_count(),
                sim.g.throttle,
                sim.tilt().to_degrees(),
                sim.tower.angle.to_degrees(),
                (sim.tower.load[0] + sim.tower.load[1]) / 1e6,
            );
        }
    }
    println!("outcome {:?} at T+{:.1}", sim.outcome, sim.t);
    if let Some(s) = sim.score {
        println!("score {s:?}");
    }
    println!("pins {:?} rail {:.1} p {:?}", sim.pin_world(), sim.tower.rail_z, sim.s.p);
    println!("hash {:016x} log {} bytes", sim.hash(), sim.log.encode().len());
}

mod telemetry {
    pub struct Telemetry {
        samples: Vec<(f64, f64, f64)>,
    }
    impl Telemetry {
        pub fn at(&self, t: f64) -> Option<(f64, f64)> {
            self.samples.iter().find(|s| (s.0 - t).abs() < 0.51).map(|s| (s.1, s.2))
        }
    }
    pub fn load() -> Telemetry {
        let text = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/model/flight5.json")).unwrap();
        let start = text.find("\"samples\":[").unwrap() + 11;
        let end = text[start..].find("]],").unwrap() + start + 1;
        let mut samples = Vec::new();
        for chunk in text[start..end].split("],[") {
            let c = chunk.trim_matches(|c| c == '[' || c == ']');
            let v: Vec<f64> = c.split(',').filter_map(|x| x.parse().ok()).collect();
            if v.len() == 3 {
                samples.push((v[0], v[1], v[2]));
            }
        }
        Telemetry { samples }
    }
}
