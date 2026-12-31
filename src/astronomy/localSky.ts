import * as T from "three";
import { focalLength, projectRay, type StereoRenderer } from "./projection";
import { cursorAt, fieldZoom, pointerRay, wheelPixels, zoomDirection } from "./cameraPointer";
import type { Display, Snapshot } from "./scene";
import { isEarthSky } from "./systemData";
import { createDome } from "./dome";
import type { MilkyWay } from "./milkyWay";
import type { DeepCode, DeepSky } from "./deepSky";
import { createStarField, type ToScene } from "./starField";
import { createPlanetField, magnitudeLimit, opticalGain, planetIds, planetInfo, planetLabel, type Planet, type PlanetName } from "./planets";

type Vec = [number, number, number];
type Sight = { altitude: number; azimuth: number; angular_radius: number; direction: Vec };
export type Horizon = { up: Vec; east: Vec; sun: Sight; moon: Sight };
export type Look = "horizon" | "zenith" | "moon" | "sun" | "galaxy" | PlanetName | DeepCode | `sky:${string}`;
const directions = ["Bắc", "Đông Bắc", "Đông", "Đông Nam", "Nam", "Tây Nam", "Tây", "Tây Bắc"];
const { degToRad: rad, smoothstep, clamp, euclideanModulo: wrap } = T.MathUtils;

