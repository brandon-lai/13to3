//! The leaderboard re-simulates every submitted run from its seed and input log, so the core
//! has to reproduce a flight bit for bit.

use sim::replay::{button, InputLog};
use sim::sim::{Condition, Config, EventKind, Sim};

fn config(seed: u64, condition: Condition, assist: u8) -> Config {
    Config { seed, condition, assist, tower_damaged: false }
}

/// Flies to the end, pressing GO when the commit opens and, at level 1, working the throttle
/// lever in a fixed pattern so the log has real content to replay.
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
        if go {
            sim.press(button::GO);
        }
    }
    sim
}

fn replay(cfg: Config, bytes: &[u8]) -> Sim {
    let mut sim = Sim::new(cfg);
    sim.start_replay(InputLog::decode(bytes).expect("log decodes"));
    sim.run(700_000);
    sim
}

#[test]
fn the_same_seed_flies_the_same_flight() {
    let cfg = config(3, Condition::Typical, 0);
    let a = fly(cfg);
    let b = fly(cfg);
    assert_eq!(a.hash(), b.hash());
    assert_eq!(a.outcome, b.outcome);
}

#[test]
fn different_seeds_fly_different_flights() {
    let a = fly(config(3, Condition::Typical, 0));
    let b = fly(config(4, Condition::Typical, 0));
    assert_ne!(a.hash(), b.hash());
}

#[test]
fn an_encoded_log_replays_to_the_same_end() {
    for cfg in [config(5, Condition::Calm, 0), config(7, Condition::Typical, 1)] {
        let live = fly(cfg);
        let bytes = live.log.encode();
        let again = replay(cfg, &bytes);
        assert!(again.finished());
        assert_eq!(again.hash(), live.hash(), "{cfg:?}");
        assert_eq!(again.outcome, live.outcome);
        assert_eq!(again.score.map(|s| s.total), live.score.map(|s| s.total));
    }
}

#[test]
fn a_log_with_the_go_call_removed_is_a_different_flight() {
    // A forged log cannot keep a result it did not earn: the server re-flies the inputs, so
    // dropping the GO call turns a catch into an ocean divert.
    let cfg = config(5, Condition::Calm, 0);
    let live = fly(cfg);
    let mut forged = live.log.clone();
    for e in forged.entries.iter_mut() {
        e.1.buttons &= !button::GO;
    }
    let again = replay(cfg, &forged.encode());
    assert_ne!(again.hash(), live.hash());
    assert_ne!(again.outcome, live.outcome);
}

#[test]
fn garbage_does_not_decode_into_a_run() {
    assert!(InputLog::decode(&[0xff, 0xff, 0xff, 0xff, 0xff, 0xff]).is_none());
    assert!(InputLog::decode(&[0x01, 0x3f]).is_none());
}
