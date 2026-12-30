import * as T from "three";
import type { Display, Snapshot } from "./scene";
import type { ToScene } from "./starField";

// One material pair is used for Earth and Moon at every orbital scale.
// The observer's sky reuses the Moon shader and the same eclipse uniforms.
export function createEarthLighting(
    scene: T.Scene, sphere: T.SphereGeometry, earthMap: T.Texture, moonMap: T.Texture, vector: ToScene,
) {
    const earth = new T.Mesh(
        sphere,
        new T.MeshPhongMaterial({
            map: earthMap,
            shininess: 9,
            specular: 0x243f56,
        }),
    );
    const moon = new T.Mesh(
        sphere,
        new T.MeshLambertMaterial({ map: moonMap }),
    );
    const light = new T.DirectionalLight(0xffffff, Math.PI);
    const ambient = new T.AmbientLight(0xabcaff, 0.34);
    // All geometry below uses real km. View-space normals never use the
    // exaggerated body radii or compressed scene coordinates.
    const lighting = {
        earthToMoon: { value: new T.Vector3() },
        moonToSun: { value: new T.Vector3() },
        sunDirection: { value: light.position },
        phaseAngle: { value: 0 },
        phaseCurve: { value: new Float32Array(17) },
        exposureMode: { value: 0 },
        moonEnabled: { value: true },
        solarShadows: { value: true },
        sunKm: { value: 0 },
    };
    earth.material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, lighting);
        shader.fragmentShader =
            `
      uniform vec3 earthToMoon, moonToSun, sunDirection;
      uniform float phaseAngle, phaseCurve[17];
      uniform int exposureMode;
      uniform bool moonEnabled, solarShadows;
      uniform float sunKm;
      // Fraction of the solar disc obscured by the Moon as seen at this
      // surface point. Angular radii are small enough for planar overlap.
      float coveredSun(float r, float m, float d) {
        if (d >= r+m) return 0.0;
        if (d <= abs(r-m)) return min(1., (m*m)/(r*r));
        float a = acos(clamp((d*d+r*r-m*m)/(2.*d*r),-1.,1.));
        float b = acos(clamp((d*d+m*m-r*r)/(2.*d*m),-1.,1.));
        return clamp((r*r*a + m*m*b - r*d*sin(a))/(3.14159265*r*r),0.,1.);
      }
    ` +
            shader.fragmentShader.replace(
                "#include <opaque_fragment>",
                `
      vec3 ground = transpose(mat3(viewMatrix)) * normal;
      vec3 ray = earthToMoon - ground * 6371.0;
      vec3 direction = normalize(ray);
      float incidence = max(dot(ground, direction), 0.0);
      float phase = degrees(atan(length(cross(direction, moonToSun)), dot(-direction, moonToSun)));
      float indexF = clamp((phase - phaseAngle) * 8.0 + 8.0, 0.0, 16.0);
      int idx = min(15, int(indexF));
      float baseLux = mix(phaseCurve[idx], phaseCurve[idx+1], indexF - float(idx));
      float lux = baseLux * incidence * dot(earthToMoon, earthToMoon) / dot(ray, ray);
      if (solarShadows && incidence > 0. && dot(ground,sunDirection) > 0.) {
        vec3 solar = sunDirection*sunKm - ground*6371.;
        vec3 axis = normalize(solar);
        float d = atan(length(cross(direction,axis)),dot(direction,axis));
        float occlusion = coveredSun(asin(695700./length(solar)),asin(1737.4/length(ray)),d);
        outgoingLight -= (reflectedLight.directDiffuse + reflectedLight.directSpecular)*occlusion;
      }
      if (exposureMode == 2) {
        // Logarithmic scale from 0.0001 to 1 lx, black below the horizon.
        float t = clamp(log(max(lux, 0.0001)) / log(10.0) + 4.0, 0.0, 4.0);
        vec3 ramp = mix(vec3(0.004,0.009,0.03), vec3(0.02,0.08,0.30), min(t,1.0));
        ramp = mix(ramp, vec3(0.0,0.42,0.46), clamp(t-1.0,0.0,1.0));
        ramp = mix(ramp, vec3(0.95,0.57,0.09), clamp(t-2.0,0.0,1.0));
        ramp = mix(ramp, vec3(1.0,0.96,0.74), clamp(t-3.0,0.0,1.0));
        // Trace edges of the oceans from the same day map. Keep interiors
        // on the quantitative colour scale even when the Sun is above them.
        vec3 rgb = diffuseColor.rgb;
        float water = smoothstep(0.02, 0.06, rgb.b - max(rgb.g, rgb.r));
        float coast = smoothstep(0.15, 0.85, fwidth(water));
        outgoingLight = lux > 0.0 ? ramp : vec3(0.001,0.003,0.009);
        outgoingLight = mix(outgoingLight, t > 2.5 ? vec3(0.025,0.06,0.1) : vec3(0.4,0.62,0.64), 0.68 * coast);
      } else if (moonEnabled) {
        // Unit sunlight represents 127500 lux. Only the optional display
        // enhancement is faded out on the dayside.
        outgoingLight += diffuseColor.rgb * lux / 127500.0;
        if (exposureMode == 1) {
          float night = smoothstep(0.0, 0.12, -dot(ground, sunDirection));
          vec3 tint = diffuseColor.rgb * vec3(0.17,0.23,0.32) + vec3(0.009,0.016,0.026);
          outgoingLight += tint * night * lux / 0.32;
        }
      }
      #include <opaque_fragment>
    `,
            );
    };
    const eclipse = {
        sunDirection: lighting.sunDirection,
        shadowOffset: { value: new T.Vector3() },
        shadowBounds: { value: new T.Vector2() },
        shadowProfile: { value: new Float32Array(33) },
        shadowMode: { value: 0 },
        moonToSun: lighting.moonToSun,
        lunarSolarScale: { value: 1 },
    };
    moon.material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, eclipse);
        shader.fragmentShader = `
          uniform vec3 sunDirection, shadowOffset, moonToSun;
          uniform vec2 shadowBounds;
          uniform float shadowProfile[33], lunarSolarScale;
          uniform int shadowMode;
        ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
          vec3 n = transpose(mat3(viewMatrix)) * normal;
          // Diffuse lunar surface, with the solar disc occulted by Earth.
          float visible = 1.0;
          if (shadowMode == 2) visible = 0.0;
          if (shadowMode == 1) {
            vec3 offset = shadowOffset + 1737.4 * (n - dot(n, sunDirection) * sunDirection);
            float f = 32.0 * clamp((length(offset) - shadowBounds.x) /
                        (shadowBounds.y - shadowBounds.x), 0.0, 1.0);
            int i = min(31, int(f));
            visible = mix(shadowProfile[i], shadowProfile[i+1], f - float(i));
          }
          outgoingLight = visible * (reflectedLight.indirectDiffuse +
              diffuseColor.rgb * max(dot(n, moonToSun), 0.0) * lunarSolarScale);
          #include <opaque_fragment>
        `);
    };

    scene.add(light, light.target, ambient);
    function update(s: Snapshot, display: Display) {
        const radial = vector(s.earth.position).sub(vector(s.sun.position));
        const lunar = vector(s.moon.position).sub(vector(s.earth.position));
        // The light follows the real Sun direction even when lunar distance is magnified.
        light.position.copy(radial).normalize().negate();
        const { shadow } = s.lighting;
        const earthView = display.solar.target === 3 || display.solar.target === 301;
        const exposure = earthView ? display.exposure : "enhanced";
        const enhanced = exposure === "enhanced";
        lighting.sunKm.value = radial.length();
        lighting.solarShadows.value = display.solar.shadows;
        ambient.intensity = enhanced ? 0.34 : 0;
        light.intensity = Math.PI * s.lighting.solar_lux / 127500;
        lighting.earthToMoon.value.copy(lunar);
        lighting.moonToSun.value.copy(radial).add(lunar).normalize().negate();
        lighting.phaseAngle.value = s.lighting.phase_deg;
        lighting.phaseCurve.value.set(s.lighting.phase_lux);
        lighting.moonEnabled.value = display.moonlight;
        lighting.exposureMode.value = enhanced ? 1 : exposure === "map" ? 2 : 0;
        eclipse.shadowMode.value = !display.solar.shadows || shadow.kind === "none" ? 0 : shadow.kind === "total" ? 2 : 1;
        eclipse.shadowOffset.value.copy(vector(shadow.offset));
        eclipse.shadowBounds.value.set(shadow.umbra, shadow.penumbra);
        eclipse.lunarSolarScale.value = (149597870.7 / s.sun_moon) ** 2;
        if (shadow.profile.length) {
            for (let i = 0; i <= 32; i++) eclipse.shadowProfile.value[i] = shadow.profile[i * 4];
        }

    }
    return { earth, moon, update };
}

