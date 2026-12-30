//! Direct lunar illuminance in vacuum. All distances are in km.
//! Krisciunas & Schaefer (1991), PASP 103, 1033, equations 8–9.
//! https://articles.adsabs.harvard.edu/pdf/1991PASP..103.1033K
use anise::math::Vector3;
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

const SUN: f64 = 695_700.;
pub(super) const EARTH: f64 = 6371.;
const MOON: f64 = 1737.4;
pub(super) const AU: f64 = 149_597_870.7;
const MEAN_RANGE: f64 = 384_400.;

#[derive(Clone, Copy, Deserialize)]
pub struct Site {
    pub latitude: f64,
    pub longitude: f64,
}

#[derive(Serialize)]
pub struct Sight {
    pub azimuth: f64,
    pub altitude: f64,
    pub angular_radius: f64,
    pub direction: [f64; 3],
}

#[derive(Serialize)]
pub struct Horizon {
    pub up: [f64; 3],
    pub east: [f64; 3],
    pub sun: Sight,
    pub moon: Sight,
}

pub(super) fn sight(ray: Vector3, radius: f64, normal: Vector3, east: Vector3) -> Sight {
    let direction = ray.normalize();
    Sight {
        azimuth: ray
            .dot(&east)
            .atan2(ray.dot(&normal.cross(&east)))
            .to_degrees()
            .rem_euclid(360.),
        altitude: direction.dot(&normal).clamp(-1., 1.).asin().to_degrees(),
        angular_radius: (radius / ray.norm()).asin().to_degrees(),
        direction: direction.into(),
    }
}

#[derive(Serialize)]
pub struct Lighting {
    pub horizon: Horizon,
    pub phase_deg: f64,
    pub altitude_deg: f64,
    pub horizontal_lux: f64,
    pub zenith_lux: f64,
    pub sublunar_lat: f64,
    pub sublunar_lon: f64,
    pub solar_lux: f64,
    pub shadow: Shadow,
    // Topocentric phase changes across the globe. Supply the shader a small
    // local curve in lux, sampled every 1/8 degree around the centre.
    pub phase_lux: [f64; 17],
}

#[derive(Serialize)]
pub struct Shadow {
    pub kind: &'static str,
    pub transmission: f64,
    // Projected offset in the plane normal to the Sun-Earth axis, in km.
    pub offset: [f64; 3],
    pub umbra: f64,
    pub penumbra: f64,
    pub profile: Vec<f64>,
}

fn standard_lux(angle: f64) -> f64 {
    let a = angle.clamp(0., 180.);
    let magnitude = -12.73 + 0.026 * a + 4e-9 * a.powi(4);
    let footcandles = 10f64.powf(-0.4 * (magnitude + 16.57));
    // The paper gives endpoints, not a unique opposition-surge profile.
    let surge = 1. + 0.35 * (1. - a / 7.).max(0.);
    // The magnitude polynomial has a nonzero intercept at new Moon.
    // Taper only very thin crescents by their remaining geometric area.
    let crescent = if a > 150. {
        ((1. + a.to_radians().cos()) / (1. + 150f64.to_radians().cos())).max(0.)
    } else {
        1.
    };
    footcandles / 0.3048_f64.powi(2) * surge * crescent
}

// Intersection of two disks, including concentric and grazing cases.
fn overlap(r: f64, s: f64, d: f64) -> f64 {
    if d >= r + s {
        return 0.;
    }
    if d <= (r - s).abs() {
        return PI * r.min(s).powi(2);
    }
    let segment = |a: f64, b: f64| {
        let theta = ((d * d + a * a - b * b) / (2. * d * a))
            .clamp(-1., 1.)
            .acos();
        a * a * (theta - theta.sin() * theta.cos())
    };
    segment(r, s) + segment(s, r)
}

impl Shadow {
    fn compute(sun: Vector3, moon: Vector3) -> Self {
        let axis = -sun.normalize();
        let z = moon.dot(&axis);
        let offset = moon - axis * z;
        let d = offset.norm();
        let ratio = z.max(0.) / sun.norm();
        let earth_disk = EARTH * (1. + ratio);
        let sun_disk = SUN * ratio;
        let umbra = earth_disk - sun_disk;
        let penumbra = earth_disk + sun_disk;
        let kind = if z <= 0. || d >= penumbra + MOON {
            "none"
        } else if d + MOON <= umbra {
            "total"
        } else if d < umbra + MOON {
            "partial"
        } else {
            "penumbral"
        };
        let mut shadow = Self {
            kind,
            offset: offset.into(),
            umbra,
            penumbra,
            transmission: if kind == "total" { 0. } else { 1. },
            profile: Vec::new(),
        };
        if kind == "none" || kind == "total" {
            return shadow;
        }
        // Solar disc fraction visible at each radius in the penumbra.
        // Integrate over the lunar disc using the area of each annular strip.
        let mut lit_area = PI * MOON * MOON - overlap(MOON, penumbra, d);
        let mut previous_area = overlap(MOON, umbra, d);
        const STEPS: usize = 128;
        for i in 0..=STEPS {
            let radius = umbra + (penumbra - umbra) * i as f64 / STEPS as f64;
            let visible = (1. - overlap(earth_disk, sun_disk, radius) / (PI * sun_disk * sun_disk))
                .clamp(0., 1.);
            let area = overlap(MOON, radius, d);
            if let Some(prev) = shadow.profile.last() {
                lit_area += (area - previous_area) * (prev + visible) * 0.5;
            }
            previous_area = area;
            shadow.profile.push(visible);
        }
        shadow.transmission = (lit_area / (PI * MOON * MOON)).clamp(0., 1.);
        shadow
    }
}

