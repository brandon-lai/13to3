use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Sim};

fn main() {
    let mut sim = Sim::new(Config { seed: 1, condition: Condition::Flight5, assist: 0, tower_damaged: false });
    let mut seen = 0;
    while !sim.finished() && sim.t < 408.1 {
        sim.run(1);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        let c = sim.diag.contact;
        if sim.t > 407.5 && (c.load[0] > 0.0 || c.load[1] > 0.0 || c.strike_speed > 0.0) {
            println!("T+{:.3} z {:.2} p {:?} load {:?} pins {:?} hull_on_arm {} strike {:.2} ground {} force {:?}", sim.t, sim.s.p.z, sim.s.p, c.load, c.pin_contact, c.hull_on_arm, c.strike_speed, c.on_ground, c.force);
            let q = sim.s.q;
            let base = sim.s.p + q.rotate(sim::math::V3::new(0.0,0.0,0.0) - sim.props.cg);
            println!("   base {:?} axis {:?} arm angle {:.2}", base, q.axis_z(), sim.tower.angle.to_degrees());
            break;
        }
    }
}
