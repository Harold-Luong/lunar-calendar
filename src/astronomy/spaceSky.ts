import * as T from "three";
import { focalLength, localRay, projectRay } from "./projection";
import { AU, primaries } from "./systemData";
import type { createStarField } from "./starField";
import { planetInfo } from "./planets";

type Field = ReturnType<typeof createStarField>;

// Approximate full-phase V at unit distances, then use a Lambert sphere
// for arbitrary viewing angles. See Mallama & Hilton (2018), section 3.
// Pluto is illustrative. The terrestrial sky uses its own Rust photometry.
const fullPhase = [0, -.613, -4.384, -3.99, -1.601, -9.395, -8.914, -7.11, -7, -1];
const tint = [0, planetInfo.mercury[2], planetInfo.venus[2], .2, planetInfo.mars[2],
    planetInfo.jupiter[2], planetInfo.saturn[2], planetInfo.uranus[2], planetInfo.neptune[2], .7, .65];

export function planetMagnitude(id: number, fromSun: T.Vector3, ray: T.Vector3) {
    return reflectedMagnitude(fullPhase[id], fromSun, ray);
}

export function reflectedMagnitude(unitMagnitude: number, fromSun: T.Vector3, ray: T.Vector3) {
    const angle = fromSun.angleTo(ray);
    const phase = (Math.sin(angle) + (Math.PI - angle) * Math.cos(angle)) / Math.PI;
    const distances = fromSun.length() * ray.length() / (AU * AU);
    return unitMagnitude + 5 * Math.log10(Math.max(1e-12, distances)) - 2.5 * Math.log10(Math.max(phase, 1e-10));
}

// Subpixel planets share the stellar point spread function, but retain their
// actual depth so a foreground disc can cover them. Limit the display range
// to keep very faint planets discoverable without changing the magnitude.
export function orbitalPoints(field: Field) {
    const material = field.stars.material.clone();
    material.defines = { ORBITAL_POINTS: 1 };
    material.uniforms.limit.value = 8;
    material.uniforms.zenith = field.uniforms.zenith;
    const geometry = new T.BufferGeometry();
    const position = new T.BufferAttribute(new Float32Array(primaries.length * 3), 3);
    const appearance = new T.BufferAttribute(new Float32Array(primaries.length * 2), 2);
    geometry.setAttribute("position", position);
    geometry.setAttribute("motion", new T.BufferAttribute(new Float32Array(primaries.length * 3), 3));
    geometry.setAttribute("appearance", appearance);
    const points = new T.Points(geometry, material);
    points.frustumCulled = false;
    let count = 0;
    return {
        points,
        add(id: number, ray: T.Vector3, radius: number, magnitude: number) {
            const k = 1 - 1.01 * radius / ray.length();
            position.setXYZ(count, ray.x * k, ray.y * k, ray.z * k);
            const display = magnitude > 3 ? 3 + 2.5 * Math.tanh((magnitude - 3) / 4) : magnitude;
            appearance.setXY(count++, Math.max(-5, display), tint[id]);
        },
        finish(camera: T.Camera) {
            points.position.copy(camera.position);
            geometry.setDrawRange(0, count);
            position.needsUpdate = appearance.needsUpdate = true;
            count = 0;
        },
    };
}

export type Disc = { id: number; ray: T.Vector3; distance: number; radius: number };
export function blocker(discs: Disc[], unit: T.Vector3, distance = Infinity, skip = 0) {
    let nearest = distance;
    let hit = 0;
    for (const body of discs) {
        if (body.id === skip) continue;
        const along = body.ray.dot(unit);
        if (along <= 0 || along >= nearest) continue;
        if ((body.distance - along) * (body.distance + along) < body.radius ** 2) {
            hit = body.id;
            nearest = along;
        }
    }
    return hit;
}

export type Occupied = [x: number, y: number, halfWidth: number];
export function skyLabels(overlay: HTMLElement, field: Field) {
    const measure = document.createElement("canvas").getContext("2d")!;
    function label(name: string, kind: string) {
        const tag = document.createElement("span");
        tag.className = kind;
        tag.textContent = name;
        tag.hidden = true;
        overlay.append(tag);
        return { tag, half: 0 };
    }
    const regions = field.regions.map(s => ({ ...s, ...label(s.name, "orbit-region") }));
    const stars = field.names.map(s => ({ ...s, ...label(s.name, "orbit-star") }));
    function measureAll() {
        for (const item of [...regions, ...stars]) {
            const style = getComputedStyle(item.tag);
            measure.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
            item.half = Math.ceil(measure.measureText(item.name).width / 2) + 6;
        }
    }
    measureAll();
    void document.fonts.ready.then(() => { if (overlay.isConnected) measureAll(); });
    const ray = new T.Vector3();
    const p = new T.Vector3();
    return function draw(camera: T.PerspectiveCamera, w: number, h: number, discs: Disc[],
        used: Occupied[], showRegions: boolean, showStars: boolean, top: number, stereo: boolean) {
        const up = field.uniforms.zenith.value;
        const inverse = camera.quaternion.clone().invert();
        const focal = focalLength(h, camera.fov, stereo);
        const budget = Math.max(3, Math.floor(w * h / 76000));
        for (const items of [regions, stars]) {
            const region = items === regions;
            let remaining = (region ? showRegions : showStars) ? budget : 0;
            for (const item of items) {
                const { tag, half } = item;
                let visible = false;
                if (remaining && item.mag < field.uniforms.limit.value) {
                    ray.copy(item.direction);
                    if ("rate" in item && item.rate instanceof T.Vector3) {
                        ray.addScaledVector(item.rate, field.uniforms.years.value).normalize();
                    }
                    p.copy(ray).applyQuaternion(inverse);
                    const point = projectRay(p,w,h,focal,stereo);
                    if (point && ray.dot(up) >= 0) {
                        const x = point.x;
                        const y = point.y + (region ? -18 : 15);
                        if (x > half && x < w - half && y > top && y < h - 76
                            && !used.some(([a,b,r]) => Math.abs(a-x) < r+half && Math.abs(b-y) < 23)
                            && !blocker(discs, ray)) {
                            // Keep text clear of nearby planetary discs.
                            const clear = [-half, 0, half].every(dx => {
                                const cursor = new T.Vector2(2*(x+dx)-w,h-2*y).divideScalar(h);
                                p.copy(localRay(cursor,camera.fov,stereo)).applyQuaternion(camera.quaternion);
                                return !blocker(discs, p);
                            });
                            if (clear) {
                                tag.style.left = x + "px";
                                tag.style.top = (y-8) + "px";
                                used.push([x,y,half]);
                                visible = true;
                                remaining--;
                            }
                        }
                    }
                }
                if (tag.hidden === visible) tag.hidden = !visible;
            }
        }
    };
}
