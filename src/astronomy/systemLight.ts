import * as T from "three";
import { familyOf, ids, specs } from "./systemData";

const inner = 1.16, outer = 2.34;

// Quantities used in the light test stay in km and inertial coordinates,
// even if the orbit display exaggerates distances and diameters.
export function systemMaterial(id: number, map: T.Texture | null, ring: T.Texture) {
    const material = new T.MeshBasicMaterial({ map, color: map ? 0xffffff : specs[id].color });
    const uniforms = {
        toSun: { value: new T.Vector3() },
        pole: { value: new T.Vector3() },
        radiusKm: { value: specs[id].radius },
        ringMap: { value: ring },
        hasRing: { value: false },
        countBodies: { value: 0 },
        blockers: { value: Array.from({ length: 8 }, () => new T.Vector4()) },
    };
    const family = ids.filter(other => other !== id && familyOf(other) === familyOf(id));
    if (id !== 10) material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = "varying vec3 worldN;\n" + shader.vertexShader.replace(
            "#include <begin_vertex>", "#include <begin_vertex>\n worldN = mat3(modelMatrix) * normal;");
        shader.fragmentShader = `
            varying vec3 worldN;
            uniform vec3 toSun, pole;
            uniform float radiusKm;
            uniform int countBodies;
            uniform vec4 blockers[8];
            uniform sampler2D ringMap;
            uniform bool hasRing;
        ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
            vec3 n = normalize(worldN);
            vec3 sunRay = toSun - radiusKm*n;
            vec3 l = normalize(sunRay);
            float source = 695700. / length(sunRay);
            float lightFraction = 1.;
            for (int i=0; i<8; i++) {
                if (i >= countBodies) break;
                vec3 ray = blockers[i].xyz - n*radiusKm;
                if (dot(ray,l) <= 0.) continue;
                float size = blockers[i].w / length(ray);
                float separation = length(cross(normalize(ray),l));
                float depth = min(1., size*size/(source*source));
                lightFraction *= 1. - depth*(1. - smoothstep(abs(size-source), size+source, separation));
            }
            if (hasRing && abs(dot(l,pole)) > 1.e-5) {
                float t = -dot(n,pole)/dot(l,pole);
                float u = (length(n + t*l) - 1.16)/1.18;
                if (t > 0. && u > 0. && u < 1.) lightFraction *= 1. - .92*texture2D(ringMap, vec2(u,.5)).a;
            }
            // Automatic exposure per body to make the outer planets legible.
            outgoingLight *= .034 + 1.38 * lightFraction * max(0.,dot(n,l));
            #include <opaque_fragment>`);
    };
    function update(positions: Map<number,T.Vector3>, axis: T.Vector3, shadows: boolean) {
        const center = positions.get(id)!;
        uniforms.toSun.value.copy(center).negate();
        uniforms.pole.value.copy(axis);
        uniforms.hasRing.value = shadows && id === 6;
        uniforms.countBodies.value = shadows ? family.length : 0;
        if (shadows) family.forEach((other, i) => {
            const rel = positions.get(other)!.clone().sub(center);
            uniforms.blockers.value[i].set(rel.x, rel.y, rel.z, specs[other].radius);
        });
    }
    return { material, update };
}

export function saturnRing(map: T.Texture) {
    const geometry = new T.RingGeometry(inner, outer, 256);
    const pos = geometry.getAttribute("position");
    for (let i=0; i<pos.count; i++) {
        geometry.attributes.uv.setXY(i,(Math.hypot(pos.getX(i),pos.getY(i))-inner)/(outer-inner),.5);
    }
    geometry.rotateX(-Math.PI/2);
    const material = new T.MeshBasicMaterial({ map, transparent: true, side: T.DoubleSide, depthWrite: false });
    const sunlight = { value: new T.Vector3() };
    material.onBeforeCompile = shader => {
        shader.uniforms.sunlight = sunlight;
        shader.vertexShader = "varying vec3 plane;\n" + shader.vertexShader.replace(
            "#include <begin_vertex>", "#include <begin_vertex>\n plane = position;");
        shader.fragmentShader = "varying vec3 plane; uniform vec3 sunlight;\n" + shader.fragmentShader.replace(
            "#include <opaque_fragment>", `
                float side = length(cross(plane,sunlight));
                float shadow = dot(plane,sunlight) < 0. ? smoothstep(.99,1.01,side) : 1.;
                outgoingLight *= .12 + 1.85*shadow;
                #include <opaque_fragment>`);
    };
    return { mesh: new T.Mesh(geometry,material), sunlight };
}

