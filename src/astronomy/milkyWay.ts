import * as T from "three";
import type { ToScene } from "./starField";
import fullMap from "./maps/gaia-edr3-8000.jpg";
import smallMap from "./maps/gaia-edr3-4000.jpg";

export interface GalaxySettings {
    enabled: boolean;
    longExposure: boolean;
    intensity: number;
}

// The three Galactic axes in ICRS (Hipparcos convention, ERFA icrs2g).
// Apply the same rotation used by the HYG star positions.
export const centreICRS: [number,number,number] = [-.054875560416, -.873437090235, -.483835015549];
export type MilkyWay = ReturnType<typeof createMilkyWay>;

export function createMilkyWay(renderer: T.WebGLRenderer, vector: ToScene, report: (width: number) => void) {
    const centre = vector(centreICRS);
    const north = vector([-.867666149019, -.198076373431, .455983776175]);
    const east = north.clone().cross(centre).normalize();
    const uniforms = {
        galactic: { value: new T.Matrix3().set(...centre.toArray(), ...east.toArray(), ...north.toArray()) },
        panorama: { value: null as T.Texture | null },
        exposure: { value: 0 },
        strength: { value: 0 },
        sun: { value: new T.Vector3() },
        moon: { value: new T.Vector3() },
        moonLight: { value: 0 },
        darkness: { value: 1 },
        up: { value: new T.Vector3() },
    };
    const geometry = new T.PlaneGeometry(2, 2);
    // Draw over the sky colours, before opaque bodies and the HYG points.
    // Only orientation enters the shader. Translation never shifts the panorama.
    const material = new T.ShaderMaterial({
        uniforms, depthTest: false, depthWrite: false,
        blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor,
        vertexShader: `
            varying vec3 direction;
            void main() {
                gl_Position = vec4(position.xy, 0., 1.);
                vec2 focal = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
                direction = transpose(mat3(viewMatrix)) * vec3(position.xy / focal, -1.);
            }`,
        fragmentShader: `
            uniform sampler2D panorama;
            uniform mat3 galactic;
            uniform vec3 sun, moon, up;
            uniform float exposure, strength, darkness, moonLight;
            varying vec3 direction;
            void main() {
                vec3 ray = normalize(direction);
                vec3 g = galactic * ray;
                // Longitude increases to the left. TextureLoader flips the JPEG vertically.
                vec2 uv = vec2(.5 - atan(g.y,g.x) / 6.28318530718,
                              .5 + asin(clamp(g.z,-1.,1.)) / 3.14159265359);
                vec2 dx = dFdx(uv), dy = dFdy(uv);
                // Keep mip selection continuous at the Galactic anticentre.
                dx.x -= floor(dx.x + .5);
                dy.x -= floor(dy.x + .5);
                vec3 map = textureGrad(panorama, uv, dx, dy).rgb;
                float luminance = dot(map, vec3(.2126,.7152,.0722));
                vec3 colour = mix(vec3(luminance), map, mix(.13, .82, exposure));
                float horizon = dot(up,up) < .5 ? 1. : smoothstep(0., .12, dot(ray,up));
                float glare = smoothstep(.025, .48, length(ray - sun));
                float moonFade = 1. - moonLight * (.68 + .3 * exp(-4. * length(ray - moon)));
                float gain = strength * darkness * horizon * glare * moonFade;
                // A display mapping of an already tone-mapped image, not a lux measurement.
                vec3 rgb = colour * gain * mix(.22, .88, exposure);
                gl_FragColor = vec4(rgb, max(rgb.r,max(rgb.g,rgb.b)));
                gl_FragColor = sRGBTransferEOTF(gl_FragColor);
                #include <colorspace_fragment>
            }`,
    });
    let disposed = false;
    const maxWidth = renderer.capabilities.maxTextureSize;
    const loader = new T.TextureLoader();
    function load(full: boolean) {
        const fallback = () => {
            if (disposed) return;
            if (full) load(false);
            else report(-1);
        };
        loader.load(full ? fullMap : smallMap, texture => {
            if (disposed) return texture.dispose();
            texture.wrapS = T.RepeatWrapping;
            // Keep the source display values for the same sRGB palette as dome.ts.
            try {
                renderer.initTexture(texture);
                const gl = renderer.getContext();
                if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error("Gaia texture allocation failed");
            } catch {
                texture.dispose();
                fallback();
                return;
            }
            uniforms.panorama.value = texture;
            report(texture.image.width);
        }, undefined, fallback);
    }
    load(maxWidth >= 8000);
    return {
        centre,
        layer() {
            const mesh = new T.Mesh(geometry, material);
            mesh.frustumCulled = false;
            mesh.renderOrder = -9;
            return mesh;
        },
        configure(settings: GalaxySettings) {
            uniforms.strength.value = settings.enabled ? settings.intensity / 100 : 0;
            uniforms.exposure.value = Number(settings.longExposure);
        },
        light(sun: T.Vector3, up: T.Vector3, darkness = 1, moon?: T.Vector3, moonLight = 0) {
            uniforms.sun.value.copy(sun).normalize();
            uniforms.up.value.copy(up);
            uniforms.darkness.value = darkness;
            if (moon) uniforms.moon.value.copy(moon).normalize();
            uniforms.moonLight.value = moonLight;
            material.visible = !!uniforms.panorama.value && uniforms.strength.value > 0 && darkness > 0;
        },
        dispose() {
            disposed = true;
            uniforms.panorama.value?.dispose();
            geometry.dispose();
            material.dispose();
        },
    };
}
