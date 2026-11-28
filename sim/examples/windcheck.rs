use sim::sim::{Condition, Config, Sim};
fn main() {
    let seed: u64 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(10);
    let sim = Sim::new(Config { seed, condition: Condition::Bad, assist: 0, tower_damaged: false });
    for h in [10.0, 50.0, 100.0, 150.0, 200.0, 300.0, 500.0, 1000.0] {
        let m = sim.wind.mean(h);
        println!("h {:6.0} mean ({:6.1},{:6.1}) shear_alt {:.0} speed {:.1}", h, m.x, m.y, sim.wind.shear_altitude, sim.wind.shear_speed);
    }
}
