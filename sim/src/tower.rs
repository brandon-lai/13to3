//! The catch tower: a fixed lattice tower, a launch mount, and two arms on a carriage.
//!
//! Pad frame (ENU): origin on the ground at the launch mount's centre, X east, Y north.
//! The tower stands west of the mount and the arms reach east over it. Closed, the arm
//! centrelines sit either side of a booster centred on the mount, so the catch pins, which
//! point north and south, rest on the arm rails.

use crate::earth::Earth;
use crate::math::{cos, sin, sqrt, Quat, V3, DEG};
use crate::model;
use crate::vehicle::{fin_layout, pin_points, RADIUS};

pub const ARM_OPEN: f64 = model::ARM_OPEN_ANGLE * DEG;
const ARM_RATE: f64 = model::ARM_CLOSE_RATE * DEG;
pub const TOWER_FACE_X: f64 = -model::TOWER_X + model::TOWER_WIDTH * 0.5;
/// Closed arm centreline distance from the booster axis.
pub const ARM_Y: f64 = RADIUS + model::ARM_CLEARANCE + model::ARM_WIDTH * 0.5;
const HULL_K: f64 = 6.0e7;
/// Arm bumpers: closing arms meet the hull through padded rollers, not bare steel.
const BUMPER_K: f64 = 2.5e6;
/// Rotational damping of a caught booster on its pins (N m s per rad/s at full weight).
const PIN_SWING_DAMPING: f64 = 2.5e8;
const GROUND_K: f64 = 2.0e7;
/// Width of the rounded, rollered inner top edge of each arm (m).
const ARM_CHAMFER: f64 = 0.5;

#[derive(Clone, Copy, Debug)]
pub struct Tower {
    /// Current open angle of each arm (rad); 0 is closed.
    pub angle: f64,
    pub closing: bool,
    /// Height of the arm rail tops (m).
    pub rail_z: f64,
    /// The previous flight left this tower damaged; it fails this flight's health check.
    pub damaged_at_start: bool,
    pub sensor_damaged: bool,
    pub load: [f64; 2],
    pub peak_load: [f64; 2],
    pub pin_contact: [bool; 2],
    /// Pins that came down onto a rail and are resting on it. A seated pin stays on the rail
    /// however hard it presses; an unseated one deeper than the rail top is beside the arm.
    pub seated: [bool; 2],
    /// Hull pressing on an arm's side (a closing arm meeting an off-centre booster).
    pub hull_on_arm: bool,
}

impl Tower {
    pub fn new(damaged: bool) -> Tower {
        Tower {
            angle: ARM_OPEN,
            closing: false,
            rail_z: model::ARM_CATCH_HEIGHT,
            damaged_at_start: damaged,
            sensor_damaged: false,
            load: [0.0; 2],
            peak_load: [0.0; 2],
            pin_contact: [false; 2],
            seated: [false; 2],
            hull_on_arm: false,
        }
    }

    pub fn step(&mut self, dt: f64) {
        if self.closing {
            // Against the hull the actuators slow right down and nudge the booster central.
            let rate = if self.hull_on_arm { ARM_RATE * 0.15 } else { ARM_RATE };
            self.angle = (self.angle - rate * dt).max(0.0);
        }
    }

    pub fn closed(&self) -> bool {
        self.angle <= 1e-6
    }

    /// Hinge point, along-arm direction and outward across direction for arm `i`
    /// (0 = north arm, 1 = south arm).
    pub fn arm_frame(&self, i: usize) -> (V3, V3, V3) {
        let s = if i == 0 { 1.0 } else { -1.0 };
        let hinge = V3::new(TOWER_FACE_X, s * ARM_Y, 0.0);
        let dir = V3::new(cos(self.angle), s * sin(self.angle), 0.0);
        let out = V3::new(-sin(self.angle), s * cos(self.angle), 0.0);
        (hinge, dir, out)
    }

    /// Catch target for the booster axis, on the ground plane.
    pub fn target() -> V3 {
        V3::ZERO
    }
}

/// Rigid body state needed to evaluate contacts.
pub struct Pose {
    pub p: V3,
    pub v: V3,
    pub q: Quat,
    pub w: V3,
    pub cg: V3,
    pub mass: f64,
    pub length: f64,
}

