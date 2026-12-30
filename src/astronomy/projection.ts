import * as T from "three";

export type Projection = "perspective" | "stereographic" | "orthographic";
const rad = T.MathUtils.degToRad;

// Coordinates are in half-screen heights, with +Y up. The same inverse
// mapping drives the GPU, cursor picking and stationary-eye zoom.
export function localRay(cursor: T.Vector2, fov: number, stereo: boolean) {
    const k = Math.tan(rad(fov) / (stereo ? 4 : 2));
    const x = cursor.x * k, y = cursor.y * k;
    return (stereo ? new T.Vector3(2*x, 2*y, x*x+y*y-1) : new T.Vector3(x,y,-1)).normalize();
}

export function focalLength(height: number, fov: number, stereo: boolean) {
    const n = stereo ? 4 : 2;
    return height / (n * Math.tan(rad(fov) / n));
}

// Input is a direction in camera space. Return screen coordinates and the
// local pixel scale per radian. Stereographic views can see past 90°.
export function projectRay(p: T.Vector3, w: number, h: number, focal: number, stereo: boolean) {
    const scale = stereo ? 2 * focal / (p.length() - p.z) : -focal / p.z;
    if (!(scale > 0 && Number.isFinite(scale))) return;
    return { x: w/2 + p.x * scale, y: h/2 - p.y * scale, scale };
}

// Divide the output into tangent-plane views. A single rectilinear image
// cannot cover wide stereo corners, and a full cubemap wastes resolution
// at telescope fields. Reuse one colour/depth buffer for all tiles.
export function createStereoRenderer(renderer: T.WebGLRenderer) {
    const target = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace });
    const eye = new T.PerspectiveCamera();
    const screen = new T.Scene();
    const screenCamera = new T.Camera();
    const uniforms = {
        image: { value: target.texture }, bounds: { value: new T.Vector4() },
        extent: { value: new T.Vector2() }, lens: { value: new T.Vector2() },
        rotation: { value: new T.Matrix3() },
    };
    const material = new T.ShaderMaterial({
        uniforms, depthTest: false, depthWrite: false,
        vertexShader: `
            uniform vec4 bounds;
            uniform vec2 extent;
            varying vec2 q;
            void main() {
                vec2 ndc = bounds.xy + position.xy * bounds.zw;
                gl_Position = vec4(ndc,0.,1.);
                q = ndc * extent;
            }`,
        fragmentShader: `
            uniform sampler2D image;
            uniform mat3 rotation;
            uniform vec2 lens;
            varying vec2 q;
            void main() {
                vec3 v = rotation * vec3(2.*q, dot(q,q) - 1.);
                gl_FragColor = texture2D(image, .5 - .5 * v.xy / (v.z * lens));
                #include <colorspace_fragment>
            }`,
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2,2), material);
    quad.frustumCulled = false;
    screen.add(quad);
    const size = new T.Vector2();
    const basis = new T.Matrix4();
    const v = new T.Vector3();
    function render(scene: T.Scene, camera: T.PerspectiveCamera) {
        camera.updateMatrixWorld();
        const y = Math.tan(rad(camera.fov / 4)), x = y * camera.aspect;
        uniforms.extent.value.set(x,y);
        const nx = Math.ceil(x/.39), ny = Math.ceil(y/.39);
        renderer.getDrawingBufferSize(size);
        const limit = renderer.capabilities.maxTextureSize;
        target.setSize(Math.min(limit,Math.ceil(1.25*size.x/nx)),Math.min(limit,Math.ceil(1.25*size.y/ny)));
        const autoClear = renderer.autoClear;
        eye.near = camera.near;
        eye.far = camera.far;
        eye.layers.mask = camera.layers.mask;
        eye.position.copy(camera.position);
        try {
            renderer.clear();
            for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) {
                const a = (2*i+1)/nx - 1, b = (2*j+1)/ny - 1;
                uniforms.bounds.value.set(a,b,1/nx,1/ny);
                // Shortest rotation from the optical axis to the tile centre.
                const dx = a*x, dy = b*y;
                eye.quaternion.set(dy,-dx,0,1).normalize();
                const rotation = uniforms.rotation.value.setFromMatrix4(
                    basis.makeRotationFromQuaternion(eye.quaternion)).transpose();
                eye.quaternion.premultiply(camera.quaternion);
                // Bound the curved tile edges in the tangent plane.
                let width = 0, height = 0;
                for (let k=0;k<=12;k++) for (let edge=0;edge<4;edge++) {
                    const side = edge%2 ? 1 : -1, t = k/6 - 1;
                    const u = dx + (edge<2 ? side : t)*x/nx, w = dy + (edge<2 ? t : side)*y/ny;
                    v.set(2*u,2*w,u*u+w*w-1).applyMatrix3(rotation);
                    width = Math.max(width, Math.abs(v.x/v.z));
                    height = Math.max(height, Math.abs(v.y/v.z));
                }
                uniforms.lens.value.set(width,height).multiplyScalar(1.02);
                eye.fov = T.MathUtils.radToDeg(2*Math.atan(height*1.02));
                eye.aspect = width/height;
                eye.updateProjectionMatrix();
                renderer.setRenderTarget(target);
                renderer.autoClear = true;
                renderer.render(scene, eye);
                renderer.setRenderTarget(null);
                renderer.autoClear = false;
                renderer.render(screen, screenCamera);
            }
        } finally {
            renderer.autoClear = autoClear;
            renderer.setRenderTarget(null);
        }
    }
    return { render, dispose() { target.dispose(); quad.geometry.dispose(); material.dispose(); } };
}

export type StereoRenderer = ReturnType<typeof createStereoRenderer>;
