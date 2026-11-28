//! Compares the times the Flight 5 run crosses each whole kilometre with the webcast's.
use sim::replay::button;
use sim::sim::{Condition, Config, EventKind, Sim};
fn main() {
    let text = std::fs::read_to_string("model/flight5.json").unwrap();
    let i = text.find("\"crossings\"").unwrap();
    let rest = &text[i..];
    let a = rest.find('[').unwrap();
    let end = rest.find("]]").unwrap();
    let body = &rest[a + 1..end + 1];
    let crossings: Vec<(f64, f64)> = body.split("],").filter_map(|s| {
        let n: Vec<f64> = s.trim_matches(|c| c == '[' || c == ']' || c == ' ' || c == '\n').split(',').filter_map(|x| x.trim().parse().ok()).collect();
        if n.len() == 2 { Some((n[0], n[1])) } else { None }
    }).collect();
    let mut sim = Sim::new(Config { seed: 1, condition: Condition::Flight5, assist: 0, tower_damaged: false });
    let mut seen = 0;
    let mut hist: Vec<(f64, f64, f64)> = vec![];
    while !sim.finished() {
        sim.run(2);
        let go = sim.events[seen..].iter().any(|e| e.kind == EventKind::CommitOpen);
        seen = sim.events.len();
        if go { sim.press(button::GO); }
        hist.push((sim.t, sim.altitude() / 1000.0, sim.s.v.norm() * 3.6));
    }
    let apex_i = hist.iter().enumerate().max_by(|a, b| a.1 .1.partial_cmp(&b.1 .1).unwrap()).unwrap().0;
    println!("sim apex {:.2} km at T+{:.2}", hist[apex_i].1, hist[apex_i].0);
    for (t, km) in crossings.iter() {
        let descending = *t > 235.6;
        let range: Box<dyn Iterator<Item = usize>> = if descending { Box::new(apex_i..hist.len() - 1) } else { Box::new(0..apex_i) };
        let mut ts = None;
        for k in range {
            let (h0, h1) = (hist[k].1, hist[k + 1].1);
            if (h0 - km) * (h1 - km) <= 0.0 && h0 != h1 {
                let f = (km - h0) / (h1 - h0);
                ts = Some((hist[k].0 + f * (hist[k + 1].0 - hist[k].0), hist[k].2 + f * (hist[k + 1].2 - hist[k].2)));
                break;
            }
        }
        if let Some((ts, sp)) = ts {
            if descending && ([30.0, 25.0, 20.0, 15.0, 12.0, 10.0, 8.0, 6.0, 5.0, 4.0, 3.0, 2.0, 1.0].contains(km)) { println!("{:3.0} km: webcast T+{:6.2} sim T+{:6.2} diff {:+5.2} s  sim speed {:6.0} km/h", km, t, ts, ts - t, sp); }
        }
    }
}
