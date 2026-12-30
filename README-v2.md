# V2 — 3D Astronomical Calendar for Windows

See [the Windows implementation report](V2-Windows.md) for setup, resource paths, reference comparisons and verification results.

## Project Context

Extend the existing calendar application with a Windows-only **Thiên văn 3D** view.
The current application uses Rust, Tauri 2, Vue 3 and TypeScript.

| Area | V2 scope |
| --- | --- |
| Platform | Windows desktop only. Defer Android, iOS, macOS and Linux support for the 3D module. |
| Existing calendar | Keep Gregorian and Vietnamese lunar dates, holidays, notes and personal days off for 1900–2198. |
| 3D simulation | Use the available DE440s interval, from 26 December 1849 to 22 January 2150. The first and last years are partial. |
| Runtime | Bundle the ephemeris and visual assets for offline use from the first launch. |
| Verification | Use JPL Horizons to cross-check results during development. |

### Integration constraints

- Do not create a separate application.
- Do not replace the existing calendar implementation.
- Do not rewrite the existing architecture.
- Preserve all existing features.
- Keep the existing calendar available on all its supported platforms. Enable the 3D view, Rust commands, astronomy dependencies and bundled astronomy data only on Windows.
- First inspect the repository and understand its current structure, dependencies, coding conventions, and state management.

## 1. Main Objective

Render three bodies in the same scientific 3D scene.

- Sun
- Earth
- Moon

The application must display their actual astronomical positions based on NASA/JPL ephemeris data.

Users must be able to select any supported date and time and observe the corresponding astronomical configuration.

### Solar System view

The orbital view starts at Earth. Choose **Toàn hệ** to zoom out to the Solar System or select a body directly. A single timeline and renderer cover the Sun, all eight planets, Pluto, Earth's Moon and 20 additional satellites. Earth and its Moon retain dedicated illumination, eclipse shadows and lunar photometry. **Ba thiên thể** frames the Sun, Earth and Moon together. **Bề mặt** on Earth opens the observer's sky for the selected city or custom coordinates.

- The Rust snapshot includes simultaneous geometric positions in km and velocities in km/s relative to each body's parent. The airless apparent planet observations from Earth are separate.
- DE440s supplies primary positions and system barycentres. The code estimates primary centres using secondary masses and relative positions. Offline satellite data comes from JPL Horizons and is compiled into the Windows binary. See [the data notes](V2-Windows.md) for assumptions, interpolation and validation.
- Choose an overview, close-up, satellite group or surface viewpoint. Switch between physical and compressed scales, follow the time controls and inspect distances and speeds. Surface views use an ideal horizon, with a reference altitude for giant planets.
- Use the compass (**Nhìn quanh**) to look around from the camera position, select a planet or constellation with **Hướng nhìn**, then return to the orbit. Distant planets are rendered as depth-tested points with approximate phase and distance-dependent brightness. Use physical scale for geometric directions. The orbital view shares the HYG stars and bilingual labels with the Earth sky.
- To regenerate the satellite table on Windows, run `node scripts/satellite-data.mjs --fetch` after creating the Cargo target directory. Regular builds use the checked-in binary.

## 2. Technology Constraints

### Frontend

- Vue 3
- TypeScript
- Existing Vue components, CSS conventions and light/dark themes
- Three.js for 3D visualization

### Windows desktop

- Tauri 2
- Rust backend

### Astronomy calculations