fn horizontal(lux: f64, sine_altitude: f64) -> f64 {
    lux * sine_altitude.clamp(0., 1.)
}

pub fn calculate(
    sun: Vector3,
    moon: Vector3,
    axes: [[f64; 3]; 3],
    site: Site,
) -> Result<Lighting, String> {
    if !(-90. ..=90.).contains(&site.latitude) || !(-180. ..=180.).contains(&site.longitude) {
        return Err("Tọa độ quan sát không hợp lệ.".into());
    }
    let [x, y, north] = axes.map(Vector3::from);
    let (sin_lat, cos_lat) = site.latitude.to_radians().sin_cos();
    let (sin_lon, cos_lon) = site.longitude.to_radians().sin_cos();
    let normal = (x * cos_lon + y * sin_lon) * cos_lat + north * sin_lat;
    let to_sun = sun - moon;
    let dx = moon - normal * EARTH;
    // Local tangent frame in ICRF. Use the same observer and parallax for
    // angular sizes, horizon clipping and the horizontal illuminance.
    let east = y * cos_lon - x * sin_lon;
    let horizon = Horizon {
        up: normal.into(),
        east: east.into(),
        sun: sight(sun - normal * EARTH, SUN, normal, east),
        moon: sight(dx, MOON, normal, east),
    };
    let shadow = Shadow::compute(sun, moon);
    let phase_deg = to_sun.angle(&-moon).to_degrees();
    let reference = |angle| {
        standard_lux(angle)
            * (AU / to_sun.norm()).powi(2)
            * (MEAN_RANGE / moon.norm()).powi(2)
            * shadow.transmission
    };
    let site_lux = reference(to_sun.angle(&-dx).to_degrees()) * (moon.norm() / dx.norm()).powi(2);
    Ok(Lighting {
        phase_deg,
        altitude_deg: horizon.moon.altitude,
        horizontal_lux: horizontal(site_lux, horizon.moon.altitude.to_radians().sin()),
        horizon,
        zenith_lux: reference(phase_deg) * (moon.norm() / (moon.norm() - EARTH)).powi(2),
        sublunar_lat: moon
            .normalize()
            .dot(&north)
            .clamp(-1., 1.)
            .asin()
            .to_degrees(),
        sublunar_lon: moon.dot(&y).atan2(moon.dot(&x)).to_degrees(),
        solar_lux: 127_500. * (AU / sun.norm()).powi(2),
        phase_lux: std::array::from_fn(|i| reference(phase_deg + (i as f64 - 8.) / 8.)),
        shadow,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn phase_and_incidence() {
        assert!((standard_lux(90.) - 0.02851).abs() < 0.0001);
        assert!((standard_lux(0.) - 0.423).abs() < 0.001);
        assert_eq!(standard_lux(180.), 0.);
        for i in 1..=1800 {
            let a = i as f64 / 10.;
            assert!(standard_lux(a) < standard_lux(a - 0.1));
        }
        assert_eq!(horizontal(1., 0.5), 0.5);
        assert_eq!(horizontal(1., -0.1), 0.);
    }
    #[test]
    fn distance_parallax_and_horizon() {
        let axes = [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]];
        let site = Site {
            latitude: 0.,
            longitude: 0.,
        };
        let moon = Vector3::x() * MEAN_RANGE;
        let sun = moon + Vector3::y() * AU;
        let zenith = calculate(sun, moon, axes, site).unwrap();
        assert!((zenith.horizontal_lux - zenith.zenith_lux).abs() < 1e-12);
        let far = calculate(sun + moon, moon * 2., axes, site).unwrap();
        assert!((far.phase_lux[8] * 4. - zenith.phase_lux[8]).abs() < 1e-12);
        let horizon = calculate(
            sun,
            moon,
            axes,
            Site {
                latitude: 0.,
                longitude: 90.,
            },
        )
        .unwrap();
        assert!(horizon.altitude_deg < -0.9 && horizon.horizontal_lux == 0.);
        assert!(calculate(
            sun,
            moon,
            axes,
            Site {
                latitude: f64::NAN,
                longitude: 0.
            }
        )
        .is_err());
    }
    #[test]
    fn eclipse_contacts() {
        let sun = Vector3::x() * AU;
        let moon = -Vector3::x() * MEAN_RANGE;
        let cone = Shadow::compute(sun, moon);
        assert_eq!(cone.transmission, 0.);
        assert_eq!(Shadow::compute(sun, -moon).kind, "none");
        let mut prev = 0.;
        for km in (0..11000).step_by(40) {
            let s = Shadow::compute(sun, moon + Vector3::y() * km as f64);
            assert!(s.transmission >= prev - 1e-9 && s.transmission <= 1.);
            prev = s.transmission;
        }
        assert_eq!(prev, 1.);
    }
}
