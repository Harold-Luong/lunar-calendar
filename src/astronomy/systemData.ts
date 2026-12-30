import * as T from "three";
import type { ToScene } from "./starField";
import type { Snapshot } from "./scene";
import sun from "./sun.jpg";
import earth from "./earth_daymap.jpg";
import moon from "./moon.jpg";
import mercury from "./maps/mercury.jpg";
import venus from "./maps/venus_atmosphere.jpg";
import mars from "./maps/mars.jpg";
import jupiter from "./maps/jupiter.jpg";
import saturn from "./maps/saturn.jpg";
import uranus from "./maps/uranus.jpg";
import neptune from "./maps/neptune.jpg";
import pluto from "./maps/pluto.jpg";

export type Vec = [number, number, number];
export type SolarBody = { id: number; parent: number; position: Vec; velocity: Vec };
export type SolarPath = { id: number; points: Vec[] };
export type SolarOptions = {
    view: "system" | "trio" | "sky";
    target: number;
    mode: "close" | "family" | "surface" | "alignment" | "night";
    latitude: number;
    longitude: number;
    labels: boolean;
    shadows: boolean;
    lookAround: boolean;
};
export function isEarthSky(solar: SolarOptions) {
    return solar.view === "sky";
}
export const trioIds = [10, 3, 301];
export const AU = 149597870.7;
export const primaries = [10,1,2,3,4,5,6,7,8,9];
export function parentOf(id: number) { return id > 100 ? Math.floor(id / 100) : 10; }
export function familyOf(id: number) { return id > 100 ? parentOf(id) : id; }
export const size = (v: Vec) => Math.hypot(...v);
export const normKm = (v: Vec) => Math.round(size(v)).toLocaleString("vi-VN") + " km";

type BodySpec = {
    name: string; radius: number; map?: string; color: number;
    spin?: [number,number,number,number,number,number];
};
const satellite = (name: string, radius: number, color = 0xb5b3b0) => ({ name, radius, color });
// NAIF PCK 00011 linear pole/prime meridian terms (degrees per
// century, degrees per day). Earth uses the shared IAU rotation matrix.
export const specs: Record<number, BodySpec> = {
    10: { name:"Mặt Trời", radius:695700, map:sun, color:0xffbb55, spin:[286.13,0,63.87,0,84.176,14.18440] },
    1: { name:"Sao Thủy", radius:2440.53, map:mercury, color:0xc3b9ad, spin:[281.0103,-.0328,61.4155,-.0049,329.5988,6.1385108] },
    2: { name:"Sao Kim", radius:6051.8, map:venus, color:0xf8c985, spin:[272.76,0,67.16,0,160.2,-1.4813688] },
    3: { name:"Trái Đất", radius:6371, map:earth, color:0x67cfff },
    4: { name:"Sao Hỏa", radius:3396.19, map:mars, color:0xff8861, spin:[317.68143,-.1061,52.88650,-.0609,176.63,350.89198226] },
    5: { name:"Sao Mộc", radius:71492, map:jupiter, color:0xf1ba88, spin:[268.056595,-.006499,64.495303,.002413,284.95,870.536] },
    6: { name:"Sao Thổ", radius:60268, map:saturn, color:0xf6d899, spin:[40.589,-.036,83.537,-.004,38.9,810.7939024] },
    7: { name:"Sao Thiên Vương", radius:25559, map:uranus, color:0x87e0df, spin:[257.311,0,-15.175,0,203.81,-501.1600928] },
    8: { name:"Sao Hải Vương", radius:24764, map:neptune, color:0x728dfa, spin:[299.36,0,43.46,0,249.978,541.1397757] },
    9: { name:"Diêm Vương", radius:1188.3, map:pluto, color:0xdac2ae, spin:[132.993,0,-6.163,0,302.695,56.3625225] },
    301: { ...satellite("Mặt Trăng",1737.4), map:moon },
    401: satellite("Phobos",11.08,0xb49b84), 402: satellite("Deimos",6.2),
    501: satellite("Io",1821.49,0xffcf6e), 502: satellite("Europa",1560.8,0xe6cead),
    503: satellite("Ganymede",2631.2,0xb69e89), 504: satellite("Callisto",2410.3,0x947c68),
    601: satellite("Mimas",198.2), 602: satellite("Enceladus",252.1,0xf0faff),
    603: satellite("Tethys",531.1), 604: satellite("Dione",561.4), 605: satellite("Rhea",763.5),
    606: satellite("Titan",2574.76,0xe3a649), 608: satellite("Iapetus",734.3),
    701: satellite("Ariel",578.9), 702: satellite("Umbriel",584.7), 703: satellite("Titania",788.9),
    704: satellite("Oberon",761.4), 705: satellite("Miranda",235.8),
    801: satellite("Triton",1352.6,0xe8d4cd), 901: satellite("Charon",606),
};
export const ids = [...primaries, ...Object.keys(specs).map(Number).filter(i => i > 100)];

export function orientation(id: number, s: Snapshot, vector: ToScene) {
    let pole: T.Vector3, prime: T.Vector3;
    if (id === 3) {
        prime = vector(s.earth_axes[0]);
        pole = vector(s.earth_axes[2]);
    } else if (id > 100) {
        const b = s.system.find(p => p.id === id)!;
        pole = vector(b.position).cross(vector(b.velocity)).normalize();
        prime = vector(b.position).normalize().negate();
    } else {
        const [a, da, d, dd, w, rate] = specs[id].spin!;
        const days = s.jd_tdb - 2451545, t = days / 36525;
        const rad = T.MathUtils.degToRad;
        const ra = rad(a + da*t), dec = rad(d + dd*t);
        pole = vector([Math.cos(ra)*Math.cos(dec), Math.sin(ra)*Math.cos(dec), Math.sin(dec)]);
        prime = vector([-Math.sin(ra), Math.cos(ra), 0]).applyAxisAngle(pole, rad((w + days*rate) % 360));
    }
    return new T.Quaternion().setFromRotationMatrix(
        new T.Matrix4().makeBasis(prime, pole, prime.clone().cross(pole)));
}

