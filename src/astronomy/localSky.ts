import * as T from "three";
import type { Display, Snapshot } from "./scene";
import { isEarthSky } from "./systemData";
import { createDome } from "./dome";
import { createStarField, type ToScene } from "./starField";
import { createPlanetField, magnitudeLimit, opticalGain, planetInfo, planetLabel, type Planet, type PlanetName } from "./planets";

type Vec = [number, number, number];
type Sight = { altitude: number; azimuth: number; angular_radius: number; direction: Vec };
export type Horizon = { up: Vec; east: Vec; sun: Sight; moon: Sight };
export type Look = "horizon" | "zenith" | "moon" | "sun" | PlanetName;
const directions = ["Bắc", "Đông Bắc", "Đông", "Đông Nam", "Nam", "Tây Nam", "Tây", "Tây Bắc"];
const { degToRad: rad, smoothstep, clamp, euclideanModulo: wrap } = T.MathUtils;

export function createLocalSky(
    host: HTMLElement,
    renderer: T.WebGLRenderer,
    sourceMoon: T.Mesh<T.SphereGeometry, T.MeshLambertMaterial>,
    vector: ToScene,
) {
    const canvas = renderer.domElement;
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(78, 1, 0.1, 500);
    const { dome, moon, uniforms } = createDome(sourceMoon);
    const up = uniforms.zenith.value;
    const east = new T.Vector3(), north = new T.Vector3();
    const field = createStarField(vector, up, renderer.getPixelRatio());
    const planets = createPlanetField(field.stars.material, vector);
    scene.add(dome, moon, field.stars, planets.points);
    const overlay = document.createElement("div");
    overlay.hidden = true;
    host.append(overlay);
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
    let tracking: "sun" | "moon" | PlanetName | undefined;
    let sightings: Planet[] = [];
    let showPlanets = true;
    let dark = 0;
    let moonLux = 0;
    function trackedSight() {
        if (tracking === "sun" || tracking === "moon") return horizon[tracking];
        return sightings.find(p => p.name === tracking);
    }
    let pointer: { id: number; x: number; y: number } | undefined;

    function look(key: Look) {
        tracking = key === "zenith" || key === "horizon" ? undefined : key;
        if (tracking) {
            const target = trackedSight();
            if (!target || target.altitude < 0) tracking = undefined;
            else camera.fov = tracking === "sun" || tracking === "moon" ? 2.5 : 8;
        } else {
            alt = key === "zenith" ? 90 : 22;
            camera.fov = 78;
        }
    }
    function move(x: number, y: number, fine = false) {
        tracking = undefined;
        const step = camera.fov / (fine ? 80 : 16);
        az = wrap(az + x * step, 360);
        alt = clamp(alt + y * step, 0, 90);
    }
    function start(e: PointerEvent) {
        if (overlay.hidden || e.button !== 0) return;
        canvas.setPointerCapture(e.pointerId);
        pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
    function drag(e: PointerEvent) {
        if (!pointer || pointer.id !== e.pointerId) return;
        const factor = 16 / Math.max(1, host.clientHeight);
        move((pointer.x - e.clientX) * factor, (e.clientY - pointer.y) * factor);
        pointer.x = e.clientX;
        pointer.y = e.clientY;
    }
    function release() { pointer = undefined; }
    function zoom(e: WheelEvent) {
        if (overlay.hidden) return;
        e.preventDefault();
        camera.fov = clamp(camera.fov * Math.exp(clamp(e.deltaY, -250, 250) * .002), 1, 105);
    }
    canvas.addEventListener("pointerdown", start);
    canvas.addEventListener("pointermove", drag);
    canvas.addEventListener("lostpointercapture", release);
    canvas.addEventListener("wheel", zoom, { passive: false });

    function update(s: Snapshot, display: Display) {
        const entering = overlay.hidden;
        overlay.hidden = !isEarthSky(display.solar);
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
        showNames = display.starNames && dark > .25;
        showRegions = display.constellationNames && dark > .45;
        if (entering) {
            const target = sun.altitude >= 0 ? sun : moonSight;
            az = target.altitude >= 0 ? target.azimuth : 0;
            look("horizon");
            alt = clamp(target.altitude, 22, 70);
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
        renderer.render(scene, camera);

        const title = directions[Math.round(az / 45) % 8] + " " + (Math.round(az) % 360)
            + "°  ·  Cao " + alt.toFixed(1) + "°  ·  Góc nhìn " + camera.fov.toFixed(1) + "°"
            + (camera.fov < 42 && dark > 0 ? " · Tăng sáng" : "");
        if (hud.textContent !== title) hud.textContent = title;
        const occupied: [number, number, number][] = [];
        function project(tag: HTMLElement, direction: T.Vector3, offset: number) {
            const p = direction.clone().project(camera);
            const x = (1+p.x)*width/2, y = (1-p.y)*height/2 + offset;
            const half = widths.get(tag) ?? 41;
            tag.hidden = Math.abs(p.z) > 1 || x < half || x > width-half || y < 60 || y > height-58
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
                const radius = Math.tan(rad(sight.angular_radius)) * height / (2 * Math.tan(rad(camera.fov/2)));
                project(bodies[key], key === "sun" ? uniforms.solar.value : uniforms.lunar.value, -radius - 25);
            }
        }
        compass.forEach((tag,i) => project(tag, bearing(i*45), 6));
        for (const p of sightings) {
            const tag = planetTags.get(p.name)!;
            if (!showPlanets || p.altitude <= 0 || p.occulted || p.magnitude >= limit - .2) tag.hidden = true;
            else project(tag, vector(p.direction), 10);
        }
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
        get active() { return !overlay.hidden; },
        render, update, look, move,
        dispose() {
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

