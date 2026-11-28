use sim::aero::{evaluate, Flow};
use sim::atmosphere::air;
use sim::math::{Quat, V3};
use sim::vehicle::{fin_layout, N_FINS};

fn main() {
    let fins = fin_layout();
    let cg = V3::new(0.0, 0.0, 21.5);
    for (h, speed) in [(30000.0, 1100.0), (15000.0, 900.0), (8000.0, 600.0), (3000.0, 380.0)] {
        let a = air(h);
        let va = V3::new(0.0, 0.0, -speed);
        println!("h {h} M {:.2} q {:.0}", speed / a.sound, 0.5 * a.density * speed * speed);
        for deg in [-15.0f64, -10.0, -7.0, -4.0, -2.0, 0.0, 2.0, 4.0, 7.0, 10.0, 15.0] {
            // Nose tilted toward +X by `deg` from straight up, body falling straight down.
            let axis = Quat::from_axis_angle(V3::Y, deg.to_radians()).rotate(V3::Z);
            let q = Quat::from_axes(axis, V3::Y);
            let v_air = q.rotate_inv(va);
            let eval = |d: [f64; N_FINS]| evaluate(&Flow { v_air, omega: V3::ZERO, cg, air: &a, length: 69.2, fins: &fins, fin_deflection: &d, thrust: 0.0 });
            let bare = eval([0.0; N_FINS]);
            // Trim by searching common pitch deflection pattern numerically (fins pair signs as allocator uses).
            let mut best = (f64::INFINITY, [0.0; N_FINS]);
            for k in -40..=40 {
                let d = k as f64 * 0.5f64.to_radians();
                for pat in [[1.0, 1.0, -1.0, -1.0], [-1.0, -1.0, 1.0, 1.0], [1.0, -1.0, 1.0, -1.0], [1.0, -1.0, -1.0, 1.0]] {
                    let fd = [d * pat[0], d * pat[1], d * pat[2], d * pat[3]];
                    let r = eval(fd);
                    let m = q.rotate(r.torque).y.abs();
                    if m < best.0 { best = (m, fd); }
                }
            }
            let trimmed = eval(best.1);
            let fb = q.rotate(bare.force);
            let ft = q.rotate(trimmed.force);
            println!("  tilt {:6.1}  bare lat {:8.0} kN  bare My {:8.0} kNm  trimmed lat {:8.0} kN  fins {:5.1} deg  residual My {:6.0}", deg, fb.x / 1e3, q.rotate(bare.torque).y / 1e3, ft.x / 1e3, best.1[0].to_degrees(), q.rotate(trimmed.torque).y / 1e3);
        }
    }
}
