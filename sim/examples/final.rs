use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};

fn main() {
    let mut sim = Sim::new(Config { seed: std::env::args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(1), condition: Condition::from_u8(std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(4)), assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    while !sim.finished() {
        sim.run(20);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        if matches!(sim.phase, Phase::Final | Phase::Caught) && sim.t - last >= 0.5 {
            last = sim.t;
            let pins = sim.pin_world();
            println!("T+{:6.1} {:?} z {:6.1} catch {:5.1} vz {:6.2} vh {:5.2} x {:6.2} y {:6.2} thr {:.2} eng {} n_lit {} thrust {:5.2}MN m {:.0} pin_above {:5.2} arms {:4.1} closing {} hold {} tilt {:4.1}",
                sim.t, sim.phase, sim.s.p.z, sim.catch_cg_height(), sim.s.v.z, sim.s.v.hnorm(), sim.s.p.x, sim.s.p.y, sim.g.throttle, sim.engines.burning_count(),
                sim.engines.e.iter().filter(|e| e.lit()).count(), sim.diag.thrust / 1e6, sim.props.mass / 1e3, pins[0].z.min(pins[1].z) - sim.tower.rail_z,
                sim.tower.angle.to_degrees(), sim.tower.closing, sim.g.hold, sim.tilt().to_degrees());
        }
    }
    println!("{:?} {:?}", sim.outcome, sim.score);
}
