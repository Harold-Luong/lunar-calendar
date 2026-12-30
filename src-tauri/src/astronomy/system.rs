//! Simultaneous geometric ICRF states, independent of the airless Earth sky.
use super::{Body, Engine, Epoch, Frame, Vector3, DAY, EARTH_J2000, MOON_J2000, SUN_J2000};
use serde::Serialize;
use std::f64::consts::TAU;

#[derive(Serialize)]
pub struct SolarBody {
    pub id: i32,
    pub parent: i32,
    #[serde(flatten)]
    pub state: Body, // relative to parent, km and km/s
}

#[derive(Serialize)]
pub struct SolarPath {
    pub id: i32,
    pub points: Vec<[f64; 3]>,
}

// Sidereal periods in days are only used to count whole revolutions,
// never to accumulate phase over the 300 years.
const YEARS: [f64; 9] = [
    87.969, 224.701, 365.256, 686.980, 4332.59, 10759.22, 30688.5, 60182., 90560.,
];
const COUNT: usize = 3426;
const BLOCK: usize = 4 + COUNT * 24;
const DATA: &[u8; 20 * BLOCK] = include_bytes!("../../astronomy/satellites.bin");
// Approximate sidereal period and satellite GM (km³/s²), JPL satellite tables.
const MOONS: [(f64, f64); 20] = [
    (0.31891, 0.000709),
    (1.26244, 0.000096),
    (1.769138, 5959.915),
    (3.551181, 3202.712),
    (7.154553, 9887.833),
    (16.689, 7179.283),
    (0.942422, 2.503),
    (1.370218, 7.210),
    (1.887802, 41.214),
    (2.736916, 73.116),
    (4.517503, 153.942),
    (15.945, 8978.137),
    (79.33, 120.515),
    (2.520379, 83.5),
    (4.144177, 85.1),
    (8.705869, 226.9),
    (13.463237, 205.3),
    (1.413479, 4.3),
    (5.87685, 1428.495),
    (6.387222, 106.1),
];
const SYSTEM_GM: [f64; 10] = [
    0.,
    0.,
    0.,
    0.,
    42828.375816,
    126712764.1,
    37940584.8418,
    5794556.4,
    6836527.1,
    975.5,
];

fn sample(block: &[u8], index: usize) -> (Vector3, Vector3) {
    let bytes = &block[4 + index * 24..];
    let value = |i: usize| f32::from_le_bytes(bytes[i..i + 4].try_into().unwrap()) as f64;
    (
        Vector3::new(value(0), value(4), value(8)),
        Vector3::new(value(12), value(16), value(20)),
    )
}

// Interpolate the orbital pole and eccentricity in the co-rotating orbital
// plane. A straight interpolation of XYZ would cut through the planet.
// The equation of centre is inverted to second order in small eccentricity.
fn interpolate(block: &[u8], i: usize, step: usize, f: f64, period: f64) -> Vector3 {
    let (r0, v0) = sample(block, i);
    let (r1, v1) = sample(block, i + step);
    let n0 = r0.cross(&v0).normalize();
    let n1 = r1.cross(&v1).normalize();
    let n = n0.lerp(&n1, f).normalize();
    let x = (r0 - n * r0.dot(&n)).normalize();
    let y = n.cross(&x);
    let phase = r1.dot(&y).atan2(r1.dot(&x));
    let arc = phase + TAU * ((32. * step as f64 / period) - phase / TAU).round();
    let omega = TAU / (period * DAY);
    let terms = |r: Vector3, v: Vector3| {
        // Resolve radial and transverse velocities. For an ellipse with
        // true anomaly nu, vr/vt = e sin(nu)/(1+e cos(nu)) and
        // angular speed/n = (1+e cos(nu))²/(1-e²)^(3/2).
        let momentum = r.cross(&v).norm();
        let slope = r.dot(&v) / momentum;
        let rate = momentum / (omega * r.norm_squared());
        let mut ec = rate.sqrt() - 1.;
        for _ in 0..4 {
            let es = slope * (1. + ec);
            ec = rate.sqrt() * (1. - ec * ec - es * es).powf(0.75) - 1.;
        }
        let es = slope * (1. + ec);
        (ec, es, 2. * es - 1.5 * ec * es, r.norm() * (1. + ec))
    };
    let (c0, s0, d0, p0) = terms(r0, v0);
    let (c1, s1, d1, p1) = terms(r1, v1);
    let mean = (arc - d1) * f - d0 * (1. - f);
    let mut theta = mean;
    let mut radius = 0.;
    for _ in 0..6 {
        let (a, b) = theta.sin_cos();
        let (c, d) = (theta - arc).sin_cos();
        let ec = (c0 * b - s0 * a) * (1. - f) + (c1 * d - s1 * c) * f;
        let es = (s0 * b + c0 * a) * (1. - f) + (s1 * d + c1 * c) * f;
        radius = (p0 * (1. - f) + p1 * f) / (1. + ec);
        theta = mean + 2. * es - 1.5 * ec * es;
    }
    (x * theta.cos() + y * theta.sin()) * radius
}

