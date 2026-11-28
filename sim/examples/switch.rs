use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};
fn main() {
    let cond: u8 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(1);
    let seed: u64 = std::env::args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(5);
    let mut sim = Sim::new(Config { seed, condition: Condition::from_u8(cond), assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    while !sim.finished() {
        sim.run(5);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        let near = matches!(sim.phase, Phase::LandingBurn | Phase::Final) && sim.s.p.z < 800.0 && sim.s.p.z > 300.0;
        if near && sim.t - last >= 0.1 {
            last = sim.t;
            let ax = sim.s.q.axis_z();
            let w = sim.s.q.rotate(sim.s.w);
            let wind = sim.wind.at(sim.s.p.z);
            println!("T+{:6.2} {:>11} z {:5.0} x {:5.1} vx {:5.1} | axis.x {:6.3} cmd.x {:6.3} w.y {:5.1}deg/s | thr {:.2} n {} | wind ({:5.1},{:5.1}) aero_tq {:6.1}MNm",
                sim.t, format!("{:?}", sim.phase), sim.s.p.z, sim.s.p.x, sim.s.v.x, ax.x, sim.g.axis_cmd.x, w.y.to_degrees(), sim.g.throttle, sim.engines.burning_count(), wind.x, wind.y, sim.diag.aero.torque.norm()/1e6);
        }
    }
    println!("{:?}", sim.outcome);
}
