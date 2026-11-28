use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Phase, Sim};
fn main() {
    let mut sim = Sim::new(Config { seed: 1, condition: Condition::Calm, assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut last = 0.0;
    while !sim.finished() && sim.t < 408.0 {
        sim.run(20);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        if sim.phase == Phase::Final && sim.t > 400.0 && sim.t - last >= 0.2 {
            last = sim.t;
            let up = sim.earth.up(sim.s.p);
            let c = sim.g.axis_cmd;
            let a = sim.s.q.axis_z();
            let cmd_tilt = c.dot(up).acos().to_degrees();
            let gimb: Vec<String> = sim.engines.e[..3].iter().map(|e| format!("{:5.1},{:5.1}", e.gimbal[0].to_degrees(), e.gimbal[1].to_degrees())).collect();
            let sl: Vec<String> = sim.tanks.iter().map(|t| format!("{:.2}", t.slosh_d[0].hypot(t.slosh_d[1]))).collect();
            println!("T+{:6.1} x {:6.2} vx {:5.2} cmd ({:6.3},{:6.3}) {:4.1}deg  axis ({:6.3},{:6.3}) {:4.1}deg  w ({:6.2},{:6.2})deg/s gimbal {:?} slosh {:?} rcs ({:.2},{:.2})MNm",
                sim.t, sim.s.p.x, sim.s.v.x, c.x, c.y, cmd_tilt, a.x, a.y, sim.tilt().to_degrees(), sim.s.w.x.to_degrees(), sim.s.w.y.to_degrees(), gimb, sl, sim.rcs_torque.x/1e6, sim.rcs_torque.y/1e6);
        }
    }
}
