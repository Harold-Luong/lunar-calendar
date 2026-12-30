#![cfg(windows)]

use chrono::DateTime;
use lunar_calendar_lib::astronomy::{Kernel, Request, Site};
use std::path::Path;

fn request(seconds: i64) -> Request {
    Request {
        site: None,
        local: DateTime::from_timestamp(seconds, 0)
            .unwrap()
            .format("%Y-%m-%dT%H:%M:%S")
            .to_string(),
    }
}

#[test]
fn moonlight_with_real_ephemeris() {
    let kernel = Kernel::default();
    let engine = kernel
        .load(&Path::new(env!("CARGO_MANIFEST_DIR")).join("astronomy/de440s.bsp"))
        .unwrap();
    // NASA 2026 lunar eclipse times in UT, converted to UTC+7.
    for (local, kind) in [
        ("2026-03-03T16:15:00", "penumbral"),
        ("2026-03-03T18:34:00", "total"),
        ("2026-08-28T11:13:00", "partial"),
        ("2026-10-26T11:12:00", "none"),
        ("2026-10-26T23:12:00", "none"),
        ("2026-10-10T22:50:00", "none"),
    ] {
        let s = engine
            .snapshot(Request {
                local: local.into(),
                site: None,
            })
            .unwrap();
        let l = s.lighting;
        println!(
            "{local} {kind} phase {:.4} T {:.5} zenith {:.6}, Hanoi {:.6}, alt {:.2}",
            l.phase_deg, l.shadow.transmission, l.zenith_lux, l.horizontal_lux, l.altitude_deg
        );
        assert_eq!(l.shadow.kind, kind);
        match kind {
            "total" => {
                assert!(s.illuminated > 0.999);
                assert_eq!(l.zenith_lux, 0.)
            }
            "partial" | "penumbral" => {
                assert!(l.shadow.transmission > 0. && l.shadow.transmission < 1.)
            }
            _ => assert_eq!(l.shadow.transmission, 1.),
        }
        // Horizons OBSERVER, Moon 301, DE441, coord@399, AIRLESS, 105.8542 E,
        // 21.0285 N, 0 km, quantities 4,9 at 04:12 and 16:12 UT. Compare
        // elevation to 0.02 deg and projected illuminance to 5% for this sample.
        if local == "2026-10-26T11:12:00" {
            assert!((l.altitude_deg + 52.462035).abs() < 0.02);
            assert_eq!(l.horizontal_lux, 0.);
            assert!((0.30..0.42).contains(&l.zenith_lux));
        }
        if local == "2026-10-26T23:12:00" {
            assert!((l.altitude_deg - 78.353278).abs() < 0.02);
            let reference = 10f64.powf(-0.4 * (16.57 - 12.648)) * 78.353278_f64.to_radians().sin()
                / 0.3048_f64.powi(2);
            assert!((l.horizontal_lux / reference - 1.).abs() < 0.05);
        }
        if local == "2026-10-10T22:50:00" {
            assert!(l.zenith_lux < 0.0001)
        }
    }
}

#[test]
fn ho_chi_minh_city_horizon() {
    let kernel = Kernel::default();
    let engine = kernel
        .load(&Path::new(env!("CARGO_MANIFEST_DIR")).join("astronomy/de440s.bsp"))
        .unwrap();
    let site = Some(Site {
        latitude: 10.7769,
        longitude: 106.7009,
    });
    // Horizons DE441, coord@399 GEODETIC, 0 km, AIRLESS, quantity 4,
    // 2026-10-26 04:12 and 16:12 UT. Geometric vs apparent positions.
    for (local, sun, moon) in [
        (
            "2026-10-26T11:12:00",
            [164.746036, 65.963908],
            [350.413321, -62.568149],
        ),
        (
            "2026-10-26T23:12:00",
            [252.882202, -83.580186],
            [50.247767, 75.940582],
        ),
    ] {
        let h = engine
            .snapshot(Request {
                local: local.into(),
                site,
            })
            .unwrap()
            .lighting
            .horizon;
        for (body, [az, alt]) in [(h.sun, sun), (h.moon, moon)] {
            println!("{local} az {:.5} alt {:.5}", body.azimuth, body.altitude);
            assert!((body.azimuth - az).abs() < 0.1);
            assert!((body.altitude - alt).abs() < 0.02);
            assert!((0.24..0.29).contains(&body.angular_radius));
        }
    }
}