export function createLocalSky(
    host: HTMLElement,
    renderer: T.WebGLRenderer,
    sourceMoon: T.Mesh<T.SphereGeometry, T.MeshLambertMaterial>,
    vector: ToScene,
    galaxy: MilkyWay,
    deep: DeepSky,
    stereoRenderer: StereoRenderer,
) {
    const canvas = renderer.domElement;
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(78, 1, 0.1, 500);
    const { dome, moon, uniforms } = createDome(sourceMoon);
    const up = uniforms.zenith.value;
    const east = new T.Vector3(), north = new T.Vector3();
    const field = createStarField(vector, up, renderer.getPixelRatio());
    const planets = createPlanetField(field.stars.material, vector);
    scene.add(dome, galaxy.layer(), moon, field.stars, planets.points);
    const overlay = document.createElement("div");
    overlay.hidden = true;
    host.append(overlay);
    const deepLayer = deep.layer(scene, overlay);
    let showDeep = true, showDeepNames = true;
    function label(text: string, kind: string) {
        const tag = document.createElement("span");
        tag.textContent = text;
        tag.className = kind;
        overlay.append(tag);
        return tag;
    }
    const compass = directions.map(name => label(name, "bearing"));
    const starNames = field.names.map(star => ({ ...star, tag: label(star.name, "star-name") }));
    const regionNames = field.regions.map(region => ({ ...region, tag: label(region.name, "constellation-name") }));
    const planetTags = new Map((Object.keys(planetInfo) as PlanetName[]).map(name =>
        [name, label(planetLabel(name), "planet-name")] as const));
    // Measure once outside the frame loop, then repeat after web fonts load.
    const measure = document.createElement("canvas").getContext("2d")!;
    const widths = new Map<HTMLElement, number>();
    function measureNames() {
        for (const tag of [...starNames.map(s => s.tag), ...regionNames.map(s => s.tag), ...planetTags.values()]) {
            const style = getComputedStyle(tag);
            measure.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
            widths.set(tag, Math.ceil(measure.measureText(tag.textContent!).width / 2) + 6);
        }
    }
    measureNames();
    void document.fonts.ready.then(() => { if (overlay.isConnected) measureNames(); });
    const bodies = { sun: label("Mặt Trời", "body-name"), moon: label("Mặt Trăng", "body-name") };
    const hud = label("", "look-angle");
    let horizon: Horizon;
    let showNames = true;
    let showRegions = true;
    let az = 0, alt = 24;
    let tracking: Exclude<Look, "horizon" | "zenith"> | undefined;
    let sightings: Planet[] = [];
    let showPlanets = true;
    let dark = 0;
    let moonLux = 0;
    function trackedSight() {
        const fixed = tracking === "galaxy" ? galaxy.centre : tracking?.startsWith("sky:")
            ? field.locate(tracking.slice(4))?.direction : deep.find(tracking ?? "")?.direction;
        if (fixed) {
            const direction = fixed;
            return {
                altitude: T.MathUtils.radToDeg(Math.asin(clamp(direction.dot(up), -1, 1))),
                azimuth: wrap(T.MathUtils.radToDeg(Math.atan2(direction.dot(east), direction.dot(north))), 360),
            };
        }
        if (tracking === "sun" || tracking === "moon") return horizon[tracking];
        return sightings.find(p => p.name === tracking);
    }
    let pointer: { id: number; x: number; y: number } | undefined;
    let stereo = false, inertia = true, lastDrag = 0;
    const velocity = new T.Vector2();

    function look(key: Look) {
        velocity.set(0,0);
        tracking = key === "zenith" || key === "horizon" ? undefined : key;
        if (tracking) {
            const target = trackedSight();
            if (!target || target.altitude < 0) tracking = undefined;
            else if (tracking === "galaxy") camera.fov = 68;
            else if (tracking.startsWith("sky:")) camera.fov = tracking.startsWith("sky:star:") ? 24 : 65;
            else if (deep.find(tracking)) camera.fov = deep.find(tracking)!.field * 1.4;
            else camera.fov = tracking === "sun" || tracking === "moon" ? 2.5 : 8;
        } else {
            alt = key === "zenith" ? 90 : 22;
            camera.fov = 78;
        }
    }
    function move(x: number, y: number, fine = false) {
        velocity.set(0,0);
        tracking = undefined;
        const step = camera.fov / (fine ? 80 : 16);
        az = wrap(az + x * step, 360);
        alt = clamp(alt + y * step, 0, 90);
    }
    function start(e: PointerEvent) {
        if (overlay.hidden || e.button !== 0) return;
        velocity.set(0,0);
        lastDrag = performance.now();
        canvas.setPointerCapture(e.pointerId);
        pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
    function drag(e: PointerEvent) {
        if (!pointer || pointer.id !== e.pointerId) return;
        const factor = 16 / Math.max(1, host.clientHeight);
        const now = performance.now();
        const dx = (pointer.x - e.clientX) * factor, dy = (e.clientY - pointer.y) * factor;
        move(dx, dy);
        if (inertia) velocity.set(dx,dy).multiplyScalar(camera.fov / (16 * Math.max(12,now-lastDrag)))
            .clampLength(0, camera.fov / 320);
        lastDrag = now;
        pointer.x = e.clientX;
        pointer.y = e.clientY;
    }
    function release() {
        if (!pointer) return;
        pointer = undefined;
        if (performance.now()-lastDrag > 90) velocity.set(0,0);
        lastDrag = performance.now();
    }
    function zoom(e: WheelEvent) {
        if (overlay.hidden || !e.deltaY) return;
        e.preventDefault();
        velocity.set(0,0);
        const next = clamp(camera.fov * Math.exp(clamp(wheelPixels(e), -250, 250) * .002), 1, 105);
        if (next === camera.fov) return;
        const cursor = cursorAt(canvas, e);
        if (cursor.lengthSq() > 1e-4) {
            tracking = undefined;
            const { pitch, yawDelta } = zoomDirection(cursor, rad(alt), camera.fov, next, 0, stereo);
            az = wrap(az + T.MathUtils.radToDeg(yawDelta), 360);
            alt = T.MathUtils.radToDeg(pitch);
        }
        camera.fov = next;
    }
    function focusBody(e: MouseEvent) {
        if (overlay.hidden || e.button !== 0) return;
        const ray = pointerRay(cursorAt(canvas, e), camera, stereo);
        if (ray.dot(up) < 0) return;
        const tolerance = 12 * Math.tan(rad(camera.fov / 2)) / canvas.clientHeight;
        for (const key of ["moon", "sun"] as const) {
            const sight = horizon[key];
            if (sight.altitude >= 0 && ray.angleTo(vector(sight.direction)) <= Math.max(tolerance, rad(sight.angular_radius))) {
                return look(key);
            }
        }
        let closest: PlanetName | undefined;
        let error = tolerance;
        for (const p of sightings) {
            if (p.altitude <= 0 || p.occulted || p.magnitude >= field.uniforms.limit.value || !dark) continue;
            const separation = ray.angleTo(vector(p.direction));
            if (separation < error) {
                error = separation;
                closest = p.name;
            }
        }
        if (closest) look(closest);
        else deepLayer.focusAt(ray, tolerance);
    }
    function reset() {
        const target = horizon.sun.altitude >= 0 ? horizon.sun : horizon.moon;
        az = target.altitude >= 0 ? target.azimuth : 0;
        look("horizon");
        alt = clamp(target.altitude, 22, 70);
    }
    canvas.addEventListener("dblclick", focusBody);
    canvas.addEventListener("pointerdown", start);
    canvas.addEventListener("pointermove", drag);
    canvas.addEventListener("lostpointercapture", release);
    canvas.addEventListener("wheel", zoom, { passive: false });

    let initialized = false;
    function update(s: Snapshot, display: Display) {
        overlay.hidden = !isEarthSky(display.solar);
        stereo = display.skyProjection === "stereographic";
        inertia = display.inertia;
        if (!inertia || overlay.hidden) velocity.set(0,0);
        if (overlay.hidden) return release();
        horizon = s.lighting.horizon;
        up.copy(vector(horizon.up));
        east.copy(vector(horizon.east));
        north.crossVectors(up, east);
        const { sun, moon: moonSight } = horizon;
        uniforms.solar.value.copy(vector(sun.direction));
        uniforms.lunar.value.copy(vector(moonSight.direction));
        uniforms.solarRadius.value = 2 * Math.sin(rad(sun.angular_radius) / 2);
        uniforms.sunlight.value = smoothstep(sun.altitude, -4, 13);
        uniforms.twilight.value = smoothstep(sun.altitude, -16, 0);
        moonLux = s.lighting.horizontal_lux;
        uniforms.moonlight.value = clamp(moonLux / .32, 0, 1);
        moon.position.copy(uniforms.lunar.value).multiplyScalar(100);
        moon.scale.setScalar(100 * Math.sin(rad(moonSight.angular_radius)));
        moon.quaternion.copy(sourceMoon.quaternion);
        field.uniforms.years.value = (s.jd_tdb - 2451545) / 365.25;
        dark = 1 - smoothstep(sun.altitude, -16, 0);
        sightings = [...s.planets].sort((a,b) => a.magnitude - b.magnitude);
        planets.update(sightings);
        showPlanets = display.planetNames;
        showDeep = display.deepSky;
        showDeepNames = display.deepNames;
        if (!showDeep && deep.find(tracking ?? "")) tracking = undefined;
        showNames = display.starNames && dark > .25;
        showRegions = display.constellationNames && dark > .45;
        if (!initialized) {
            initialized = true;
            reset();
        }
        const target = trackedSight();
        if (target && target.altitude < 0) {
            az = target.azimuth;
            look("horizon");
        }
    }
    function bearing(angle: number) {
        return north.clone().multiplyScalar(Math.cos(rad(angle))).addScaledVector(east, Math.sin(rad(angle)));
    }
    function render() {
        if (!pointer && velocity.lengthSq() > 1e-10) {
            const now = performance.now();
            const decay = Math.exp(-(now - lastDrag) / 140);
            az = wrap(az + velocity.x * 140 * (1-decay),360);
            alt = clamp(alt + velocity.y * 140 * (1-decay),0,90);
            velocity.multiplyScalar(decay);
            lastDrag = now;
        }
        const target = trackedSight();
        if (target) {
            az = target.azimuth;
            alt = target.altitude;
        }
        const width = host.clientWidth, height = host.clientHeight;
        const horizontal = bearing(az);
        const pitch = rad(alt);
        camera.aspect = width / Math.max(1, height);
        camera.updateProjectionMatrix();
        // The pitch tangent stays well-defined even when looking straight up.
        camera.up.copy(up).multiplyScalar(Math.cos(pitch)).addScaledVector(horizontal, -Math.sin(pitch));
        camera.lookAt(horizontal.multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch)));
        // Approximate visual contrast, separate from physical V. At narrow
        // fields simulate an optical aid to reveal otherwise invisible planets.
        const limit = magnitudeLimit(horizon.sun.altitude, moonLux, camera.fov);
        field.uniforms.gain.value = opticalGain(camera.fov);
        field.uniforms.limit.value = limit;
        field.stars.visible = planets.points.visible = dark > 0;
        galaxy.light(uniforms.solar.value, up, dark * dark, uniforms.lunar.value, uniforms.moonlight.value);
        deepLayer.prepare(showDeep, camera.fov, up, uniforms.solar.value, dark * dark, uniforms.moonlight.value);
        if (stereo) stereoRenderer.render(scene, camera);
        else renderer.render(scene, camera);

        const title = directions[Math.round(az / 45) % 8] + " " + (Math.round(az) % 360)
            + "°  ·  Cao " + alt.toFixed(1) + "°  ·  Góc nhìn " + camera.fov.toFixed(1) + "°"
            + (camera.fov < 42 && dark > 0 ? " · Tăng sáng" : "");
        if (hud.textContent !== title) hud.textContent = title;
        const occupied: [number, number, number][] = [];
        const top = host.parentElement?.classList.contains("expanded") ? (width <= 770 ? 162 : 111) : 60;
        const focal = focalLength(height,camera.fov,stereo);
        const inverse = camera.quaternion.clone().invert();
        function project(tag: HTMLElement, direction: T.Vector3, offset: number, angularRadius = 0) {
            const p = projectRay(direction.clone().applyQuaternion(inverse),width,height,focal,stereo);
            if (!p) { tag.hidden = true; return; }
            const x = p.x, y = p.y + offset - p.scale * Math.tan(rad(angularRadius));
            const half = widths.get(tag) ?? 41;
            tag.hidden = x < half || x > width-half || y < top || y > height-58
                || occupied.some(([a,b,w]) => Math.abs(a-x) < half+w && Math.abs(b-y) < 23);
            if (tag.hidden) return;
            occupied.push([x,y,half]);
            tag.style.left = x + "px";
            tag.style.top = y + "px";
        }
        for (const key of ["moon","sun"] as const) {
            const sight = horizon[key];
            if (sight.altitude < 0) bodies[key].hidden = true;
            else {
                project(bodies[key], key === "sun" ? uniforms.solar.value : uniforms.lunar.value, -25, sight.angular_radius);
            }
        }
        compass.forEach((tag,i) => project(tag, bearing(i*45), 6));
        for (const p of sightings) {
            const tag = planetTags.get(p.name)!;
            if (!showPlanets || p.altitude <= 0 || p.occulted || p.magnitude >= limit - .2) tag.hidden = true;
            else project(tag, vector(p.direction), 10);
        }
        deepLayer.drawLabels(camera, width, height, occupied, top + 10, ["sun", "moon"].map((key, i) => {
            const sight = horizon[key as "sun" | "moon"];
            return { id: i+1, ray: vector(sight.direction), distance: 1, radius: Math.sin(rad(sight.angular_radius)) };
        }), stereo, showDeepNames);
        for (const { tag, direction, rate, mag } of starNames) {
            const ray = direction.clone().addScaledVector(rate, field.uniforms.years.value);
            if (!showNames || mag >= limit - .2 || ray.dot(up) < .09) tag.hidden = true;
            else project(tag, ray, 6);
        }
        let remaining = Math.max(3, Math.floor(width * height / 74000));
        for (const { tag, direction } of regionNames) {
            if (!showRegions || !remaining || direction.dot(up) < .09 || camera.fov < 10) {
                tag.hidden = true;
                continue;
            }
            project(tag, direction, -24);
            if (!tag.hidden) remaining--;
        }
    }
    return {
        get skyKey() { return tracking === "galaxy" ? tracking : tracking?.startsWith("sky:") ? tracking.slice(4) : ""; },
        get active() { return !overlay.hidden; },
        get zoomFactor() { return fieldZoom(78, camera.fov, stereo); },
        get trackedId() {
            if (tracking === "moon") return 301;
            if (tracking === "sun") return 10;
            return tracking && tracking in planetIds ? planetIds[tracking as PlanetName] : 0;
        },
        get deepTarget() { return deep.find(tracking ?? "")?.code; },
        deepAltitude(code: string) {
            const ray = deep.find(code)?.direction ?? field.locate(code)?.direction;
            return ray ? T.MathUtils.radToDeg(Math.asin(clamp(ray.dot(up), -1, 1))) : null;
        },
        render, update, look, move, reset,
        dispose() {
            canvas.removeEventListener("dblclick", focusBody);
            canvas.removeEventListener("pointerdown", start);
            canvas.removeEventListener("pointermove", drag);
            canvas.removeEventListener("lostpointercapture", release);
            canvas.removeEventListener("wheel", zoom);
            field.stars.geometry.dispose();
            planets.points.geometry.dispose();
            field.stars.material.dispose();
            moon.material.dispose();
            dome.geometry.dispose();
            dome.material.dispose();
            overlay.remove();
        },
    };
}

