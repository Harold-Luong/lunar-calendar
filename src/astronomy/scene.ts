import * as T from "three";
import { createLocalSky, type Horizon } from "./localSky";
import type { Planet } from "./planets";
import { createSolarScene } from "./solarScene";
import type { SolarOptions, SolarBody } from "./systemData";

type Vec = [number, number, number];
interface Body {
    position: Vec;
    velocity: Vec;
}
export interface Snapshot {
    system: SolarBody[];
    planets: Planet[];
    sun: Body;
    earth: Body;
    moon: Body;
    jd_tdb: number;
    earth_axes: [Vec, Vec, Vec];
    lighting: {
        horizon: Horizon;
        phase_deg: number;
        altitude_deg: number;
        horizontal_lux: number;
        zenith_lux: number;
        sublunar_lat: number;
        sublunar_lon: number;
        solar_lux: number;
        phase_lux: number[];
        shadow: {
            kind: "none" | "penumbral" | "partial" | "total";
            transmission: number;
            offset: Vec;
            umbra: number;
            penumbra: number;
            profile: number[];
        };
    };
    illuminated: number;
    elongation: number;
    earth_moon: number;
    sun_moon: number;
    sun_earth: number;
}
export interface Display {
    solar: SolarOptions;
    starNames: boolean;
    constellationNames: boolean;
    planetNames: boolean;
    physical: boolean;
    axes: boolean;
    lines: boolean;
    paths: boolean;
    moonlight: boolean;
    exposure: "enhanced" | "physical" | "map";
}

// ICRF to a right-handed scene with ecliptic north up.
const tilt = T.MathUtils.degToRad(23.439291111);
const x = new T.Vector3(1, 0, 0);
function vector(v: Vec) {
    return new T.Vector3(...v).applyAxisAngle(x, -Math.PI / 2 - tilt);
}

export function createScene(
    host: HTMLElement,
    fail: (message: string) => void,
    selectBody: (id:number) => void,
) {
    const renderer = new T.WebGLRenderer({
        antialias: true,
        alpha: true,
        logarithmicDepthBuffer: true,
    });
    const canvas = renderer.domElement;
    canvas.addEventListener("webglcontextlost", lost);
    function lost() {
        fail("Đã mất kết nối WebGL 2. Hãy mở lại Thiên văn 3D.");
    }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    host.append(canvas);
    const system = createSolarScene(host, renderer, vector, selectBody, fail);
    const sky = createLocalSky(host, renderer, system.moon, vector);
    const resize = new ResizeObserver(() => {
        renderer.setSize(host.clientWidth, host.clientHeight);
    });
    resize.observe(host);
    let ready = false;
    renderer.setAnimationLoop(() => {
        if (!ready || !host.clientWidth || !host.clientHeight) return;
        if (sky.active) sky.render();
        else system.render();
    });
    return {
        look: sky.look,
        aim: system.aim,
        resetSolar: system.reset,
        setSolarPaths: system.setPaths,
        update(s: Snapshot, display: Display) {
            system.update(s,display);
            sky.update(s,display);
            ready = true;
        },
        move(horizontal: number, vertical: number, pan: boolean) {
            if (sky.active) sky.move(horizontal, vertical, pan);
            else system.move(horizontal, vertical, pan);
        },
        dispose() {
            resize.disconnect();
            renderer.setAnimationLoop(null);
            canvas.removeEventListener("webglcontextlost", lost);
            sky.dispose();
            system.dispose();
            renderer.dispose();
            renderer.forceContextLoss();
            host.replaceChildren();
        },
    };
}
