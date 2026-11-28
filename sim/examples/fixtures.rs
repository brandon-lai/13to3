//! Writes native reference flights for the cross-build determinism test in tests/sim.test.ts.
use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Sim};

fn fly(cfg: Config) -> Sim {
    let mut sim = Sim::new(cfg);
    let mut seen = 0;
    let mut frame = 0u64;
    while !sim.finished() {
        if cfg.assist == 1 {
            let mut input = sim.input;
            input.throttle = (120 + (frame / 37 % 60)) as u8;
            input.aim_x = ((frame / 91) % 7) as i8 - 3;
            sim.set_input(input);
        }
        sim.run(20);
        frame += 1;
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
    }
    sim
}

fn main() {
    let out = std::env::args().nth(1).unwrap_or_else(|| "../tests/fixtures/native.json".into());
    let cases = [(1u64, Condition::Flight5, 0u8), (5, Condition::Calm, 0), (7, Condition::Typical, 1), (11, Condition::Bad, 0)];
    let mut rows = Vec::new();
    for (seed, condition, assist) in cases {
        let s = fly(Config { seed, condition, assist, tower_damaged: false });
        let log: String = s.log.encode().iter().map(|b| format!("{b:02x}")).collect();
        rows.push(format!(
            "{{\"seed\":{seed},\"condition\":{},\"assist\":{assist},\"log\":\"{log}\",\"hash\":\"{:016x}\",\"outcome\":{},\"score\":{}}}",
            condition as u8, s.hash(), s.outcome as u8, s.score.map(|x| x.total).unwrap_or(0.0)
        ));
    }
    std::fs::create_dir_all(std::path::Path::new(&out).parent().unwrap()).unwrap();
    std::fs::write(&out, format!("[\n{}\n]\n", rows.join(",\n"))).unwrap();
    println!("wrote {} flights to {out}", rows.len());
}