#[test]
fn planets_from_ho_chi_minh_city() {
    let kernel = Kernel::default();
    let engine = kernel
        .load(&Path::new(env!("CARGO_MANIFEST_DIR")).join("astronomy/de440s.bsp"))
        .unwrap();
    // Horizons observer, coord@399, 106.7009 E, 10.7769 N, 0 km, AIRLESS,
    // 16:12 UT, targets 199,299,499,599,699,799,899. Az, alt, APmag, Illu%.
    for (local, reference) in [
        (
            "2026-10-26T23:12:00",
            [
                [243.092194, -66.172641, 0.905, 22.00283],
                [181.604498, -83.932946, -4.234, 0.76063],
                [67.089802, -19.020755, 0.913, 89.59137],
                [67.841180, -26.778950, -1.975, 99.22515],
                [238.358312, 72.499041, 0.437, 99.95485],
                [69.654545, 51.988885, 5.616, 99.98202],
                [244.443685, 65.275003, 7.690, 99.99263],
            ],
        ),
        (
            "2026-12-30T23:12:00",
            [
                [212.082282, -73.167444, -1.253, 99.85886],
                [100.731364, -52.605284, -4.579, 47.99513],
                [81.880512, 17.842673, -0.167, 92.66088],
                [80.591026, 31.173478, -2.400, 99.53517],
                [269.176558, 9.778051, 0.728, 99.72626],
                [293.011547, 60.923300, 5.620, 99.97721],
                [268.806139, 3.124105, 7.761, 99.97337],
            ],
        ),
    ] {
        let s = engine
            .snapshot(Request {
                local: local.into(),
                site: Some(Site {
                    latitude: 10.7769,
                    longitude: 106.7009,
                }),
            })
            .unwrap();
        assert_eq!(s.planets.len(), 7);
        for (p, [az, alt, mag, percent]) in s.planets.iter().zip(reference) {
            println!(
                "{local} {} az {:.5} alt {:.5} V {:.4} delta {:.4} lit {:.5}",
                serde_json::to_string(&p.name).unwrap(),
                p.sight.azimuth,
                p.sight.altitude,
                p.magnitude,
                p.magnitude - mag,
                p.illuminated * 100.
            );
            assert!((p.sight.azimuth - az).abs() < 0.025);
            assert!((p.sight.altitude - alt).abs() < 0.01);
            assert!((p.illuminated * 100. - percent).abs() < 0.025);
            let tolerance = if matches!(p.name, lunar_calendar_lib::astronomy::PlanetName::Mars) {
                0.08
            } else {
                0.005
            };
            assert!((p.magnitude - mag).abs() < tolerance);
        }
    }
}

