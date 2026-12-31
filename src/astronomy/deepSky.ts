import * as T from "three";
import { focalLength, projectRay } from "./projection";
import { blocker, type Disc, type Occupied } from "./spaceSky";
import type { ToScene } from "./starField";
import m31 from "./maps/dss-M31.jpg";
import m33 from "./maps/dss-M33.jpg";
import m42 from "./maps/dss-M42.jpg";
import m45 from "./maps/dss-M45.jpg";
import lmc from "./maps/dss-LMC.jpg";
import smc from "./maps/dss-SMC.jpg";

// ICRS centre and DSS2 TAN cutout width in degrees. The visible extent
// (major/minor axes) and integrated magnitude describe the object, not its image.
export const deepCatalog = [
    { code: "M31", name: "Thiên hà Tiên Nữ", alias: "Andromeda NGC 224", ra: 10.6847, dec: 41.269, mag: 3.44, major: 3.167, minor: 1, field: 4, image: m31 },
    { code: "M33", name: "Thiên hà Tam Giác", alias: "Triangulum NGC 598", ra: 23.4621, dec: 30.66, mag: 5.72, major: 1.18, minor: .695, field: 1.65, image: m33 },
    { code: "M42", name: "Tinh vân Lạp Hộ", alias: "Orion NGC 1976", ra: 83.8221, dec: -5.3911, mag: 4, major: 65/60, minor: 1, field: 1.65, image: m42 },
    { code: "M45", name: "Cụm sao Thất Nữ", alias: "Pleiades Tua Rua", ra: 56.75, dec: 24.1167, mag: 1.6, major: 110/60, minor: 110/60, field: 2.8, image: m45 },
    { code: "LMC", name: "Đám Mây Magellan Lớn", alias: "Large Magellanic Cloud", ra: 80.894, dec: -69.756, mag: .13, major: 10.75, minor: 9.17, field: 14, image: lmc },
    { code: "SMC", name: "Đám Mây Magellan Nhỏ", alias: "Small Magellanic Cloud NGC 292", ra: 13.187, dec: -72.829, mag: 2.7, major: 5+20/60, minor: 3+5/60, field: 8, image: smc },
] as const;
export type DeepObject = typeof deepCatalog[number];
export type DeepCode = DeepObject["code"];
const rad = T.MathUtils.degToRad;

