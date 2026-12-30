import * as T from "three";

// Display colours in sRGB. These gradients do not affect the ephemeris or lux.
const palette = `
    uniform vec3 zenith, solar, lunar;
    uniform float sunlight, twilight, moonlight, solarRadius;
    vec3 skyColor(vec3 ray) {
        float h = max(0., dot(ray, zenith));
        float haze = exp(-4.0 * h);
        float d = length(ray - solar);
        vec3 night = mix(vec3(.017,.032,.086), vec3(.17,.23,.34), haze);
        night += moonlight * vec3(.32,.40,.49) / (1. + 38. * length(ray - lunar));
        vec3 day = mix(vec3(.075,.34,.67), vec3(.76,.88,.96), exp(-2.3*h));
        vec3 dusk = mix(vec3(.06,.10,.29), vec3(.83,.47,.39), haze);
        dusk += vec3(.52,.31,.03) * exp(-2.8*d);
        vec3 rgb = mix(mix(night,dusk,twilight),day,sunlight);
        float glare = .38 / (1. + 7.*d) + .45 * exp(-45.*d);
        return rgb + vec3(1.,.95,.76) * glare * twilight;
    }
`;

export function createDome(source: T.Mesh<T.SphereGeometry, T.MeshLambertMaterial>) {
    const uniforms = {
        zenith: { value: new T.Vector3() },
        solar: { value: new T.Vector3() },
        lunar: { value: new T.Vector3() },
        solarRadius: { value: 0 },
        sunlight: { value: 0 },
        twilight: { value: 0 },
        moonlight: { value: 0 },
    };
    const dome = new T.Mesh(new T.SphereGeometry(400, 48, 32), new T.ShaderMaterial({
        side: T.BackSide,
        depthTest: false,
        depthWrite: false,
        uniforms,
        vertexShader: `
            varying vec3 direction;
            void main() {
                direction = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }`,
        fragmentShader: palette + `
            varying vec3 direction;
            void main() {
                vec3 ray = normalize(direction);
                float h = dot(ray, zenith);
                float d = length(ray - solar);
                float pixel = max(fwidth(d), 1e-6);
                float disc = 1. - smoothstep(solarRadius-pixel*.5, solarRadius+pixel*.5, d);
                vec3 rgb = mix(skyColor(ray),vec3(1.,1.,.95),disc);
                vec3 ground = mix(vec3(.02,.04,.07),vec3(.11,.23,.27),sunlight);
                ground *= .5 + .5 * exp(-7. * abs(h));
                float edge = max(fwidth(h), 1e-6);
                rgb = mix(ground, rgb, smoothstep(-edge,edge,h));
                gl_FragColor = vec4(rgb,1.);
                gl_FragColor = sRGBTransferEOTF(gl_FragColor);
                #include <colorspace_fragment>
            }`,
    }));
    dome.renderOrder = -10;
    // Share the Moon's map, normal-based phase and eclipse profile with the
    // orbital view. Only the local view masks the limb against the horizon.
    const material = source.material.clone();
    material.onBeforeCompile = (shader, renderer) => {
        source.material.onBeforeCompile(shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = palette + shader.fragmentShader.replace(
            "#include <opaque_fragment>", `
            vec3 ray = normalize(transpose(mat3(viewMatrix)) * -vViewPosition);
            if (dot(ray,zenith) < 0.) discard;
            vec3 background = skyColor(ray);
            float air = smoothstep(.02,.20,length(ray-solar)) * twilight;
            outgoingLight = outgoingLight * (1.55 - air) + air * pow(background,vec3(2.2));
            #include <opaque_fragment>`);
    };
    const moon = new T.Mesh(source.geometry, material);
    return { dome, moon, uniforms };
}

