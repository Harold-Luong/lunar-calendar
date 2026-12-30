import { Vector3 } from "three";
import { planetIds } from "./planets";
import type { Snapshot } from "./scene";
import { planetMagnitude, reflectedMagnitude } from "./spaceSky";
import { AU, normKm, size, specs } from "./systemData";

// Approximate visible geometric albedos (JPL satellite physical parameters).
// Iapetus uses an illustrative mean across its two very different hemispheres.
const albedo: Record<number, number> = {
    401: .071, 402: .068, 501: .63, 502: .67, 503: .43, 504: .17,
    601: .962, 602: 1.375, 603: 1.229, 604: .998, 605: .949, 606: .2, 608: .3,
    701: .39, 702: .21, 703: .27, 704: .23, 705: .32, 801: .719, 901: .372,
};

function apparentMagnitude(s: Snapshot, id: number, site: string) {
    const observer = "tâm Trái Đất";
    const solarV = -26.74;
    if (id === 10) return { observer, mag: solarV + 5 * Math.log10(s.sun_earth / AU) };
    if (id === 301) {
        // Invert photometry.rs at the geocentric sample, including eclipse attenuation.
        const lux = s.lighting.phase_lux[8];
        return { observer, mag: lux > 0 ? -2.5 * Math.log10(lux * .3048 ** 2) - 16.57 : null };
    }
    const planet = s.planets.find(p => planetIds[p.name] === id);
    if (planet) return { observer: site, mag: planet.magnitude,
        status: planet.occulted ? "Bị che khuất" : planet.altitude < 0 ? "Dưới chân trời" : "" };

    const position = (key: number) => new Vector3(...s.system.find(b => b.id === key)!.position);
    const earth = position(3);
    if (id === 3) {
        return { observer: "Mặt Trăng", mag: planetMagnitude(3, earth, position(301).negate()) };
    }
    const center = position(id);
    if (id === 9) return { observer, mag: planetMagnitude(id, center, center.clone().sub(earth)) };

    const parent = s.system.find(b => b.id === id)!.parent;
    center.add(position(parent));
    const unitV = solarV - 2.5 * Math.log10(albedo[id] * (specs[id].radius / AU) ** 2);
    return { observer, mag: reflectedMagnitude(unitV, center, center.clone().sub(earth)) };
}

export function getBodyInfo(s: Snapshot, id: number, site: string) {
    // The Sun and Earth share the same relative distance and speed.
    const state = s.system.find(b => b.id === (id === 10 ? 3 : id));
    if (!state) return null;
    const { observer, mag, status } = apparentMagnitude(s, id, site);
    return {
        id,
        name: specs[id].name,
        reference: specs[id === 10 ? 3 : state.parent].name,
        distance: normKm(state.position),
        speed: size(state.velocity).toLocaleString("vi-VN", { maximumFractionDigits: 3 }) + " km/s",
        brightness: mag === null ? "Bị che hoàn toàn" : mag.toLocaleString("vi-VN", {
            minimumFractionDigits: 2, maximumFractionDigits: 2,
        }) + " mag",
        observer, status,
    };
}
