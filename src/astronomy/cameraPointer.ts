import * as T from "three";
import { localRay } from "./projection";

const { clamp, degToRad: rad } = T.MathUtils;

export const orbitFov = { min: 10, max: 120, initial: 42 };

// Both coordinates are in half-viewport heights. CSS pixels already account
// for window scaling, letterboxing and devicePixelRatio.
export function cursorAt(canvas: HTMLCanvasElement, event: MouseEvent) {
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = box.top + box.height / 2 - event.clientY;
    return new T.Vector2(x, y).multiplyScalar(2 / Math.max(1, box.height));
}

export function wheelPixels(event: WheelEvent, boostPinch = true) {
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
    return event.deltaY * unit * (boostPinch && event.ctrlKey ? 10 : 1);
}

// Construct the ray directly. Unprojecting at z=1 loses precision for the
// astronomical camera's extreme far/near ratio.
export function pointerRay(cursor: T.Vector2, camera: T.PerspectiveCamera, stereo = false) {
    return localRay(cursor, camera.fov, stereo).applyQuaternion(camera.quaternion);
}

export function fieldZoom(base: number, fov: number, stereo = false) {
    const n = stereo ? 4 : 2;
    return Math.tan(rad(base / n)) / Math.tan(rad(fov / n));
}

type Body = { id: number; mesh: T.Object3D };

// Work in camera-relative coordinates. Subtracting two squared distances
// loses small planets at true scale when viewed from the outer system.
export function pickBody(bodies: Body[], eye: T.Vector3, direction: T.Vector3, tolerance: number, parallel = false) {
    let hit: Body | undefined, point: Body | undefined;
    let gap = Infinity, miss = tolerance;
    const offset = new T.Vector3(), perpendicular = new T.Vector3();
    for (const body of bodies) {
        const { mesh } = body;
        if (!mesh.visible) continue;
        offset.subVectors(mesh.position, eye);
        const along = offset.dot(direction);
        if (along <= 0) continue;
        const r = mesh.scale.x;
        const d = perpendicular.crossVectors(offset, direction).length();
        if (d <= r) {
            const near = along - Math.sqrt(r * r - d * d);
            if (near < gap) {
                gap = near;
                hit = body;
            }
        } else if ((parallel ? d : d / along) < miss) {
            // Allow a few pixels of pointing error for unresolved discs.
            miss = parallel ? d : d / along;
            point = body;
        }
    }
    if (hit) return { body: hit, gap, direction };
    if (point) {
        offset.subVectors(point.mesh.position, eye);
        return { body: point, gap: offset.length() - point.mesh.scale.x, direction: offset.normalize() };
    }
}

// Wheel travel is linear in log clearance, with faster travel across large
// distances. Invert the same curve on zoom out, even across speed changes.
export function stepGap(gap: number, radius: number, logScale: number) {
    const far = Math.log(100);
    const x = Math.log(gap / radius);
    const wheel = (x < 0 ? x / 1.5 : x < far ? x / 3 : far / 3 + (x - far) / 5) + logScale;
    const next = wheel < 0 ? wheel * 1.5 : wheel < far / 3 ? wheel * 3 : far + (wheel - far / 3) * 5;
    return radius * Math.exp(next);
}

// In sky views the eye cannot move. Keep the cursor's world bearing and
// elevation by solving for the new pitch and yaw, without rolling the horizon.
export function zoomDirection(cursor: T.Vector2, pitch: number, oldFov: number, newFov: number, minPitch: number, stereo = false) {
    const before = localRay(cursor, oldFov, stereo);
    const after = localRay(cursor, newFov, stereo);
    const elevation = -before.z * Math.sin(pitch) + before.y * Math.cos(pitch);
    const sine = elevation / Math.max(1e-12, Math.hypot(after.z, after.y));
    let angle = Math.asin(clamp(sine, -1, 1));
    const oldAngle = pitch + Math.atan2(before.y, -before.z);
    if (Math.abs(oldAngle) > Math.PI / 2) angle = Math.sign(oldAngle) * Math.PI - angle;
    const next = clamp(angle - Math.atan2(after.y, -after.z), minPitch, Math.PI / 2);
    const bearing = (p: number, offset: T.Vector3) =>
        Math.atan2(offset.x, -offset.z * Math.cos(p) - offset.y * Math.sin(p));
    return { pitch: next, yawDelta: bearing(pitch, before) - bearing(next, after) };
}
