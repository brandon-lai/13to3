use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};
fn main() {
    let cond: u8 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(1);
    let seed: u64 = std::env::args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(6);
    let mut sim = Sim::new(Config { seed, condition: Condition::from_u8(cond), assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    while !sim.finished() {
        sim.run(5);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        let pins = sim.pin_world();
        let pin_above = pins[0].z.min(pins[1].z) - sim.tower.rail_z;
        if matches!(sim.phase, Phase::Final | Phase::Caught) && pin_above < 25.0 && sim.t - last >= 0.2 {
            last = sim.t;
            println!("T+{:6.2} {:?} p=({:5.2},{:5.2},{:6.2}) v=({:5.2},{:5.2},{:5.2}) tilt {:4.1} pins z=({:5.2},{:5.2}) y=({:5.2},{:5.2}) above {:5.2} arm {:4.1} closing {} contact {:?} load {:.2}/{:.2}MN side {:?} thr {:.2} n {} hold {} m {:.0}t prop {:?}",
                sim.t, sim.phase, sim.s.p.x, sim.s.p.y, sim.s.p.z, sim.s.v.x, sim.s.v.y, sim.s.v.z, sim.tilt().to_degrees(), pins[0].z, pins[1].z, pins[0].y, pins[1].y, pin_above, sim.tower.angle.to_degrees(), sim.tower.closing, sim.tower.pin_contact, sim.tower.load[0]/1e6, sim.tower.load[1]/1e6, sim.diag.contact.side_load.map(|x| (x/1e6*100.0).round()/100.0), sim.g.throttle, sim.engines.burning_count(), sim.g.hold, sim.props.mass/1e3, sim.tanks.iter().map(|t| (t.mass/1e3).round()).collect::<Vec<_>>());
        }
    }
    println!("{:?}", sim.outcome);
}