#[test]
fn independent_satellite_states() {
    // Horizons GEOMETRIC, JDTDB 2461405.0 (between stored samples), ICRF,
    // KM-S, centred on each planet. Propagate reference by < 1 s to the
    // nearest whole second accepted by the calendar.
    let kernel = Kernel::default();
    let engine = kernel
        .load(&Path::new(env!("CARGO_MANIFEST_DIR")).join("astronomy/de440s.bsp"))
        .unwrap();
    let snapshot = engine
        .snapshot(Request {
            local: "2026-12-30T18:58:51".into(),
            site: None,
        })
        .unwrap();
    let dt = (snapshot.jd_tdb - 2461405.) * 86400.;
    assert!(dt.abs() < 1.);
    for (id, xyz, velocity) in [
        (
            401,
            [-8483.740887, -2956.302694, 3075.549844],
            [0.243255, -1.824444, -1.032374],
        ),
        (
            501,
            [-321022.648673, 251264.507737, 114808.464453],
            [-11.255486, -11.744127, -5.785008],
        ),
        (
            601,
            [151593.106150, 98700.419395, -23844.887256],
            [-8.113878, 12.075898, -0.477366],
        ),
        (
            606,
            [-126511.924441, -1207597.981676, 92189.670031],
            [5.553731, -0.456227, -0.461485],
        ),
        (
            901,
            [14038.053080, 12161.209582, -6240.357555],
            [-0.036579, -0.065559, -0.210126],
        ),
    ] {
        let state = &snapshot.system.iter().find(|b| b.id == id).unwrap().state;
        let reference = anise::math::Vector3::from(xyz) + anise::math::Vector3::from(velocity) * dt;
        let offset = (anise::math::Vector3::from(state.position) - reference).norm();
        let relative = offset / reference.norm();
        println!(
            "Independent satellite {id} error {offset:.3} km ({:.6}%)",
            100. * relative
        );
        assert!(relative < 0.01);
    }
}

#[test]
fn offline_commands_at_both_limits() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let kernel = Kernel::default();
    assert!(kernel.load(&root.join("astronomy/missing.bsp")).is_err());
    assert!(kernel.load(&root.join("Cargo.toml")).is_err());
    let engine = kernel.load(&root.join("astronomy/de440s.bsp")).unwrap();
    let bounds = engine.coverage;
    assert_eq!(request(bounds.first).local, "1849-12-26T06:59:28");
    assert_eq!(request(bounds.last).local, "2150-01-22T06:58:50");
    println!(
        "Vietnam limits {} to {}",
        request(bounds.first).local,
        request(bounds.last).local
    );
    assert!(engine.snapshot(request(bounds.first - 1)).is_err());
    assert!(engine.snapshot(request(bounds.last + 1)).is_err());
    for t in [bounds.first, bounds.last, 946753200] {
        let s = engine.snapshot(request(t)).unwrap();
        assert_eq!(s.system.len(), 30);
        for b in &s.system {
            assert!(b.state.velocity.iter().all(|n| n.is_finite()));
            let r = b.state.position.iter().map(|x| x * x).sum::<f64>().sqrt();
            if b.id == 9 {
                assert!((4e9..8e9).contains(&r));
            }
            if b.id == 901 {
                assert!((19000.0..20000.0).contains(&r));
            }
        }
        let paths = engine
            .solar_paths(anise::prelude::Epoch::from_et_seconds(
                (s.jd_tdb - 2451545.) * 86400.,
            ))
            .unwrap();
        assert_eq!(paths.len(), 30);
        assert!(paths
            .iter()
            .all(|p| p.points.iter().flatten().all(|v| v.is_finite())));
        assert!((350000.0..410000.0).contains(&s.earth_moon));
        assert!((146000000.0..153000000.0).contains(&s.sun_earth));
        assert!((s.sun_earth - s.sun_moon).abs() <= s.earth_moon);
        let trajectories = engine.paths(request(t)).unwrap();
        assert_eq!(trajectories.earth.len(), 129);
        assert_eq!(trajectories.moon.len(), 97);
        if t == 946753200 {
            assert!((s.jd_tdb - 2451545.00074287).abs() < 1e-7);
            // Midpoints are sampled at the same instant as the snapshot.
            for i in 0..3 {
                assert!(
                    (trajectories.earth[64][i] - (s.earth.position[i] - s.sun.position[i])).abs()
                        < 1e-5
                );
                assert!(
                    (trajectories.moon[48][i] - (s.moon.position[i] - s.earth.position[i])).abs()
                        < 1e-5
                );
            }
        }
    }
}
