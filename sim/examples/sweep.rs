//! Flies the Level 0 autopilot across conditions and seeds and tallies outcomes.
use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Sim};

fn fly(condition: Condition, seed: u64) -> (Sim, String) {
    let mut sim = Sim::new(Config { seed, condition, assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut gate = String::new();
    while !sim.finished() {
        let before = sim.phase;
        sim.run(5);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        if before != sim.phase && sim.phase == sim::sim::Phase::Final {
            gate = format!("gate e=({:5.1},{:5.1}) v=({:5.1},{:5.1}) tilt {:4.1}", sim.s.p.x, sim.s.p.y, sim.s.v.x, sim.s.v.y, sim.tilt().to_degrees());
        }
    }
    (sim, gate)
}

fn main() {
    let n: u64 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(8);
    let only: Option<u8> = std::env::args().position(|a| a == "-c").and_then(|i| std::env::args().nth(i + 1)).and_then(|s| s.parse().ok());
    for cond in [Condition::Flight5, Condition::Calm, Condition::Typical, Condition::Bad] {
        if only.is_some_and(|c| c != cond as u8) { continue; }
        let mut line = String::new();
        let mut scores = Vec::new();
        for seed in 1..=n {
            let t0 = std::time::Instant::now();
            let (s, gate) = fly(cond, seed);
            let ms = t0.elapsed().as_millis();
            let sc = s.score.map(|x| x.total).unwrap_or(0.0);
            if s.score.is_some() { scores.push(sc); }
            line += &format!(" {:?}({:.0},{}ms,{:.1}s)", s.outcome, sc, ms, s.hover_at_shutdown);
            if std::env::args().any(|a| a == "-v") {
                let c = s.contact_record;
                let ev: Vec<String> = s.events.iter().filter(|e| e.t > 380.0).map(|e| format!("{:.1}:{:?}({:.2},{:.2})", e.t, e.kind, e.a, e.b)).collect();
                println!("  seed {seed} {:<12} {gate} | t={:.1} contact={:?} peak={:.2}MN arms={:.1} tilt={:.1} p=({:.1},{:.1},{:.1}) v=({:.1},{:.1},{:.1}) events {}", format!("{:?}", s.outcome), s.outcome_t,
                    c.map(|c| format!("vz {:.2} off {:.2}", c.vz, c.pin_offset)), s.tower.peak_load[0].max(s.tower.peak_load[1]) / 1e6,
                    s.tower.angle.to_degrees(), s.tilt().to_degrees(), s.s.p.x, s.s.p.y, s.s.p.z, s.s.v.x, s.s.v.y, s.s.v.z, ev.join(" "));
            }
            if cond == Condition::Flight5 || cond == Condition::Calm { break; }
        }
        println!("{:?}:{}", cond, line);
    }
}
