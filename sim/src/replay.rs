//! Player input and the replay log.
//!
//! Input is latched once per 50 Hz control frame. The log stores only frames where something
//! changed, as a delta-varint frame number, a field mask and the changed bytes, so a whole
//! run with a keyboard is typically a few hundred bytes. A replay is the run's config plus
//! this log; re-simulating it reproduces the run bit for bit.

pub mod button {
    pub const GO: u8 = 1;
    pub const NOGO: u8 = 2;
    pub const IGNITE: u8 = 4;
    pub const THREE: u8 = 8;
    pub const CUTOFF: u8 = 16;
    pub const OPTION_A: u8 = 32;
    pub const OPTION_B: u8 = 64;
    pub const OPTION_C: u8 = 128;
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Input {
    /// Throttle lever, 0..=200 (half-percent steps).
    pub throttle: u8,
    /// Stick, -100..=100.
    pub pitch: i8,
    pub yaw: i8,
    /// Aim point offset on the arms, 0.1 m steps east and north.
    pub aim_x: i8,
    pub aim_y: i8,
    /// Momentary buttons pressed this frame.
    pub buttons: u8,
}

impl Input {
    pub fn lever(&self) -> f64 {
        self.throttle as f64 / 200.0
    }
    pub fn pressed(&self, b: u8) -> bool {
        self.buttons & b != 0
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct InputLog {
    pub entries: Vec<(u32, Input)>,
}

impl InputLog {
    pub fn new() -> InputLog {
        InputLog { entries: Vec::new() }
    }

    pub fn record(&mut self, frame: u64, input: Input) {
        let last = self.entries.last().map(|e| e.1).unwrap_or_default();
        if input != last || input.buttons != 0 {
            self.entries.push((frame as u32, input));
        }
    }

    /// The input in force at `frame`. `cursor` must start at 0 and only move forward.
    pub fn input_at(&self, frame: u64, cursor: &mut usize) -> Input {
        while *cursor + 1 < self.entries.len() && self.entries[*cursor + 1].0 as u64 <= frame {
            *cursor += 1;
        }
        match self.entries.get(*cursor) {
            Some(&(f, i)) if f as u64 <= frame => {
                if f as u64 == frame { i } else { Input { buttons: 0, ..i } }
            }
            _ => Input::default(),
        }
    }

    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.entries.len() * 4 + 4);
        let mut prev_frame = 0u32;
        let mut prev = Input::default();
        for &(frame, i) in &self.entries {
            varint(&mut out, (frame - prev_frame) as u64);
            let fields = [i.throttle, i.pitch as u8, i.yaw as u8, i.aim_x as u8, i.aim_y as u8, i.buttons];
            let olds = [prev.throttle, prev.pitch as u8, prev.yaw as u8, prev.aim_x as u8, prev.aim_y as u8, prev.buttons];
            let mut mask = 0u8;
            for k in 0..6 {
                if fields[k] != olds[k] {
                    mask |= 1 << k;
                }
            }
            out.push(mask);
            for k in 0..6 {
                if mask & (1 << k) != 0 {
                    out.push(fields[k]);
                }
            }
            prev_frame = frame;
            prev = i;
        }
        out
    }

    pub fn decode(bytes: &[u8]) -> Option<InputLog> {
        let mut entries = Vec::new();
        let mut i = 0;
        let mut frame = 0u32;
        let mut cur = [0u8; 6];
        while i < bytes.len() {
            let (delta, n) = read_varint(&bytes[i..])?;
            i += n;
            frame = frame.checked_add(u32::try_from(delta).ok()?)?;
            let mask = *bytes.get(i)?;
            i += 1;
            for (k, field) in cur.iter_mut().enumerate() {
                if mask & (1 << k) != 0 {
                    *field = *bytes.get(i)?;
                    i += 1;
                }
            }
            let input = Input {
                throttle: cur[0].min(200),
                pitch: (cur[1] as i8).clamp(-100, 100),
                yaw: (cur[2] as i8).clamp(-100, 100),
                aim_x: (cur[3] as i8).clamp(-100, 100),
                aim_y: (cur[4] as i8).clamp(-100, 100),
                buttons: cur[5],
            };
            entries.push((frame, input));
        }
        Some(InputLog { entries })
    }
}

fn varint(out: &mut Vec<u8>, mut x: u64) {
    loop {
        let b = (x & 0x7f) as u8;
        x >>= 7;
        if x == 0 {
            out.push(b);
            return;
        }
        out.push(b | 0x80);
    }
}

fn read_varint(b: &[u8]) -> Option<(u64, usize)> {
    let mut x = 0u64;
    for (i, byte) in b.iter().enumerate().take(10) {
        x |= ((byte & 0x7f) as u64) << (7 * i);
        if byte & 0x80 == 0 {
            return Some((x, i + 1));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let mut log = InputLog::new();
        log.record(0, Input::default());
        log.record(3, Input { throttle: 120, ..Default::default() });
        log.record(4, Input { throttle: 120, buttons: button::GO, ..Default::default() });
        log.record(5, Input { throttle: 120, ..Default::default() });
        log.record(900, Input { throttle: 80, pitch: -40, aim_x: 12, ..Default::default() });
        let bytes = log.encode();
        assert!(bytes.len() < 24, "{} bytes", bytes.len());
        assert_eq!(InputLog::decode(&bytes).unwrap(), log);
    }

    #[test]
    fn buttons_fire_on_their_frame_only() {
        let mut log = InputLog::new();
        log.record(10, Input { buttons: button::GO, ..Default::default() });
        let mut c = 0;
        assert!(!log.input_at(9, &mut c).pressed(button::GO));
        assert!(log.input_at(10, &mut c).pressed(button::GO));
        assert!(!log.input_at(11, &mut c).pressed(button::GO));
    }

    #[test]
    fn rejects_truncated_bytes() {
        assert!(InputLog::decode(&[0x80]).is_none());
        assert!(InputLog::decode(&[0x01, 0x01]).is_none());
    }
}
