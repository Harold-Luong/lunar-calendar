import * as T from "three";
import catalog from "./stars.csv?raw";
import { constellations, starNamesVi } from "./skyNames";

export type ToScene = (v: [number, number, number]) => T.Vector3;

export function createStarField(vector: ToScene, up: T.Vector3, pixelRatio: number) {
    const names = [];
    const groups = new Map<string, { mag: number; direction: T.Vector3 }[]>();
    const positions: number[] = [], motion: number[] = [], appearance: number[] = [];
    const rad = T.MathUtils.degToRad;
    for (const row of catalog.trim().split(/\r?\n/)) {
        const fields = row.split(",");
        const [ra, dec, mag, color, pmEast, pmNorth] = fields.map(Number);
        const a = rad(ra), d = rad(dec);
        const direction = vector([Math.cos(a)*Math.cos(d), Math.sin(a)*Math.cos(d), Math.sin(d)]);
        // HYG proper motion is along the two orthogonal sky tangents, mas/year.
        const rate = vector([-Math.sin(a), Math.cos(a), 0]).multiplyScalar(pmEast)
            .addScaledVector(vector([-Math.cos(a)*Math.sin(d), -Math.sin(a)*Math.sin(d), Math.cos(d)]), pmNorth)
            .multiplyScalar(rad(1 / 3600000));
        positions.push(...direction.toArray());
        motion.push(...rate.toArray());
        appearance.push(mag, color);
        const [, , , , , , name, code] = fields;
        if (name) {
            const vi = starNamesVi[name];
            names.push({ name: vi ? name + " (" + vi + ")" : name, key: "star:" + name, code, direction, rate, mag });
        }
        // Serpens spans two disjoint regions on either side of Ophiuchus.
        const region = code === "Ser" && ra > 255 ? "SerTail" : code;
        if (!groups.has(region)) groups.set(region, []);
        groups.get(region)!.push({ mag, direction });
    }
    names.sort((a, b) => a.mag - b.mag);
    const regions = Array.from(groups, ([region, members]) => {
        const [latin, vi] = constellations[region === "SerTail" ? "Ser" : region];
        // Average unit vectors to handle the 0/360° seam. Anchor to a real
        // member near the bright stars so a label stays in its constellation.
        const brightest = members.sort((a,b) => a.mag - b.mag).slice(0, 12);
        const center = brightest.reduce((v, star) => v.add(star.direction), new T.Vector3()).normalize();
        const anchor = members.reduce((a, b) => a.direction.dot(center) > b.direction.dot(center) ? a : b);
        return { code: region, name: latin + " (" + vi + ")", direction: anchor.direction, mag: brightest[0].mag };
    }).sort((a, b) => a.mag - b.mag);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("motion", new T.Float32BufferAttribute(motion, 3));
    geometry.setAttribute("appearance", new T.Float32BufferAttribute(appearance, 2));
    const uniforms = {
        years: { value: 0 }, limit: { value: 6.5 }, gain: { value: 0 },
        zenith: { value: up }, ratio: { value: pixelRatio },
    };
    const material = new T.ShaderMaterial({
        transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms,
        vertexShader: `
            #include <common>
            #include <logdepthbuf_pars_vertex>
            attribute vec2 appearance;
            attribute vec3 motion;
            uniform vec3 zenith;
            uniform float years, limit, ratio, gain;
            varying vec4 tint;
            void main() {
                vec3 ray = normalize(position + motion * years);
                // Pogson flux relative to V=0. Compress the dynamic range
                // only at display time, identically for stars and planets.
                float flux = pow(10., -.4 * appearance.x);
                float signal = pow(flux, .32) * (1. + .3 * gain);
                vec3 color = mix(vec3(.68,.81,1.),vec3(1.,.77,.52),smoothstep(-.2,1.7,appearance.y));
                float visibility = smoothstep(0., 1.25, limit - appearance.x) * step(0.,dot(zenith,ray));
                tint = vec4(color, visibility * (1. - exp(-2.8 * signal)));
                gl_PointSize = (2. + 5. * signal) * ratio;
                #ifdef ORBITAL_POINTS
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
                #else
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(250.*ray,1.);
                #endif
                #include <logdepthbuf_vertex>
            }`,
        fragmentShader: `
            #include <logdepthbuf_pars_fragment>
            varying vec4 tint;
            void main() {
                #include <logdepthbuf_fragment>
                float r = length(gl_PointCoord - .5);
                float psf = .82 * exp(-28. * r*r) + .18 * exp(-11. * r*r);
                gl_FragColor = vec4(tint.rgb, tint.a * psf);
                gl_FragColor = sRGBTransferEOTF(gl_FragColor);
                #include <colorspace_fragment>
            }`,
    });
    const stars = new T.Points(geometry, material);
    stars.frustumCulled = false;
    const byKey = new Map(names.map(item => [item.key, item]));
    const byRegion = new Map(regions.map(item => [item.code, item]));
    function locate(key: string) {
        const star = byKey.get(key);
        if (!star) return byRegion.get(key);
        const direction = star.direction.clone().addScaledVector(star.rate, uniforms.years.value).normalize();
        return { name: star.name, direction, mag: star.mag };
    }
    return { stars, names, regions, uniforms, locate };
}

