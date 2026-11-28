//! Flies the Flight 5 validation run and compares it with the webcast telemetry.
use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Sim};

fn main() {
    let text = std::fs::read_to_string("model/flight5.json").unwrap();
    let samples: Vec<(f64, f64, f64)> = {
        let i = text.find("\"samples\"").unwrap();
        let rest = &text[i..];
        let a = rest.find('[').unwrap();
        let mut depth = 0;
        let mut end = 0;
        for (k, ch) in rest[a..].char_indices() {
            if ch == '[' { depth += 1; }
            if ch == ']' { depth -= 1; if depth == 0 { end = a + k; break; } }
        }
        let body = &rest[a + 1..end];
        body.split("],").filter_map(|s| {
            let nums: Vec<f64> = s.trim_matches(|c| c == '[' || c == ']' || c == ' ' || c == '\n').split(',').filter_map(|x| x.trim().parse().ok()).collect();
            if nums.len() == 3 { Some((nums[0], nums[1], nums[2])) } else { None }
        }).collect()
    };
    let mut sim = Sim::new(Config { seed: 1, condition: Condition::Flight5, assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut k = 0;
    let (mut se, mut n, mut in_band, mut n_alt) = (0.0, 0, 0, 0);
    let mut worst = (0.0, 0.0);
    while !sim.finished() && k < samples.len() {
        sim.run(1);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        while k < samples.len() && samples[k].0 <= sim.t {
            let (t, kmh, km) = samples[k];
            let speed = sim.s.v.norm() * 3.6;
            let alt = sim.altitude() / 1000.0;
            let err = speed - kmh;
            se += err * err;
            n += 1;
            if err.abs() > worst.1 { worst = (t, err.abs()); }
            n_alt += 1;
            if alt >= km - 0.05 && alt < km + 1.05 { in_band += 1; }
            if (t as i64) % 20 == 0 { println!("T+{:3.0} speed sim {:6.0} webcast {:6.0} km/h | alt sim {:6.2} webcast [{:.0},{:.0}) km", t, speed, kmh, alt, km, km + 1.0); }
            k += 1;
        }
    }
    while !sim.finished() { sim.run(50); }
    println!("speed RMS {:.0} km/h over {} samples, worst {:.0} km/h at T+{:.0}", (se / n as f64).sqrt(), n, worst.1, worst.0);
    println!("altitude inside the readout band {}/{}", in_band, n_alt);
    for e in sim.events.iter().filter(|e| matches!(e.kind, EventKind::Phase | EventKind::LandingBurn | EventKind::ThreeEngines | EventKind::EnginesShutdown)) {
        println!("{:?}({:.0}) at T+{:.1}", e.kind, e.a, e.t);
    }
    println!("{:?} score {:?}", sim.outcome, sim.score.map(|s| s.total));
}
