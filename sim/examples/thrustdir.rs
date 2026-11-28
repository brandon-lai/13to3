use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};
fn main() {
    let cond: u8 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(1);
    let seed: u64 = std::env::args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(14);
    let mut sim = Sim::new(Config { seed, condition: Condition::from_u8(cond), assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    while !sim.finished() {
        sim.run(5);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        if matches!(sim.phase, Phase::Final) && sim.t - last >= 0.5 {
            last = sim.t;
            let mut f = sim::math::V3::ZERO;
            let mut lit = vec![];
            for (i, e) in sim.engines.e.iter().enumerate() {
                if e.lit() { f += e.direction() * e.thrust(101_000.0); lit.push(i); }
            }
            let fw = sim.s.q.rotate(f).normalized();
            let ax = sim.s.q.axis_z();
            let cmd = sim.g.axis_cmd;
            let ang = |a: sim::math::V3, b: sim::math::V3| a.dot(b).clamp(-1.0, 1.0).acos().to_degrees();
            println!("T+{:6.2} z {:5.0} lit {:?} thrust-vs-axis {:4.1} thrust-vs-cmd {:4.1} axis-vs-cmd {:4.1} roll_rate {:5.2} w=({:5.2},{:5.2})",
                sim.t, sim.s.p.z, lit, ang(fw, ax), ang(fw, cmd), ang(ax, cmd), sim.s.w.z.to_degrees(), sim.s.w.x.to_degrees(), sim.s.w.y.to_degrees());
        }
    }
}
