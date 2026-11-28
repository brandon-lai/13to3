use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};

fn sim_v3(x: f64) -> sim::math::V3 { sim::math::V3::new(x, 0.0, 0.0) }

fn main() {
    let mut sim = Sim::new(Config { seed: 1, condition: Condition::Flight5, assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    while !sim.finished() && sim.phase != Phase::LandingBurn {
        sim.run(20);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        if matches!(sim.phase, Phase::Descent) && (sim.t - 372.0).abs() < 0.011 {
            sim.steering_search(sim_v3(1.0), true);
        }
        if matches!(sim.phase, Phase::Descent) && sim.t - last >= 2.0 {
            last = sim.t;
            let ax = sim.s.q.axis_z();
            let c = sim.g.axis_cmd;
            let va = sim.s.v - sim.wind.at(sim.altitude());
            let flow = -va.normalized();
            let fw = sim.s.q.rotate(sim.diag.aero.force);
            println!("T+{:6.1} h {:6.0} v=({:6.1},{:5.1},{:6.1}) M {:.2} q {:6.0} pred_x {:7.0} cmd-flow=({:6.3},{:6.3}) axis-flow=({:6.3},{:6.3}) fins=({:5.1},{:5.1},{:5.1},{:5.1}) aeroLat=({:7.0},{:7.0}) ax_lat {:.2}",
                sim.t, sim.altitude(), sim.s.v.x, sim.s.v.y, sim.s.v.z, sim.diag.aero.mach, sim.diag.aero.q, sim.g.predicted.x,
                c.x - flow.x, c.y - flow.y, ax.x - flow.x, ax.y - flow.y,
                sim.fin[0].to_degrees(), sim.fin[1].to_degrees(), sim.fin[2].to_degrees(), sim.fin[3].to_degrees(),
                fw.x, fw.y, fw.x / sim.props.mass);
        }
    }
    println!("{:?} at {:.1} p={:?} v={:?}", sim.phase, sim.t, sim.s.p, sim.s.v);
}
