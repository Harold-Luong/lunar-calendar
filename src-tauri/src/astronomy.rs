//! Windows-only offline geometric states. All public vectors are in ICRF/J2000.
mod photometry;
mod planets;
mod system;
use anise::{
    constants::frames::{EARTH_J2000, MOON_J2000, SSB_J2000, SUN_J2000},
    math::Vector3,
    prelude::{Almanac, Epoch, Frame},
};
use chrono::{Datelike, NaiveDateTime, TimeDelta};
pub use photometry::{Lighting, Site};
pub use planets::Name as PlanetName;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    sync::{Mutex, OnceLock},
};
pub use system::{SolarBody, SolarPath};
use tauri::{Manager, State};

const SHA: &str = "c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2";
const DAY: f64 = 86400.;
const FORMAT: &str = "%Y-%m-%dT%H:%M:%S";
const CORRUPT: &str =
    "Dữ liệu DE440s bị hỏng hoặc sai phiên bản. Hãy khôi phục astronomy/de440s.bsp.";
const INVALID: &str = "Ngày hoặc giờ không hợp lệ.";
const RANGE: &str = "Thời điểm nằm ngoài phạm vi DE440s.";

#[derive(Default)]
pub struct Kernel {
    engine: OnceLock<Engine>,
    loading: Mutex<()>,
}

impl Kernel {
    pub fn load(&self, path: &Path) -> Result<&Engine, String> {
        let _guard = self.loading.lock().map_err(|_| CORRUPT)?;
        if self.engine.get().is_none() {
            let bytes = std::fs::read(path).map_err(|_| {
                "Không đọc được astronomy/de440s.bsp. Hãy kiểm tra thư mục ứng dụng."
            })?;
            let engine = Engine::parse(&bytes)?;
            self.engine.set(engine).map_err(|_| CORRUPT)?;
        }
        self.ready()
    }
    fn ready(&self) -> Result<&Engine, String> {
        self.engine.get().ok_or_else(|| "Chưa tải DE440s.".into())
    }
}

#[derive(Serialize, Clone, Copy)]
pub struct Coverage {
    // Inclusive UTC+7 wall-clock seconds since 1970-01-01 00:00 local.
    pub first: i64,
    pub last: i64,
}
#[derive(Deserialize)]
pub struct Request {
    pub local: String,
    pub site: Option<Site>,
}
#[derive(Serialize)]
pub struct Body {
    pub position: [f64; 3],
    pub velocity: [f64; 3],
}
#[derive(Serialize)]
pub struct Snapshot {
    pub system: Vec<SolarBody>,
    pub planets: Vec<planets::Planet>,
    pub jd_tdb: f64,
    pub sun: Body,
    pub earth: Body,
    pub moon: Body,
    pub earth_moon: f64,
    pub sun_earth: f64,
    pub sun_moon: f64,
    pub illuminated: f64,
    pub elongation: f64,
    pub earth_axes: [[f64; 3]; 3],
    pub lighting: Lighting,
}
#[derive(Serialize)]
pub struct Paths {
    pub earth: Vec<[f64; 3]>,
    pub moon: Vec<[f64; 3]>,
}

pub struct Engine {
    almanac: Almanac,
    start: f64,
    end: f64,
    pub coverage: Coverage,
}

fn epoch(local: &str) -> Result<Epoch, String> {
    let date = NaiveDateTime::parse_from_str(local, FORMAT).map_err(|_| INVALID)?;
    if date.format(FORMAT).to_string() != local || local.ends_with(":60") {
        return Err(INVALID.into());
    }
    if !(1849..=2150).contains(&date.year()) {
        return Err(RANGE.into());
    }
    let utc = date - TimeDelta::hours(7);
    Ok(Epoch::from_unix_seconds(utc.and_utc().timestamp() as f64))
}

fn longitude(v: Vector3) -> f64 {
    let (s, c) = 23.439291111_f64.to_radians().sin_cos();
    (v.y * c + v.z * s).atan2(v.x)
}

