//! Airless topocentric positions and integrated V magnitudes from Earth.
use super::{
    photometry::{sight, Horizon, Sight, AU, EARTH},
    Body, Engine, Epoch, Frame, Vector3, DAY, SSB_J2000, SUN_J2000,
};
use serde::Serialize;

const C: f64 = 299792.458; // km/s

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Name {
    Mercury,
    Venus,
    Mars,
    Jupiter,
    Saturn,
    Uranus,
    Neptune,
}
use Name::*;

// DE440s system barycentres in J2000, equatorial radii in km.
const TARGETS: [(Name, i32, f64); 7] = [
    (Mercury, 1, 2439.7),
    (Venus, 2, 6051.8),
    (Mars, 4, 3396.2),
    (Jupiter, 5, 71492.),
    (Saturn, 6, 60268.),
    (Uranus, 7, 25559.),
    (Neptune, 8, 24764.),
];

#[derive(Serialize)]
pub struct Planet {
    pub name: Name,
    #[serde(flatten)]
    pub sight: Sight,
    pub magnitude: f64,
    pub illuminated: f64,
    pub distance_au: f64,
    pub occulted: bool,
}

fn pole(ra: f64, dec: f64) -> Vector3 {
    let (sa, ca) = ra.to_radians().sin_cos();
    let (sd, cd) = dec.to_radians().sin_cos();
    Vector3::new(cd * ca, cd * sa, sd)
}

// Mallama & Hilton (2018), https://arxiv.org/abs/1808.01973
// Earth-observable branches only. Phase angle a in degrees. Spin poles
// from NAIF pck00011.tpc, T in Julian centuries from J2000.
fn magnitude(name: Name, sun: Vector3, observer: Vector3, a: f64, t: f64) -> f64 {
    let distance = 5. * (sun.norm() * observer.norm() / AU.powi(2)).log10();
    let at_unit_distance = match name {
        Mercury => {
            -0.613
                + a * (0.06328
                    + a * (-1.6336e-3
                        + a * (3.3644e-5 + a * (-3.4265e-7 + a * (1.6893e-9 - a * 3.0334e-12)))))
        }
        Venus if a <= 163.7 => {
            -4.384 + a * (-1.044e-3 + a * (3.687e-4 + a * (-2.814e-6 + a * 8.938e-9)))
        }
        Venus => 236.05828 + a * (-2.81914 + a * 8.39034e-3),
        // Mean albedo, without transient dust storms or longitude corrections.
        Mars => -1.601 + a * (0.02267 - a * 0.0001302),
        Jupiter => -9.395 + a * (-0.00037 + a * 0.000616),
        Saturn => {
            let axis = pole(40.589 - 0.036 * t, 83.537 - 0.004 * t);
            let latitude = |ray: Vector3| axis.dot(&ray.normalize()).clamp(-1., 1.).asin();
            // Backlit rings contribute very little when the latitudes differ in sign.
            let rings = (latitude(sun) * latitude(observer)).max(0.).sqrt().sin();
            -8.914 + 0.026 * a - rings * (1.825 + 0.378 * (-2.25 * a).exp())
        }
        Uranus => {
            let axis = pole(257.311, -15.175);
            let latitude = |ray: Vector3| {
                let z = axis.dot(&ray.normalize()).abs().min(1.);
                z.atan2((1. - z * z).sqrt() * (24973. / 25559_f64).powi(2))
                    .to_degrees()
            };
            -7.110 - 0.00042 * (latitude(sun) + latitude(observer))
        }
        Neptune => (-6.89 - 0.0054 * (20. + 100. * t)).clamp(-7., -6.89),
    };
    distance + at_unit_distance
}

impl Engine {
    pub(super) fn planets(
        &self,
        time: Epoch,
        earth: &Body,
        pole_axis: [f64; 3],
        h: &Horizon,
    ) -> Result<Vec<Planet>, String> {
        let up = Vector3::from(h.up);
        let site = up * EARTH;
        let observer = Vector3::from(earth.position) + site;
        let velocity =
            Vector3::from(earth.velocity) + Vector3::from(pole_axis).cross(&site) * 7.292115e-5;
        let et = time.to_et_seconds();
        let mut result = Vec::with_capacity(TARGETS.len());
        for (name, id, radius) in TARGETS {
            let frame = Frame::new(id, 1);
            let mut delay = 0.;
            let mut ray = Vector3::zeros();
            let mut emission = time;
            for _ in 0..3 {
                // The first few hours of the kernel may lack the emission epoch.
                // Extrapolate from the nearest available state only at that edge.
                let lag = (self.start + 0.001 - (et - delay)).max(0.);
                emission = Epoch::from_et_seconds((et - delay + lag).min(self.end - 0.001));
                let state = self.body(frame, SSB_J2000, emission)?;
                ray =
                    Vector3::from(state.position) - Vector3::from(state.velocity) * lag - observer;
                delay = ray.norm() / C;
            }
            let sun =
                Vector3::from(self.body(SUN_J2000, SSB_J2000, emission)?.position) - observer - ray;
            let phase = sun.angle(&-ray);
            // First-order annual and diurnal aberration, preserving distance.
            let apparent = (ray.normalize() + velocity / C).normalize() * ray.norm();
            let hidden = |body: &Sight| {
                apparent.angle(&Vector3::from(body.direction)).to_degrees() < body.angular_radius
            };
            result.push(Planet {
                name,
                sight: sight(apparent, radius, up, h.east.into()),
                magnitude: magnitude(name, sun, -ray, phase.to_degrees(), et / (36525. * DAY)),
                distance_au: ray.norm() / AU,
                illuminated: (1. + phase.cos()) / 2.,
                occulted: hidden(&h.moon) || hidden(&h.sun),
            });
        }
        Ok(result)
    }
}
