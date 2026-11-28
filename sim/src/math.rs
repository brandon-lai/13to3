//! Vectors, quaternions and the only transcendental functions the core may call.
//!
//! Every transcendental goes through `libm` (pure Rust), never `f64::sin` and friends,
//! so the browser build, the server build and native tests produce bit-identical runs.

use core::ops::{Add, AddAssign, Div, Mul, Neg, Sub, SubAssign};

#[inline]
pub fn sin(x: f64) -> f64 {
    libm::sin(x)
}
#[inline]
pub fn cos(x: f64) -> f64 {
    libm::cos(x)
}
#[inline]
pub fn tan(x: f64) -> f64 {
    libm::tan(x)
}
#[inline]
pub fn asin(x: f64) -> f64 {
    libm::asin(x.clamp(-1.0, 1.0))
}
#[inline]
pub fn acos(x: f64) -> f64 {
    libm::acos(x.clamp(-1.0, 1.0))
}
#[inline]
pub fn atan2(y: f64, x: f64) -> f64 {
    libm::atan2(y, x)
}
#[inline]
pub fn exp(x: f64) -> f64 {
    libm::exp(x)
}
#[inline]
pub fn ln(x: f64) -> f64 {
    libm::log(x)
}
#[inline]
pub fn pow(x: f64, y: f64) -> f64 {
    libm::pow(x, y)
}
#[inline]
pub fn tanh(x: f64) -> f64 {
    libm::tanh(x)
}
/// IEEE 754 requires sqrt to be correctly rounded, so the hardware instruction is deterministic.
#[inline]
pub fn sqrt(x: f64) -> f64 {
    x.sqrt()
}

pub const DEG: f64 = core::f64::consts::PI / 180.0;
pub const PI: f64 = core::f64::consts::PI;

#[inline]
pub fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

#[inline]
pub fn smoothstep(e0: f64, e1: f64, x: f64) -> f64 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Moves `x` toward `target` by at most `max_step`.
#[inline]
pub fn approach(x: f64, target: f64, max_step: f64) -> f64 {
    if target > x { (x + max_step).min(target) } else { (x - max_step).max(target) }
}