impl Engine {
    pub(super) fn solar_system(&self, time: Epoch) -> Result<Vec<SolarBody>, String> {
        let mut bodies = Vec::with_capacity(30);
        for id in 1..=9 {
            let frame = match id {
                1 | 2 => Frame::new(id * 100 + 99, 1),
                3 => EARTH_J2000,
                _ => Frame::new(id, 1),
            };
            bodies.push(SolarBody {
                id,
                parent: 10,
                state: self.body(frame, SUN_J2000, time)?,
            });
        }
        bodies.push(SolarBody {
            id: 301,
            parent: 3,
            state: self.body(MOON_J2000, EARTH_J2000, time)?,
        });
        let index =
            ((time.to_et_seconds() - self.start) / (32. * DAY)).clamp(0., (COUNT - 1) as f64);
        let i = (index as usize).min(COUNT - 2);
        let f = index - i as f64;
        for (block, (period, gm)) in DATA.chunks_exact(BLOCK).zip(MOONS) {
            let id = i32::from_le_bytes(block[..4].try_into().unwrap());
            let parent = id / 100;
            let offset = |delta: f64| interpolate(block, i, 1, f + delta / (32. * DAY), period);
            let r = offset(0.);
            let v = (offset(1.) - offset(-1.)) * 0.5;
            // Convert the DE440s system barycentre to an estimated primary
            // centre, particularly important for the Pluto–Charon pair.
            let primary = &mut bodies[parent as usize - 1].state;
            let fraction = gm / SYSTEM_GM[parent as usize];
            for k in 0..3 {
                primary.position[k] -= r[k] * fraction;
                primary.velocity[k] -= v[k] * fraction;
            }
            bodies.push(SolarBody {
                id,
                parent,
                state: Body {
                    position: r.into(),
                    velocity: v.into(),
                },
            });
        }
        Ok(bodies)
    }

    pub fn solar_paths(&self, time: Epoch) -> Result<Vec<SolarPath>, String> {
        self.check(time)?;
        let mut paths = Vec::new();
        for (index, days) in YEARS.into_iter().enumerate() {
            let id = index as i32 + 1;
            let frame = if id == 3 {
                EARTH_J2000
            } else {
                Frame::new(id, 1)
            };
            let span = days * DAY;
            let start =
                (time.to_et_seconds() - span / 2.).clamp(self.start + 1., self.end - span - 1.);
            let mut points = Vec::with_capacity(193);
            for k in 0..=192 {
                let epoch = Epoch::from_et_seconds(start + span * k as f64 / 192.);
                points.push(self.body(frame, SUN_J2000, epoch)?.position);
            }
            paths.push(SolarPath { id, points });
        }
        let mut sample = |id: i32, period: f64, block: Option<&[u8]>| -> Result<(), String> {
            let span = period * DAY;
            let start =
                (time.to_et_seconds() - span / 2.).clamp(self.start + 1., self.end - span - 1.);
            let mut points = Vec::with_capacity(97);
            for k in 0..=96 {
                let et = start + span * k as f64 / 96.;
                points.push(if let Some(bytes) = block {
                    let index = (et - self.start) / (32. * DAY);
                    interpolate(bytes, index as usize, 1, index.fract(), period).into()
                } else {
                    self.body(MOON_J2000, EARTH_J2000, Epoch::from_et_seconds(et))?
                        .position
                });
            }
            paths.push(SolarPath { id, points });
            Ok(())
        };
        sample(301, 27.32166, None)?;
        for (block, (period, _)) in DATA.chunks_exact(BLOCK).zip(MOONS) {
            sample(
                i32::from_le_bytes(block[..4].try_into().unwrap()),
                period,
                Some(block),
            )?;
        }
        Ok(paths)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn satellite_interpolation() {
        for (block, (period, _)) in DATA.chunks_exact(BLOCK).zip(MOONS) {
            let mut worst: f64 = 0.;
            let id = i32::from_le_bytes(block[..4].try_into().unwrap());
            for i in (0..COUNT - 2).step_by(7) {
                let predicted = interpolate(block, i, 2, 0.5, period);
                let actual = sample(block, i + 1).0;
                worst = worst.max((actual - predicted).norm() / actual.norm());
                assert!((sample(block, i).0 - interpolate(block, i, 1, 0., period)).norm() < 1.);
            }
            println!("satellite {id} max relative error on withheld samples {worst:.6}");
            assert!(worst < 0.01);
        }
    }
}
