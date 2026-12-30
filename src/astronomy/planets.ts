import * as T from "three";
import type { ToScene } from "./starField";

// Display tints only. Integrated V flux is supplied independently by Rust.
export const planetInfo = {
    mercury: ["Sao Thủy", "Mercury", 0.85],
    venus: ["Sao Kim", "Venus", 0.65],
    mars: ["Sao Hỏa", "Mars", 1.65],
    jupiter: ["Sao Mộc", "Jupiter", 0.82],
    saturn: ["Sao Thổ", "Saturn", 1.05],
    uranus: ["Sao Thiên Vương", "Uranus", 0.15],
    neptune: ["Sao Hải Vương", "Neptune", -0.18],
} as const;

export type PlanetName = keyof typeof planetInfo;
export const planetIds: Record<PlanetName, number> = {
    mercury: 1, venus: 2, mars: 4, jupiter: 5, saturn: 6, uranus: 7, neptune: 8,
};
export interface Planet {
    name: PlanetName;
    direction: [number, number, number];
    altitude: number;
    azimuth: number;
    angular_radius: number;
    illuminated: number;
    distance_au: number;
    magnitude: number;
    occulted: boolean;
}

export function planetLabel(name: PlanetName) {
    const [vi, en] = planetInfo[name];
    return vi + " (" + en + ")";
}

export function planetDistance(p: Planet) {
    return p.distance_au.toFixed(3) + " AU · " + (p.illuminated * 100).toFixed(1) + "% được chiếu sáng";
}

export function opticalGain(fov: number) {
    return 4.5 * (1 - T.MathUtils.smoothstep(fov, 8, 42));
}

export function magnitudeLimit(solarAltitude: number, moonlight: number, fov: number) {
    const dark = 1 - T.MathUtils.smoothstep(solarAltitude, -16, 0);
    return -5.5 + dark * (12 + opticalGain(fov) - 1.6 * T.MathUtils.clamp(moonlight / .32, 0, 1));
}

// A second, small dynamic buffer reuses the stellar point spread function.
// Motion is already integrated by DE440s, so the stellar proper motion is zero.
export function createPlanetField(material: T.ShaderMaterial, vector: ToScene) {
    const count = Object.keys(planetInfo).length;
    const geometry = new T.BufferGeometry();
    const positions = new T.BufferAttribute(new Float32Array(count * 3), 3);
    const appearance = new T.BufferAttribute(new Float32Array(count * 2), 2);
    geometry.setAttribute("position", positions);
    geometry.setAttribute("motion", new T.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("appearance", appearance);
    const points = new T.Points(geometry, material);
    points.frustumCulled = false;
    function update(planets: Planet[]) {
        let n = 0;
        for (const p of planets) {
            if (p.altitude <= 0 || p.occulted) continue;
            const dir = vector(p.direction);
            positions.setXYZ(n, dir.x, dir.y, dir.z);
            appearance.setXY(n, p.magnitude, planetInfo[p.name][2]);
            n++;
        }
        geometry.setDrawRange(0, n);
        positions.needsUpdate = appearance.needsUpdate = true;
    }
    return { points, update };
}

