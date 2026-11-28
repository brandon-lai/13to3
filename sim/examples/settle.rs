use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Sim};

fn main() {
    let mut sim = Sim::new(Config { seed: 1, condition: Condition::Flight5, assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    while !sim.finished() && sim.t < 392.0 {
        sim.run(20);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        if sim.t - last >= 5.0 {
            last = sim.t;
            let sl: Vec<String> = sim.tanks.iter().map(|t| format!("{:.2}", (t.slosh_d[0].hypot(t.slosh_d[1])) / t.radius)).collect();
            println!("T+{:6.1} {:?} settle {:.3} f_axial {:7.3} slosh {:?} modes {:?}", sim.t, sim.phase, sim.settle, sim.diag.specific_force.z, sl,
                sim.modes.iter().map(|m| format!("{:.0}kg w{:.2} z{:.1}", m.mass, m.omega, m.z)).collect::<Vec<_>>());
        }
    }
}
