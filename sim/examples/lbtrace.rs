use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};
fn main() {
    let cond: u8 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
    let seed: u64 = std::env::args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let step: f64 = std::env::args().nth(3).and_then(|s| s.parse().ok()).unwrap_or(0.5);
    let mut sim = Sim::new(Config { seed, condition: Condition::from_u8(cond), assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    let mut prev_v = sim.s.v;
    let mut prev_t = sim.t;
    while !sim.finished() {
        sim.run(5);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        let active = matches!(sim.phase, Phase::LandingBurn | Phase::Final) || (matches!(sim.phase, Phase::Descent) && sim.s.p.z < 6000.0);
        if active && sim.t - last >= step {
            let dt = sim.t - prev_t;
            let a = (sim.s.v - prev_v) / dt;
            let aero = sim.s.q.rotate(sim.diag.aero.force) / sim.props.mass;
            println!("T+{:6.2} {:>11} z {:6.0} xy ({:6.1},{:6.1}) v ({:6.1},{:5.1},{:6.1}) | a ({:5.1},{:5.1}) cmd ({:5.1},{:5.1}) aero ({:5.1},{:5.1}) | tilt {:4.1} ax ({:5.2},{:5.2}) thr {:4.2} pred ({:6.1},{:6.1}) wind ({:5.1},{:5.1})",
                sim.t, format!("{:?}", sim.phase), sim.s.p.z, sim.s.p.x, sim.s.p.y, sim.s.v.x, sim.s.v.y, sim.s.v.z, a.x, a.y, sim.g.a_cmd.x, sim.g.a_cmd.y, aero.x, aero.y, sim.tilt().to_degrees(), sim.g.axis_cmd.x, sim.g.axis_cmd.y, sim.g.throttle, sim.g.predicted.x, sim.g.predicted.y, sim.wind.at(sim.s.p.z).x, sim.wind.at(sim.s.p.z).y);
            last = sim.t;
            prev_v = sim.s.v; prev_t = sim.t;
        } else if !active { prev_v = sim.s.v; prev_t = sim.t; }
    }
    println!("{:?}", sim.outcome);
}