/// Piecewise-linear lookup in a table of (x, y) pairs sorted by x; clamps at the ends.
pub fn table(xs: &[f64], ys: &[f64], x: f64) -> f64 {
    debug_assert_eq!(xs.len(), ys.len());
    let n = xs.len();
    if x <= xs[0] {
        return ys[0];
    }
    if x >= xs[n - 1] {
        return ys[n - 1];
    }
    let mut i = 1;
    while xs[i] < x {
        i += 1;
    }
    let t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
    ys[i - 1] + (ys[i] - ys[i - 1]) * t
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl V3 {
    pub const ZERO: V3 = V3 { x: 0.0, y: 0.0, z: 0.0 };
    pub const X: V3 = V3 { x: 1.0, y: 0.0, z: 0.0 };
    pub const Y: V3 = V3 { x: 0.0, y: 1.0, z: 0.0 };
    pub const Z: V3 = V3 { x: 0.0, y: 0.0, z: 1.0 };

    #[inline]
    pub const fn new(x: f64, y: f64, z: f64) -> V3 {
        V3 { x, y, z }
    }
    #[inline]
    pub fn dot(self, o: V3) -> f64 {
        self.x * o.x + self.y * o.y + self.z * o.z
    }
    #[inline]
    pub fn cross(self, o: V3) -> V3 {
        V3::new(self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x)
    }
    #[inline]
    pub fn norm2(self) -> f64 {
        self.dot(self)
    }
    #[inline]
    pub fn norm(self) -> f64 {
        sqrt(self.norm2())
    }
    #[inline]
    pub fn normalized(self) -> V3 {
        let n = self.norm();
        if n > 1e-300 { self * (1.0 / n) } else { V3::ZERO }
    }
    #[inline]
    pub fn horizontal(self) -> V3 {
        V3::new(self.x, self.y, 0.0)
    }
    #[inline]
    pub fn hnorm(self) -> f64 {
        sqrt(self.x * self.x + self.y * self.y)
    }
    #[inline]
    pub fn lerp(self, o: V3, t: f64) -> V3 {
        self + (o - self) * t
    }
    /// Component of `self` perpendicular to unit vector `n`.
    #[inline]
    pub fn reject(self, n: V3) -> V3 {
        self - n * self.dot(n)
    }
    #[inline]
    pub fn clamp_norm(self, max: f64) -> V3 {
        let n = self.norm();
        if n > max && n > 0.0 { self * (max / n) } else { self }
    }
}

impl Add for V3 {
    type Output = V3;
    #[inline]
    fn add(self, o: V3) -> V3 {
        V3::new(self.x + o.x, self.y + o.y, self.z + o.z)
    }
}
impl Sub for V3 {
    type Output = V3;
    #[inline]
    fn sub(self, o: V3) -> V3 {
        V3::new(self.x - o.x, self.y - o.y, self.z - o.z)
    }
}
impl Mul<f64> for V3 {
    type Output = V3;
    #[inline]
    fn mul(self, s: f64) -> V3 {
        V3::new(self.x * s, self.y * s, self.z * s)
    }
}
impl Div<f64> for V3 {
    type Output = V3;
    #[inline]
    fn div(self, s: f64) -> V3 {
        V3::new(self.x / s, self.y / s, self.z / s)
    }
}
impl Neg for V3 {
    type Output = V3;
    #[inline]
    fn neg(self) -> V3 {
        V3::new(-self.x, -self.y, -self.z)
    }
}
impl AddAssign for V3 {
    #[inline]
    fn add_assign(&mut self, o: V3) {
        self.x += o.x;
        self.y += o.y;
        self.z += o.z;
    }
}
impl SubAssign for V3 {
    #[inline]
    fn sub_assign(&mut self, o: V3) {
        self.x -= o.x;
        self.y -= o.y;
        self.z -= o.z;
    }
}

/// Unit quaternion. As an attitude it maps body coordinates to the local (ENU) frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Quat {
    pub w: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Default for Quat {
    fn default() -> Self {
        Quat::IDENTITY
    }
}

impl Quat {
    pub const IDENTITY: Quat = Quat { w: 1.0, x: 0.0, y: 0.0, z: 0.0 };

    #[inline]
    pub fn new(w: f64, x: f64, y: f64, z: f64) -> Quat {
        Quat { w, x, y, z }
    }

    pub fn from_axis_angle(axis: V3, angle: f64) -> Quat {
        let a = axis.normalized();
        let s = sin(angle * 0.5);
        Quat::new(cos(angle * 0.5), a.x * s, a.y * s, a.z * s)
    }

    /// Attitude whose body +Z points along `axis` and body +X lies as close as possible to `x_hint`.
    pub fn from_axes(axis: V3, x_hint: V3) -> Quat {
        let z = axis.normalized();
        let mut x = x_hint.reject(z);
        if x.norm2() < 1e-12 {
            x = V3::X.reject(z);
            if x.norm2() < 1e-12 {
                x = V3::Y.reject(z);
            }
        }
        let x = x.normalized();
        let y = z.cross(x);
        Quat::from_matrix_cols(x, y, z)
    }

    /// Quaternion from a rotation matrix given by its columns (body axes expressed in the parent).
    pub fn from_matrix_cols(c0: V3, c1: V3, c2: V3) -> Quat {
        let (m00, m01, m02) = (c0.x, c1.x, c2.x);
        let (m10, m11, m12) = (c0.y, c1.y, c2.y);
        let (m20, m21, m22) = (c0.z, c1.z, c2.z);
        let tr = m00 + m11 + m22;
        let q = if tr > 0.0 {
            let s = sqrt(tr + 1.0) * 2.0;
            Quat::new(0.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s)
        } else if m00 > m11 && m00 > m22 {
            let s = sqrt(1.0 + m00 - m11 - m22) * 2.0;
            Quat::new((m21 - m12) / s, 0.25 * s, (m01 + m10) / s, (m02 + m20) / s)
        } else if m11 > m22 {
            let s = sqrt(1.0 + m11 - m00 - m22) * 2.0;
            Quat::new((m02 - m20) / s, (m01 + m10) / s, 0.25 * s, (m12 + m21) / s)
        } else {
            let s = sqrt(1.0 + m22 - m00 - m11) * 2.0;
            Quat::new((m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, 0.25 * s)
        };
        q.normalized()
    }

    #[inline]
    pub fn conj(self) -> Quat {
        Quat::new(self.w, -self.x, -self.y, -self.z)
    }

    #[inline]
    pub fn mul(self, o: Quat) -> Quat {
        Quat::new(
            self.w * o.w - self.x * o.x - self.y * o.y - self.z * o.z,
            self.w * o.x + self.x * o.w + self.y * o.z - self.z * o.y,
            self.w * o.y - self.x * o.z + self.y * o.w + self.z * o.x,
            self.w * o.z + self.x * o.y - self.y * o.x + self.z * o.w,
        )
    }

    #[inline]
    pub fn norm(self) -> f64 {
        sqrt(self.w * self.w + self.x * self.x + self.y * self.y + self.z * self.z)
    }

    #[inline]
    pub fn normalized(self) -> Quat {
        let n = self.norm();
        Quat::new(self.w / n, self.x / n, self.y / n, self.z / n)
    }

    /// Rotates a body-frame vector into the parent frame.
    #[inline]
    pub fn rotate(self, v: V3) -> V3 {
        let u = V3::new(self.x, self.y, self.z);
        let t = u.cross(v) * 2.0;
        v + t * self.w + u.cross(t)
    }

    /// Rotates a parent-frame vector into the body frame.
    #[inline]
    pub fn rotate_inv(self, v: V3) -> V3 {
        self.conj().rotate(v)
    }

    /// Time derivative for body angular velocity `w_body` (rad/s).
    #[inline]
    pub fn derivative(self, w_body: V3) -> Quat {
        let o = Quat::new(0.0, w_body.x, w_body.y, w_body.z);
        let d = self.mul(o);
        Quat::new(0.5 * d.w, 0.5 * d.x, 0.5 * d.y, 0.5 * d.z)
    }

    #[inline]
    pub fn add_scaled(self, d: Quat, s: f64) -> Quat {
        Quat::new(self.w + d.w * s, self.x + d.x * s, self.y + d.y * s, self.z + d.z * s)
    }

    /// Rotation vector (axis * angle) of this quaternion, shortest way round.
    pub fn to_rotation_vector(self) -> V3 {
        let q = if self.w < 0.0 { Quat::new(-self.w, -self.x, -self.y, -self.z) } else { self };
        let v = V3::new(q.x, q.y, q.z);
        let s = v.norm();
        if s < 1e-12 {
            return v * 2.0;
        }
        let angle = 2.0 * atan2(s, q.w);
        v * (angle / s)
    }

    /// Body +Z axis expressed in the parent frame.
    #[inline]
    pub fn axis_z(self) -> V3 {
        self.rotate(V3::Z)
    }
    #[inline]
    pub fn axis_x(self) -> V3 {
        self.rotate(V3::X)
    }
    #[inline]
    pub fn axis_y(self) -> V3 {
        self.rotate(V3::Y)
    }
}

/// Symmetric 3x3 matrix, used for inertia tensors.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Sym3 {
    pub xx: f64,
    pub yy: f64,
    pub zz: f64,
    pub xy: f64,
    pub xz: f64,
    pub yz: f64,
}

impl Sym3 {
    pub fn diag(xx: f64, yy: f64, zz: f64) -> Sym3 {
        Sym3 { xx, yy, zz, xy: 0.0, xz: 0.0, yz: 0.0 }
    }
    pub fn mul(self, v: V3) -> V3 {
        V3::new(
            self.xx * v.x + self.xy * v.y + self.xz * v.z,
            self.xy * v.x + self.yy * v.y + self.yz * v.z,
            self.xz * v.x + self.yz * v.y + self.zz * v.z,
        )
    }
    pub fn add(self, o: Sym3) -> Sym3 {
        Sym3 {
            xx: self.xx + o.xx,
            yy: self.yy + o.yy,
            zz: self.zz + o.zz,
            xy: self.xy + o.xy,
            xz: self.xz + o.xz,
            yz: self.yz + o.yz,
        }
    }
    /// Parallel-axis term for a point mass `m` at offset `d` from the reference point.
    pub fn point(m: f64, d: V3) -> Sym3 {
        Sym3 {
            xx: m * (d.y * d.y + d.z * d.z),
            yy: m * (d.x * d.x + d.z * d.z),
            zz: m * (d.x * d.x + d.y * d.y),
            xy: -m * d.x * d.y,
            xz: -m * d.x * d.z,
            yz: -m * d.y * d.z,
        }
    }
    pub fn inverse(self) -> Sym3 {
        let (a, b, c, d, e, f) = (self.xx, self.yy, self.zz, self.xy, self.xz, self.yz);
        let det = a * (b * c - f * f) - d * (d * c - f * e) + e * (d * f - b * e);
        let inv = 1.0 / det;
        Sym3 {
            xx: (b * c - f * f) * inv,
            yy: (a * c - e * e) * inv,
            zz: (a * b - d * d) * inv,
            xy: (e * f - d * c) * inv,
            xz: (d * f - b * e) * inv,
            yz: (d * e - a * f) * inv,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quaternion_round_trip() {
        let q = Quat::from_axis_angle(V3::new(0.3, -0.5, 0.8), 1.1);
        let v = V3::new(1.0, 2.0, -3.0);
        let back = q.rotate_inv(q.rotate(v));
        assert!((back - v).norm() < 1e-12);
    }

    #[test]
    fn from_axes_points_body_z() {
        let axis = V3::new(-0.6, 0.1, 0.79).normalized();
        let q = Quat::from_axes(axis, V3::Y);
        assert!((q.axis_z() - axis).norm() < 1e-12);
        assert!(q.axis_x().dot(axis).abs() < 1e-12);
    }

    #[test]
    fn inverse_inertia() {
        let i = Sym3 { xx: 4.0, yy: 5.0, zz: 6.0, xy: 0.5, xz: -0.2, yz: 0.1 };
        let v = V3::new(0.3, -1.0, 2.0);
        let back = i.inverse().mul(i.mul(v));
        assert!((back - v).norm() < 1e-12);
    }

    #[test]
    fn table_clamps_and_interpolates() {
        let xs = [0.0, 1.0, 3.0];
        let ys = [10.0, 20.0, 0.0];
        assert_eq!(table(&xs, &ys, -1.0), 10.0);
        assert_eq!(table(&xs, &ys, 2.0), 10.0);
        assert_eq!(table(&xs, &ys, 9.0), 0.0);
    }
}
