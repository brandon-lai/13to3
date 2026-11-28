use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};
fn main() {
    let cond: u8 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(4);
    let mut sim = Sim::new(Config { seed: 1, condition: Condition::from_u8(cond), assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    while !sim.finished() && sim.phase != Phase::LandingBurn {
        sim.run(5);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        if matches!(sim.phase, Phase::Coast | Phase::Descent) && sim.t - last >= 4.0 {
            last = sim.t;
            let aero = sim.s.q.rotate(sim.diag.aero.force) / sim.props.mass;
            let v = sim.s.v;
            let vh = v.horizontal().norm();
            let drag_along = aero.dot(-v.normalized());
            let lift = (aero + v.normalized() * drag_along).norm();
            println!("T+{:5.0} {:?} h {:6.1} km x {:7.0} vx {:6.0} vz {:6.0} pred ({:7.0},{:5.0}) aoa {:4.1} drag {:5.1} lift {:5.1} m/s2 tilt {:5.1}",
                sim.t, sim.phase, sim.altitude() / 1000.0, sim.s.p.x, v.x, v.z, sim.g.predicted.x, sim.g.predicted.y, sim.diag.aero.alpha.to_degrees(), drag_along, lift, sim.tilt().to_degrees());
        }
    }
}