export function createDeepSky(vector: ToScene, focus: (code: DeepCode) => void) {
    const geometry = new T.PlaneGeometry(2, 2);
    const loader = new T.TextureLoader();
    const up = new T.Vector3();
    const northPole = vector([0, 0, 1]);
    const targets = deepCatalog.map(item => {
        const a = rad(item.ra), d = rad(item.dec);
        const direction = vector([Math.cos(a)*Math.cos(d), Math.sin(a)*Math.cos(d), Math.sin(d)]);
        const north = northPole.clone().projectOnPlane(direction).normalize();
        const right = direction.clone().cross(north);
        const frame = new T.Matrix4().makeBasis(right, north, direction.clone().negate());
        const map = loader.load(item.image);
        // Mean flux per square degree, compressed for the display. The Pleiades
        // stars already contribute direct light through the separate HYG layer.
        const flux = 10 ** (-.4 * item.mag) / (Math.PI * item.major * item.minor / 4);
        const visual = item.code === "M45" ? .055 : T.MathUtils.clamp(.37 * (flux / .02) ** .48, .08, .54);
        const material = new T.ShaderMaterial({
            uniforms: { map: { value: map }, up: { value: up }, gain: { value: 0 }, zoom: { value: 0 } },
            depthWrite: false, depthTest: false,
            blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor,
            vertexShader: `
                varying vec2 coord;
                varying vec3 ray;
                void main() {
                    coord = uv;
                    ray = (modelMatrix * vec4(position, 1.)).xyz;
                    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * ray, 1.);
                    gl_Position.z = 0.;
                }`,
            fragmentShader: `
                varying vec2 coord;
                varying vec3 ray;
                uniform sampler2D map;
                uniform vec3 up;
                uniform float gain, zoom;
                void main() {
                    float horizon = dot(up,up) < .5 ? 1. : smoothstep(0., .055, dot(normalize(ray),up));
                    float rim = 1. - smoothstep(.30, .49, length(coord - .5));
                    vec3 rgb = max(texture2D(map,coord).rgb - .046, vec3(0.));
                    float value = dot(rgb, vec3(.2126,.7152,.0722));
                    rgb = mix(vec3(value), rgb, .16 + .72 * zoom) * gain * horizon * rim;
                    gl_FragColor = vec4(rgb, max(rgb.r,max(rgb.g,rgb.b)));
                    gl_FragColor = sRGBTransferEOTF(gl_FragColor);
                    #include <colorspace_fragment>
                }`,
        });
        const mesh = new T.Mesh(geometry, material);
        mesh.position.copy(direction);
        mesh.quaternion.setFromRotationMatrix(frame);
        mesh.scale.setScalar(Math.tan(rad(item.field / 2)));
        mesh.frustumCulled = false;
        mesh.renderOrder = -8;
        return { ...item, direction, visual, material, mesh, map };
    });

    return {
        find: (code: string) => targets.find(t => t.code === code),
        layer(scene: T.Scene, overlay: HTMLElement) {
            const labels = targets.map(item => {
                const mesh = item.mesh.clone();
                scene.add(mesh);
                const tag = document.createElement("span");
                tag.className = "deep-name";
                tag.textContent = item.code + " · " + item.name;
                tag.hidden = true;
                overlay.append(tag);
                return { item, tag, mesh };
            });
            return {
                focusAt(ray: T.Vector3, tolerance: number) {
                    const match = labels.find(({ item, mesh }) =>
                        mesh.visible && item.direction.dot(up) >= 0 && item.material.uniforms.gain.value > .025
                        && ray.angleTo(item.direction) < Math.max(tolerance, rad(item.major / 2)));
                    if (match) focus(match.item.code);
                },
                prepare(enabled: boolean, fov: number, zenith: T.Vector3, sun: T.Vector3, darkness = 1, moonLight = 0) {
                    up.copy(zenith);
                    const sunlight = sun.clone().normalize();
                    for (const { item, mesh } of labels) {
                        const zoom = 1 - T.MathUtils.smoothstep(fov / item.field, 1.4, 7);
                        const glare = T.MathUtils.smoothstep(sunlight.distanceTo(item.direction), .025, .36);
                        const contrast = darkness * glare * (1 - .7 * moonLight);
                        mesh.visible = enabled && contrast > .001;
                        item.material.uniforms.gain.value = contrast * T.MathUtils.lerp(item.visual, .94, zoom);
                        item.material.uniforms.zoom.value = zoom;
                    }
                },
                drawLabels(camera: T.PerspectiveCamera, width: number, height: number,
                    occupied: Occupied[], top: number, discs: Disc[], stereo: boolean, names: boolean) {
                    const focal = focalLength(height, camera.fov, stereo);
                    const inverse = camera.quaternion.clone().invert();
                    for (const { item, mesh, tag } of labels) {
                        const p = item.direction.clone().applyQuaternion(inverse);
                        let visible = false;
                        const point = projectRay(p, width, height, focal, stereo);
                        if (names && mesh.visible && point && item.direction.dot(up) >= 0
                            && item.material.uniforms.gain.value > .025 && !blocker(discs, item.direction)) {
                            const {x,y} = point;
                            const offset = Math.max(17, Math.min(height*.32, point.scale*Math.tan(rad(item.major/2)) + 12));
                            const half = 100;
                            for (const b of [y+offset, y-offset]) {
                                if (x < half || x > width-half || b < top || b > height-70
                                    || occupied.some(([u,v,r]) => Math.abs(u-x)<half+r && Math.abs(v-b)<23)) continue;
                                tag.style.left = x+"px";
                                tag.style.top = b-8+"px";
                                occupied.push([x,b,half]);
                                visible = true;
                                break;
                            }
                        }
                        if (tag.hidden === visible) tag.hidden = !visible;
                    }
                },
            };
        },
        dispose() {
            geometry.dispose();
            for (const t of targets) { t.map.dispose(); t.material.dispose(); }
        },
    };
}
export type DeepSky = ReturnType<typeof createDeepSky>;
