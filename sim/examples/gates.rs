use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};
fn main() {
    let cond: u8 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
    let seed: u64 = std::env::args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let mut sim = Sim::new(Config { seed, condition: Condition::from_u8(cond), assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last_phase = sim.phase;
    let mut last = 0.0;
    while !sim.finished() {
        sim.run(20);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        let lb = matches!(sim.phase, Phase::LandingBurn);
        if sim.phase != last_phase || (lb && sim.t - last >= 0.5) {
            last = sim.t;
            println!("T+{:6.1} {:?} z {:7.1} p=({:7.1},{:6.1}) v=({:6.1},{:5.1},{:6.1}) tilt {:4.1} pred=({:7.1},{:6.1}) axis_cmd=({:.3},{:.3},{:.3})", sim.t, sim.phase, sim.s.p.z, sim.s.p.x, sim.s.p.y, sim.s.v.x, sim.s.v.y, sim.s.v.z, sim.tilt().to_degrees(), sim.g.predicted.x, sim.g.predicted.y, sim.g.axis_cmd.x, sim.g.axis_cmd.y, sim.g.axis_cmd.z);
            last_phase = sim.phase;
        }
    }
    println!("{:?}", sim.outcome);
}