impl Pose {
    /// World position and velocity of a body-frame point.
    fn point(&self, b: V3) -> (V3, V3) {
        let r = b - self.cg;
        let pw = self.p + self.q.rotate(r);
        let vw = self.v + self.q.rotate(self.w.cross(r));
        (pw, vw)
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Contact {
    /// Total contact force, world axes (N).
    pub force: V3,
    /// Moment about the CG, body axes (N m).
    pub torque: V3,
    pub load: [f64; 2],
    /// Sideways bumper force on each arm (N).
    pub side_load: [f64; 2],
    pub pin_contact: [bool; 2],
    pub hull_on_arm: bool,
    /// Worst normal speed into the tower or mount (m/s); 0 if untouched.
    pub strike_speed: f64,
    pub strike_depth: f64,
    /// Worst vertical speed of any point touching the ground or sea (m/s).
    pub ground_speed: f64,
    pub on_ground: bool,
}

fn push(out: &mut Contact, pose: &Pose, b: V3, f: V3) {
    out.force += f;
    let fb = pose.q.rotate_inv(f);
    out.torque += (b - pose.cg).cross(fb);
}

/// Penetration of a point into an axis-aligned box given by centre and half extents,
/// in a frame defined by orthonormal axes. Returns (depth, outward normal) if inside.
fn box_penetration(p: V3, centre: V3, ax: [V3; 3], half: [f64; 3]) -> Option<(f64, V3)> {
    let d = p - centre;
    let mut best = f64::INFINITY;
    let mut normal = V3::ZERO;
    for k in 0..3 {
        let c = d.dot(ax[k]);
        let pen = half[k] - c.abs();
        if pen <= 0.0 {
            return None;
        }
        if pen < best {
            best = pen;
            normal = if c >= 0.0 { ax[k] } else { -ax[k] };
        }
    }
    Some((best, normal))
}

fn hull_points(length: f64) -> impl Iterator<Item = V3> {
    const ZS: [f64; 13] = [0.4, 3.0, 8.0, 15.0, 22.0, 30.0, 38.0, 46.0, 54.0, 60.0, 64.0, 67.0, 70.5];
    let fins = fin_layout();
    let ring = ZS.into_iter().filter(move |z| *z < length).flat_map(|z| {
        (0..16).map(move |k| {
            let a = k as f64 * 22.5 * DEG;
            V3::new(RADIUS * cos(a), RADIUS * sin(a), z)
        })
    });
    let tips = (0..8).map(move |k| {
        let f = fins[k / 2];
        let reach = RADIUS + model::GRIDFIN_SPAN;
        let z = model::GRIDFIN_Z + if k % 2 == 0 { 0.5 } else { -0.5 };
        V3::new(f.radial.x * reach, f.radial.y * reach, z)
    });
    ring.chain(tips)
}

/// Distance from a point to the booster's axis segment, to skip far-away colliders cheaply.
fn axis_distance(pose: &Pose, p: V3) -> f64 {
    let (a, _) = pose.point(V3::ZERO);
    let (b, _) = pose.point(V3::new(0.0, 0.0, pose.length));
    let ab = b - a;
    let t = ((p - a).dot(ab) / ab.norm2()).clamp(0.0, 1.0);
    (a + ab * t - p).norm()
}

pub fn contacts(tower: &Tower, earth: &Earth, pose: &Pose) -> Contact {
    let mut out = Contact::default();
    let near_pad = pose.p.hnorm() < 160.0 && pose.p.z < 260.0;
    let low = earth.altitude(pose.p) < pose.length + 20.0;
    if !near_pad && !low {
        return out;
    }
    let k_pin = model::PIN_STIFFNESS;
    let c_pin = 2.0 * model::PIN_DAMPING * sqrt(k_pin * pose.mass * 0.5);

    if near_pad {
        // Catch pins on the arm rails.
        for (pi, b) in pin_points().iter().enumerate() {
            let (pw, vw) = pose.point(*b);
            for arm in 0..2 {
                let (hinge, dir, out_dir) = tower.arm_frame(arm);
                let rel = pw - hinge;
                let s = rel.dot(dir);
                let c = rel.dot(out_dir);
                let pen = tower.rail_z - pw.z;
                // A pin first touching deeper than this is beside the arm, not on its rail.
                let reach = if tower.seated[pi] { 1.5 } else { 0.35 };
                if s < 0.0 || s > model::ARM_LENGTH || c.abs() > model::ARM_WIDTH * 0.5 || pen <= 0.0 || pen > reach {
                    continue;
                }
                let fn_ = (k_pin * pen - c_pin * vw.z).max(0.0);
                let vt = V3::new(vw.x, vw.y, 0.0);
                let vtn = vt.norm();
                let ft = vt * (-model::PIN_FRICTION * fn_ / vtn.max(0.05));
                push(&mut out, pose, *b, V3::new(ft.x, ft.y, fn_));
                out.load[arm] += fn_;
                out.pin_contact[pi] = true;
            }
        }
        // Hanging from its pins the booster is a 45 m pendulum. The pin-to-rail friction couple
        // and the closed arms' bumpers damp the swing, scaled by how much weight the pins carry.
        let carried = (out.load[0] + out.load[1]) / (pose.mass * 9.79);
        if carried > 0.05 {
            let damping = PIN_SWING_DAMPING * carried.min(1.5);
            out.torque += V3::new(-pose.w.x * damping, -pose.w.y * damping, -pose.w.z * damping * 0.3);
        }

        let tower_centre = V3::new(-model::TOWER_X, 0.0, model::TOWER_HEIGHT * 0.5);
        let tower_half = [model::TOWER_WIDTH * 0.5, model::TOWER_WIDTH * 0.5, model::TOWER_HEIGHT * 0.5];
        let near_tower = axis_distance(pose, V3::new(TOWER_FACE_X, 0.0, pose.p.z.clamp(0.0, model::TOWER_HEIGHT))) < 30.0;
        let near_mount = pose.p.hnorm() < 30.0 && pose.p.z - model::MOUNT_HEIGHT < pose.length;
        let near_arms = (pose.p.z - tower.rail_z).abs() < pose.length + 5.0;
        if near_tower || near_mount || near_arms {
            let k_c = 2.0 * 0.5 * sqrt(HULL_K * pose.mass * 0.25);
            for b in hull_points(pose.length) {
                let (pw, vw) = pose.point(b);
                if near_tower {
                    if let Some((depth, n)) = box_penetration(pw, tower_centre, [V3::X, V3::Y, V3::Z], tower_half) {
                        let vn = vw.dot(n);
                        out.strike_speed = out.strike_speed.max((-vn).max(0.0)).max(0.05);
                        out.strike_depth = out.strike_depth.max(depth);
                        push(&mut out, pose, b, n * (HULL_K * depth - k_c * vn).max(0.0));
                    }
                }
                if near_mount && pw.z < model::MOUNT_HEIGHT && pw.z > 0.0 {
                    let r = pw.hnorm();
                    if r < model::MOUNT_RADIUS {
                        let depth = model::MOUNT_HEIGHT - pw.z;
                        let n = V3::Z;
                        let vn = vw.dot(n);
                        out.strike_speed = out.strike_speed.max((-vn).max(0.0)).max(0.05);
                        out.strike_depth = out.strike_depth.max(depth.min(model::MOUNT_RADIUS - r));
                        push(&mut out, pose, b, n * (HULL_K * depth.min(1.0) - k_c * vn).max(0.0));
                    }
                }
                if near_arms {
                    for arm in 0..2 {
                        let (hinge, dir, out_dir) = tower.arm_frame(arm);
                        let centre = hinge + dir * (model::ARM_LENGTH * 0.5) + V3::new(0.0, 0.0, tower.rail_z - model::ARM_DEPTH * 0.5);
                        let half = [model::ARM_LENGTH * 0.5, model::ARM_WIDTH * 0.5, model::ARM_DEPTH * 0.5];
                        if let Some((depth, n)) = box_penetration(pw, centre, [dir, out_dir, V3::Z], half) {
                            // The inner top edge is rounded and carries rollers, so a hull
                            // coming down just inside it is guided toward the centre rather
                            // than landing on the arm.
                            // `out_dir` points away from the booster, so the inner face is at
                            // -ARM_WIDTH / 2 across the arm.
                            let edge = (pw - centre).dot(out_dir) + model::ARM_WIDTH * 0.5;
                            let (depth, n) = if n.z > 0.5 && edge < ARM_CHAMFER { (edge, -out_dir) } else { (depth, n) };
                            let vn = vw.dot(n);
                            if n.z.abs() < 0.5 {
                                // Side contact: the bumpers push the hull toward the centre.
                                let k_b = 2.0 * 0.7 * sqrt(BUMPER_K * pose.mass * 0.25);
                                let f = (BUMPER_K * depth - k_b * vn).max(0.0);
                                push(&mut out, pose, b, n * f);
                                out.side_load[arm] += f;
                                out.hull_on_arm = true;
                            } else {
                                // Hull coming down on the arm's top or up into its underside.
                                let f = (HULL_K * depth - k_c * vn).max(0.0);
                                push(&mut out, pose, b, n * f);
                                out.load[arm] += f;
                            }
                        }
                    }
                }
            }
        }
    }

    if low {
        // Ground and sea: a stiff floor on the curved surface with friction.
        let c_g = 2.0 * 0.7 * sqrt(GROUND_K * pose.mass * 0.25);
        for b in hull_points(pose.length).filter(|b| b.z < 9.0 || b.z > pose.length - 9.0) {
            let (pw, vw) = pose.point(b);
            let h = earth.altitude(pw);
            if h >= 0.0 {
                continue;
            }
            let up = earth.up(pw);
            let vn = vw.dot(up);
            out.on_ground = true;
            out.ground_speed = out.ground_speed.max(-vn);
            let fn_ = (GROUND_K * (-h).min(2.0) - c_g * vn).max(0.0);
            let vt = vw - up * vn;
            let ft = vt * (-0.5 * fn_ / vt.norm().max(0.1));
            push(&mut out, pose, b, up * fn_ + ft);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pose_at(p: V3, v: V3, mass: f64) -> Pose {
        // Rolled so body +X (pin A) points north at the north arm.
        let q = Quat::from_axis_angle(V3::Z, 90.0 * DEG);
        Pose { p, v, q, w: V3::ZERO, cg: V3::new(0.0, 0.0, 25.0), mass, length: 69.2 }
    }

    #[test]
    fn closed_arms_bracket_a_centred_booster() {
        let mut t = Tower::new(false);
        t.angle = 0.0;
        // Booster centred over the mount with its pins 5 cm into the rails.
        let cg_height = model::ARM_CATCH_HEIGHT - (model::PIN_Z - 0.15 - 25.0) - 0.05;
        let c = contacts(&t, &Earth::default(), &pose_at(V3::new(0.0, 0.0, cg_height), V3::ZERO, 300_000.0));
        assert!(c.pin_contact[0] && c.pin_contact[1], "{c:?}");
        assert!(!c.hull_on_arm);
        assert!(c.strike_speed == 0.0);
        assert!((c.force.z - 2.0 * model::PIN_STIFFNESS * 0.05).abs() < 1.0);
    }

    #[test]
    fn open_arms_let_the_booster_through() {
        let t = Tower::new(false);
        let cg_height = model::ARM_CATCH_HEIGHT - (model::PIN_Z - 0.15 - 25.0) - 0.05;
        let c = contacts(&t, &Earth::default(), &pose_at(V3::new(0.0, 0.0, cg_height), V3::ZERO, 300_000.0));
        assert!(!c.pin_contact[0] && !c.pin_contact[1]);
    }

    #[test]
    fn drifting_into_the_tower_is_a_strike() {
        let t = Tower::new(false);
        let p = V3::new(TOWER_FACE_X + RADIUS - 0.2, 0.0, 60.0);
        let c = contacts(&t, &Earth::default(), &pose_at(p, V3::new(-3.0, 0.0, 0.0), 300_000.0));
        assert!(c.strike_speed > 2.0, "{c:?}");
    }
}