fn phase(to_sun: Vector3, to_moon: Vector3) -> (f64, f64) {
    let cos_phase = (to_sun - to_moon).normalize().dot(&(-to_moon).normalize());
    let elongation = (longitude(to_moon) - longitude(to_sun))
        .to_degrees()
        .rem_euclid(360.);
    ((1. + cos_phase.clamp(-1., 1.)) / 2., elongation)
}

impl Engine {
    fn parse(bytes: &[u8]) -> Result<Self, String> {
        let hash: String = Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        if hash != SHA {
            return Err(CORRUPT.into());
        }
        let almanac = Almanac::default()
            .load_from_bytes(bytes.into())
            .map_err(|_| CORRUPT)?;
        let (mut start, mut end) = (f64::NEG_INFINITY, f64::INFINITY);
        // Earth and Moon segments both require the Earth-Moon barycentre (3).
        for id in [1, 2, 3, 4, 5, 6, 7, 8, 10, 399, 301] {
            let segment = almanac.spk_summary(id).map_err(|_| CORRUPT)?.0;
            start = start.max(segment.start_epoch_et_s);
            end = end.min(segment.end_epoch_et_s);
        }
        let local = |et| Epoch::from_et_seconds(et).to_unix_seconds() + 7. * 3600.;
        let coverage = Coverage {
            first: local(start).ceil() as i64,
            last: local(end).floor() as i64,
        };
        Ok(Self {
            almanac,
            start,
            end,
            coverage,
        })
    }
    fn check(&self, time: Epoch) -> Result<(), String> {
        if !(self.start..=self.end).contains(&time.to_et_seconds()) {
            return Err(RANGE.into());
        }
        Ok(())
    }
    fn body(&self, frame: Frame, origin: Frame, time: Epoch) -> Result<Body, String> {
        self.check(time)?;
        let state = self
            .almanac
            .translate_geometric(frame, origin, time)
            .map_err(|e| format!("Không đọc được vị trí DE440s. {e}"))?;
        Ok(Body {
            position: state.radius_km.into(),
            velocity: state.velocity_km_s.into(),
        })
    }
    pub fn snapshot(&self, request: Request) -> Result<Snapshot, String> {
        let time = epoch(&request.local)?;
        let utc_days = (time.to_unix_seconds() - 946728000.) / DAY;
        let sun = self.body(SUN_J2000, SSB_J2000, time)?;
        let earth = self.body(EARTH_J2000, SSB_J2000, time)?;
        let moon = self.body(MOON_J2000, SSB_J2000, time)?;
        let to_sun = Vector3::from(sun.position) - Vector3::from(earth.position);
        let to_moon = Vector3::from(moon.position) - Vector3::from(earth.position);
        let (illuminated, elongation) = phase(to_sun, to_moon);
        // IAU 2006/2000A, UTC approximates UT1. No observed polar motion.
        let earth_axes = sofars::pnp::c2t06a(
            2451545.,
            time.to_jde_tt_days() - 2451545.,
            2451545.,
            utc_days,
            0.,
            0.,
        );
        let lighting = photometry::calculate(
            to_sun,
            to_moon,
            earth_axes,
            request.site.unwrap_or(Site {
                latitude: 21.0285,
                longitude: 105.8542,
            }),
        )?;
        Ok(Snapshot {
            system: self.solar_system(time)?,
            planets: self.planets(time, &earth, earth_axes[2], &lighting.horizon)?,
            jd_tdb: 2451545. + time.to_et_seconds() / DAY,
            sun,
            earth,
            moon,
            earth_moon: to_moon.norm(),
            sun_earth: to_sun.norm(),
            sun_moon: (to_sun - to_moon).norm(),
            illuminated,
            elongation,
            earth_axes,
            lighting,
        })
    }
    pub fn paths(&self, request: Request) -> Result<Paths, String> {
        let time = epoch(&request.local)?;
        self.check(time)?;
        let sample = |target, origin, days: f64, n: usize| -> Result<Vec<_>, String> {
            let span = days * DAY;
            let first =
                (time.to_et_seconds() - span / 2.).clamp(self.start + 1., self.end - span - 1.);
            (0..=n)
                .map(|i| {
                    let at = Epoch::from_et_seconds(first + span * i as f64 / n as f64);
                    Ok(self.body(target, origin, at)?.position)
                })
                .collect()
        };
        Ok(Paths {
            earth: sample(EARTH_J2000, SUN_J2000, 365.256, 128)?,
            moon: sample(MOON_J2000, EARTH_J2000, 27.322, 96)?,
        })
    }
}