- Rust-based calculation engine.
- Use the local JPL `de440s.bsp` file for positions and velocities. Full DE440 and DE441 are outside V2 scope.
- Evaluate [ANISE](https://docs.rs/anise/latest/anise/) for Rust SPK reading and time conversion before committing to the dependency.

Avoid introducing unnecessary dependencies.

Reuse existing libraries and project conventions whenever possible.

## 3. Rust Astronomy Engine

Create a dedicated astronomy module inside the existing Tauri backend.

### Responsibilities

- Julian Date conversion.
- UTC and astronomical time handling.
- Ephemeris data retrieval.
- Sun position calculation.
- Earth position calculation.
- Moon position calculation.
- Cartesian coordinate transformations.
- Earth-Moon distance.
- Sun-Earth distance.
- Sun-Moon distance.
- Lunar phase calculation.
- Celestial orientation.

All astronomical calculations must use consistent coordinate systems, reference frames, time scales, and units.

Convert the selected Vietnam time (UTC+7) to the ephemeris time scale (TDB) in Rust. Label the time scale of each Julian Date. Document assumptions for historical civil time and future leap seconds.

Use geometric position vectors at the same epoch, with a common origin and frame. Keep distances in kilometres and velocities in kilometres per second. Document the orientation model and its accuracy separately from the position data.

Do not mix heliocentric and geocentric coordinates without appropriate transformations.

Do not use arbitrary trigonometric animations as a substitute for astronomical calculations.

## 4. NASA/JPL Data Integration

### Local runtime provider

Load [NASA/JPL DE440s](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/) (approximately 31 MiB) from a packaged Windows resource when the user opens the 3D view. Include any required time and orientation data locally. Resolve resource paths in both development and packaged builds.

Read the exact common coverage of the Sun, Earth and Moon from the kernel. The [published date range](https://software.llnl.gov/SSAPy/modules/ssapy.ephemeris.html) gives calendar dates only. Check the exact timestamp after time conversion, including on the boundary dates. Never extrapolate beyond coverage.

### Reference data for verification

Use the [JPL Horizons API](https://ssd-api.jpl.nasa.gov/doc/horizons.html) to collect reference vectors for selected epochs. Match the origin, frame, time scale, units and correction settings. Record the returned ephemeris version and keep reference samples locally for repeatable offline tests. Follow [JPL API usage rules](https://ssd-api.jpl.nasa.gov/doc/index.php) and submit requests sequentially.

Playback, date selection and application startup must work without API calls. Network failures during reference data refresh must leave the last valid samples intact.

### Error handling

- Invalid timestamps.
- Missing, unreadable or corrupt local data.
- Unsupported ephemeris ranges.
- Stale reference samples after a change of data source, frame or time convention.

Never fabricate astronomical positions.

Clearly identify approximations and data precision limitations.

## 5. Vue 3 Astronomical Visualization

Create an Astronomical Calendar view.

### Three.js scene

- Realistic Sun.
- Realistic Earth.
- Realistic Moon.
- Orbital trajectory visualization.
- Coordinate axes.
- Distance measurement lines.

### Controls

- Interactive 3D camera.
- Zoom, pan, and rotate.
- Focus on each celestial body.
- Toggle orbital paths.
- Toggle coordinate axes.
- Toggle physical scale and compressed visualization scale.

Physical calculations must remain independent of visualization scaling.

## 6. Calendar Integration

The astronomical module must integrate with the existing calendar.

When the user opens the 3D view, start with the selected calendar date and show the time of day explicitly. While the view is active, respond to date changes as follows.

- Convert the selected date to the correct astronomical timestamp.
- Calculate the corresponding celestial positions.
- Update the 3D scene.
- Display the lunar phase.
- Display relevant astronomical information.

Keep the calendar's UTC+7 convention and its existing lunar conversion logic.

- Within the shared range, allow the user to open the selected calendar date in the simulation.
- Before 1900, allow date and time selection in the 3D view without calling the calendar's date conversion or note commands. Keep the last valid calendar selection.
- For a calendar date outside DE440s coverage, keep the calendar usable and show the supported simulation interval. Do not silently change the selected date or display stale positions.

Clearly distinguish traditional lunar calendar dates from astronomical new moon/full moon events.

## 7. Time Simulation

### Playback controls

- Current date/time.
- Custom date/time selection.
- Play/Pause.
- Forward/reverse time.
- Time acceleration.
- Reset to current time.

### Simulation speeds

- 1 second per second.
- 1 minute per second.
- 1 hour per second.
- 1 day per second.
- 1 month per second.
- 1 year per second.

Each timestamp update must use the astronomical calculation engine.

Separate rendering from Rust state updates. If interpolation is used, bound and test its error against direct kernel evaluations. Pause at either coverage boundary and explain why playback stopped.

## 8. Tauri Commands

Expose well-defined Rust commands for frontend communication.

### Example commands

- get_astronomical_positions
- get_celestial_distances
- get_moon_phase
- get_astronomical_events
- get_sunrise_sunset

Use typed request and response structures.

Avoid returning unstructured JSON where strongly typed Rust models are appropriate.

Keep IPC payloads efficient.

## 9. UI/UX Requirements

Create a clean, modern astronomy dashboard consistent with the existing calendar design. Load Three.js on demand, release GPU resources on exit and keep the calendar usable if WebGL 2 is unavailable.

### Main screen

- Interactive 3D solar system.
- Current simulation date/time.
- Celestial information panel.
- Lunar phase visualization.
- Time control panel.
- Astronomical data source information.

Do not disrupt existing navigation.

Add the new module through the existing navigation architecture.

## 10. Engineering Requirements

### Before coding

1. Inspect the entire project structure.
2. Identify existing routing and navigation.
3. Identify state management.
4. Inspect Tauri command registration.
5. Inspect existing date/time utilities.
6. Identify existing dependencies.
7. Identify existing styling conventions.

Then propose an implementation plan.

Implement incrementally.

Do not modify unrelated files.

### Unit tests

- Julian Date conversion.
- Coordinate transformations.
- Distance calculations.
- Lunar phase calculations.
- Timezone handling.
- Exact coverage boundaries and timestamps immediately outside them.

Add integration tests for Rust astronomy commands.

Compare local results with saved Horizons samples and document the tolerances and measured differences. Test the Windows build offline, including first launch, both playback directions, missing kernel data and switching between the two views.

## 11. Acceptance Criteria

### Windows release checklist

- Existing calendar functionality remains intact.
- The 3D view is accessible from the existing Windows calendar and preserves the selected date and unsaved note when switching views.
- 3D Sun, Earth, Moon visualization works.
- Selecting a supported date and time updates all three bodies from local DE440s data.
- The 3D view works before 1900 within kernel coverage. Dates outside coverage display a clear message.
- The packaged Windows application works offline without a separate data download.
- Distances are calculated from actual position vectors.
- Lunar phase is calculated from astronomical geometry.
- Time simulation works in both directions.
- Physical and visualization scales are separated.
- Rust calculations are covered by tests.
- Verify both `npm run desktop` and the executable produced by `npm run build:desktop` on Windows. Include the required resource files when distributing the executable.

## 12. Final Deliverables

Include the following in the implementation report.

1. Architecture analysis.
2. Implementation plan.
3. Files created and modified.
4. Dependencies added and reasons.
5. Astronomical calculation methodology.
6. Test results.
7. Known limitations.
8. Windows distribution contents, kernel provenance, exact coverage and offline verification results.

Prioritize preserving the existing application architecture and scientific accuracy.