#[tauri::command]
pub async fn astronomy_coverage(
    app: tauri::AppHandle,
    kernel: State<'_, Kernel>,
) -> Result<Coverage, String> {
    let path = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("astronomy/de440s.bsp");
    Ok(kernel.load(&path)?.coverage)
}

#[tauri::command]
pub async fn get_astronomical_positions(
    kernel: State<'_, Kernel>,
    request: Request,
) -> Result<Snapshot, String> {
    kernel.ready()?.snapshot(request)
}

#[tauri::command]
pub async fn solar_paths(
    kernel: State<'_, Kernel>,
    request: Request,
) -> Result<Vec<SolarPath>, String> {
    kernel.ready()?.solar_paths(epoch(&request.local)?)
}

#[tauri::command]
pub async fn orbital_paths(kernel: State<'_, Kernel>, request: Request) -> Result<Paths, String> {
    kernel.ready()?.paths(request)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn time_and_phase() {
        let j2000 = epoch("2000-01-01T19:00:00").unwrap();
        assert!((j2000.to_et_seconds() - 64.184).abs() < 0.002);
        assert_eq!(j2000.to_unix_seconds(), 946728000.);
        for bad in [
            "2024-02-30T12:00:00",
            "2000-01-01T02:59:60",
            "",
            "2025-03-01",
        ] {
            assert!(epoch(bad).is_err())
        }
        let sun = Vector3::x() * 100.;
        assert_eq!(phase(sun, Vector3::x()), (0., 0.));
        assert_eq!(phase(sun, -Vector3::x()), (1., 180.));
        assert_eq!(phase(sun, Vector3::y()).1, 90.);
        assert_eq!(phase(sun, -Vector3::y()).1, 270.);
    }

    #[test]
    fn horizons() {
        let kernel = Kernel::default();
        let engine = kernel
            .load(
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("astronomy/de440s.bsp")
                    .as_path(),
            )
            .unwrap();
        assert_eq!((engine.start, engine.end), (-4734072000., 4735368000.));
        for et in [engine.start, engine.end] {
            engine.check(Epoch::from_et_seconds(et)).unwrap()
        }
        let data: serde_json::Value =
            serde_json::from_str(include_str!("../tests/horizons.json")).unwrap();
        let settings = &data["settings"];
        for (key, value) in [
            ("REF_SYSTEM", "ICRF"),
            ("CENTER", "500@0"),
            ("TIME_TYPE", "TDB"),
            ("REF_PLANE", "FRAME"),
            ("OUT_UNITS", "KM-S"),
            ("VEC_CORR", "NONE"),
        ] {
            assert_eq!(settings[key], value)
        }
        let mut peak = [0f64; 2];
        assert_eq!(data["dates"].as_array().unwrap().len(), 4);
        for (i, (id, frame)) in [(10, SUN_J2000), (399, EARTH_J2000), (301, MOON_J2000)]
            .into_iter()
            .enumerate()
        {
            let set = &data["samples"][i];
            assert_eq!(set["id"], id);
            assert_eq!(set["version"], "DE441");
            for (j, jd) in data["dates"].as_array().unwrap().iter().enumerate() {
                let body = engine
                    .body(
                        frame,
                        SSB_J2000,
                        Epoch::from_et_seconds((jd.as_f64().unwrap() - 2451545.) * DAY),
                    )
                    .unwrap();
                for (k, vec) in [body.position, body.velocity].into_iter().enumerate() {
                    let expected = Vector3::from_fn(|axis, _| {
                        set["vectors"][j][3 * k + axis].as_f64().unwrap()
                    });
                    peak[k] = peak[k].max((Vector3::from(vec) - expected).norm());
                }
            }
        }
        println!("peak km, km/s {peak:?}");
        assert!(peak[0] < 0.05 && peak[1] < 1e-7);
    }
}
