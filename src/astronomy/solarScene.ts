import * as T from "three";
import { focalLength, projectRay, type StereoRenderer } from "./projection";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { cursorAt, fieldZoom, orbitFov, pickBody, pointerRay, stepGap, wheelPixels, zoomDirection } from "./cameraPointer";
import type { Display, Snapshot } from "./scene";
import { createStarField, type ToScene } from "./starField";
import { AU, familyOf, ids, isEarthSky, orientation, parentOf, specs, trioIds, type SolarOptions, type SolarPath } from "./systemData";
import { saturnRing, systemMaterial } from "./systemLight";
import { createEarthLighting } from "./earthLight";
import type { MilkyWay } from "./milkyWay";
import type { DeepSky } from "./deepSky";
import { blocker, orbitalPoints, planetMagnitude, skyLabels, type Disc, type Occupied } from "./spaceSky";
import ringMap from "./maps/saturn_ring_alpha.png";

const Y = new T.Vector3(0,1,0);
const rad = T.MathUtils.degToRad;
const physicalScale = 1e-6;

export function createSolarScene(host: HTMLElement, renderer: T.WebGLRenderer, vector: ToScene,
    select: (id:number) => void, fail: (message:string) => void, galaxy: MilkyWay, deep: DeepSky, stereoRenderer: StereoRenderer) {
    const scene = new T.Scene();
    scene.add(galaxy.layer());
    const camera = new T.PerspectiveCamera(orbitFov.initial, 1, 1e-8, 2e9);
    // Gaze zoom is a multiplier of its own fixed field, independent of the
    // orbital lens. Scaling a 120° field by 2.2 would invert the projection.
    const gazeFov = 42;
    const eye = camera.clone();
    const parallel = new T.OrthographicCamera();
    let ortho = false, stereo = false, orthoZoom = 1;
    const controls = new OrbitControls(camera,renderer.domElement);
    controls.enableDamping = true;
    // A separate orbit about a unit sphere controls direction without moving the eye.
    const gaze = camera.clone();
    const turn = new OrbitControls(gaze, renderer.domElement);
    turn.enabled = false;
    turn.enableDamping = true;
    turn.enablePan = false;
    turn.minDistance = .02;
    turn.maxDistance = 2.2;
    const loader = new T.TextureLoader();
    const textures: T.Texture[] = [];
    function texture(url:string) {
        const t = loader.load(url, undefined, undefined, () => fail("Không tải được bản đồ Hệ Mặt Trời."));
        t.colorSpace = T.SRGBColorSpace;
        textures.push(t);
        return t;
    }
    const overlay = document.createElement("div");
    host.append(overlay);
    const deepLayer = deep.layer(scene, overlay);
    // The star background is directional even when nearby geometry uses
    // parallel rays. Layer 1 can be drawn separately behind the planets.
    for (const child of scene.children) child.layers.set(1);
    camera.layers.enable(1);
    eye.layers.enable(1);
    const compass = document.createElement("span");
    compass.className = "surface-compass";
    overlay.append(compass);
    const ringTexture = texture(ringMap);
    const ring = saturnRing(ringTexture);
    scene.add(ring.mesh);
    const sphere = new T.SphereGeometry(1,96,64);
    const earthLight = createEarthLighting(scene, sphere, texture(specs[3].map!), texture(specs[301].map!), vector);
    const objects = ids.map(id => {
        const spec = specs[id];
        const light = id === 3 || id === 301 ? undefined :
            systemMaterial(id, spec.map ? texture(spec.map) : null, ringTexture);
        const mesh = id === 3 ? earthLight.earth : id === 301 ? earthLight.moon : new T.Mesh(sphere,light!.material);
        const label = document.createElement("button");
        label.className = "solar-name";
        label.textContent = spec.name;
        label.setAttribute("aria-label", "Xem " + spec.name);
        label.dataset.id = String(id);
        label.style.setProperty("--dot","#"+spec.color.toString(16).padStart(6,"0"));
        label.onclick = () => select(id);
        const pointer = document.createElement("i");
        pointer.className = "solar-pointer";
        overlay.append(pointer,label);
        scene.add(mesh);
        return {id,mesh,label,light,pointer};
    });
    const skyUp = new T.Vector3();
    const field = createStarField(vector, skyUp,renderer.getPixelRatio());
    // Even from a small, magnified satellite, the outer planets can be
    // hundreds of millions of local scene units away.
    field.stars.scale.setScalar(4e6);
    field.stars.layers.set(1);
    const distant = orbitalPoints(field);
    const drawNames = skyLabels(overlay, field);
    scene.add(distant.points);
    field.uniforms.limit.value = 5.8;
    const ground = new T.Mesh(new T.SphereGeometry(1,96,48,0,Math.PI*2,Math.PI/2,Math.PI/2),
        new T.MeshBasicMaterial({ color:0x122234, side:T.BackSide }));
    ground.scale.setScalar(1e-6);
    const axes = new T.AxesHelper(1);
    const lines = new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xffce7c,transparent:true,opacity:.58}));
    scene.add(field.stars, ground, axes, lines);
    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = glowCanvas.height = 512;
    const context = glowCanvas.getContext("2d")!;
    context.scale(4,4);
    const halo = context.createRadialGradient(64,64,0,64,64,64);
    halo.addColorStop(0,"#fffddaff");
    halo.addColorStop(.22,"#ffba6366");
    halo.addColorStop(.5,"#ff99451c");
    halo.addColorStop(1,"#ff884400");
    context.fillStyle = halo;
    context.fillRect(0,0,128,128);
    const glowMap = new T.CanvasTexture(glowCanvas);
    textures.push(glowMap);
    // A sprite would turn to face each tile camera separately and create
    // visible seams in the halo. Share one world-space plane across tiles.
    const glow = new T.Mesh(new T.PlaneGeometry(1,1), new T.MeshBasicMaterial({
        map: glowMap, blending: T.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    scene.add(glow);
    const paths = new Map<number,T.Line<T.BufferGeometry,T.LineBasicMaterial>>();
    let lastPaths: SolarPath[] = [];
    const inertial = new Map<number,T.Vector3>();
    const visual = new Map<number,T.Vector3>();
    const frame = new T.Quaternion();
    const surfaceNormal = new T.Vector3();
    let state: Display;
    let previous = "";
    let pathKey = "";
    let surface = false;
    let trio = false;
    let target = 0;
    let group = 0;
    let lastSnapshot: Snapshot;
    function relative(id:number, position:T.Vector3) {
        if (surface || state.physical) return position.multiplyScalar(physicalScale);
        if (id === 301) return position.multiplyScalar(4 / 384400);
        if (trio && id === 3) return position.multiplyScalar(15 / AU);
        const distance = position.length();
        if (id < 100) return position.setLength(16.5*Math.log1p(7*distance/AU));
        const ratio = distance/specs[parentOf(id)].radius;
        return position.setLength(3.1 + 4.2*Math.log(ratio/2));
    }
    function radius(id:number) {
        const r = specs[id].radius;
        if (surface || state.physical) return r*physicalScale;
        if (trio) return id === 301 ? .36 : id === 10 ? 1.9 : 1;
        if (id === 10) return 2.65;
        if (id > 100) return .09 + .18*Math.sqrt(r/2632);
        return .56 + .45*Math.log1p(r/3500);
    }
    function inGroup(id: number) {
        return trio ? trioIds.includes(id) : !target || familyOf(id) === group;
    }
    function showOrbit(id: number) {
        if (trio) return id === 3 || id === 301;
        return id !== 10 && (id < 10 || parentOf(id) === group);
    }
    function buildPaths() {
        if (!state || overlay.hidden || surface || !state.paths) return;
        const key = [trio, state.physical, group].join("/");
        if (pathKey === key) return;
        pathKey = key;
        for (const {id,points} of lastPaths) {
            if (!showOrbit(id)) continue;
            let curve = paths.get(id);
            if (!curve) {
                curve = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({
                    color:specs[id].color, transparent:true, opacity:.45, depthWrite:false,
                }));
                scene.add(curve);
                paths.set(id,curve);
            }
            curve.geometry.setFromPoints(points.map(p => relative(id, vector(p))));
            curve.geometry.computeBoundingSphere();
        }
    }
    // Keep any manual camera offset as the night side or lunar near side turns.
    const tracked = new T.Vector3();
    let orbitZoom = 1;
    let anchor = 0;
    const anchorPosition = new T.Vector3();
    function trackingDirection() {
        if (state.solar.mode === "night" || state.solar.mode === "alignment")
            return inertial.get(3)!.clone().normalize();
        if (target === 301 && !surface)
            return inertial.get(3)!.clone().sub(inertial.get(301)!).normalize();
        return null;
    }
    function resetView() {
        aimed = "";
        anchor = 0;
        orbitZoom = 1;
        orthoZoom = 1;
        // Consume residual rotation and pan before positioning the new camera.
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = state.inertia;
        controls.target.set(0,0,0);
        controls.minPolarAngle = surface ? Math.PI/2 : 0;
        controls.maxPolarAngle = Math.PI;
        controls.enablePan = !surface;
        const aspect = host.clientWidth / Math.max(1,host.clientHeight);
        const family = state.solar.mode === "family";
        const primary = target || 10;
        const scale = radius(primary);
        if (surface) {
            const visible = [parentOf(target),10,...ids.filter(id => parentOf(id) === target)]
                .map(id => visual.get(id)!.clone().normalize().applyQuaternion(frame.clone().invert()))
                .find(v => v.y > .03);
            const dir = visible ?? new T.Vector3(0,.32,-1).normalize();
            const pitch = Math.asin(dir.y);
            dir.y=0;
            dir.normalize().multiplyScalar(Math.cos(Math.max(.31,pitch)));
            dir.y=Math.sin(Math.max(.31,pitch));
            camera.position.copy(dir).negate();
            controls.minDistance=.015;
            controls.maxDistance=1.5;
        } else {
            let extent = Math.max(...objects.filter(o => o.mesh.visible && inGroup(o.id)).map(o => o.mesh.position.length()+radius(o.id)));
            if (target && !family) extent = scale*(target === 6 ? 2.55 : 1.32);
            if (state.solar.mode === "alignment") {
                controls.target.copy(visual.get(10)!).multiplyScalar(.5);
                extent = controls.target.length() + Math.max(radius(10), radius(301) + visual.get(301)!.length());
            }
            const distance = extent * (target ? 3.12 : 3.08) / Math.min(aspect,1);
            // The pivot can move from the Sun to a tiny moon in one gesture.
            // Surface clearance, not the original target, bounds the approach.
            controls.minDistance = camera.near * 2;
            controls.maxDistance = Math.max(5*distance,scale*500);
            if (!trio) {
                const systemExtent = Math.max(...objects.filter(o => o.id <= 10)
                    .map(o => o.mesh.position.length() + radius(o.id)));
                controls.maxDistance = Math.max(controls.maxDistance, 4*systemExtent / Math.min(aspect,1));
            }
            if (!target) camera.position.set(.62,1,.78);
            else {
                const light = inertial.get(primary)!.clone().negate().normalize();
                if (primary === 10) light.set(0,.1,1);
                const axis = Y.clone().applyQuaternion(objects.find(o => o.id===primary)!.mesh.quaternion);
                camera.position.copy(light).applyAxisAngle(axis,-.55);
                if (family || primary === 6) {
                    const inclination = family ? .77 : .38;
                    camera.position.addScaledVector(axis,-camera.position.dot(axis)).normalize()
                        .multiplyScalar(Math.cos(inclination)).addScaledVector(axis,Math.sin(inclination));
                }
            }
            const direction = trackingDirection();
            if (direction) {
                camera.position.copy(direction);
                if (state.solar.mode === "night") camera.position.addScaledVector(Y,.52);
                if (state.solar.mode === "alignment") camera.position.cross(Y).addScaledVector(Y,1.2);
            }
            camera.position.setLength(distance).add(controls.target);
        }
        controls.update();
    }
    let aimed = "";
    // The two orbital views share the renderer and textures, but not their camera.
    let currentView: SolarOptions["view"] | undefined;
    function saveCamera() {
        return {
            key: previous, position: camera.position.clone(), pivot: controls.target.clone(),
            gaze: gaze.position.clone(), aimed, tracked: tracked.clone(),
            orbitZoom, orthoZoom, anchor, anchorPosition: anchorPosition.clone(),
        };
    }
    const cameras = new Map<SolarOptions["view"], ReturnType<typeof saveCamera>>();
    function aim(value: string) {
        const dso = deep.find(value);
        const body = visual.get(Number(value));
        const fixed = dso?.direction ?? (value === "galaxy" ? galaxy.centre : field.locate(value)?.direction);
        if (surface && (fixed || body)) {
            const ray = fixed ?? body!;
            if (ray.dot(surfaceNormal) < 0) return false;
            controls.enableDamping = false;
            controls.update();
            controls.enableDamping = state.inertia;
            aimed = value;
            const zoom = dso ? dso.field * 1.4 / 70 : body ? camera.position.length() : 1;
            camera.position.copy(ray).applyQuaternion(frame.clone().invert()).negate()
                .setLength(zoom);
            controls.update();
            return true;
        }
        if (!turn.enabled) return;
        const direction = fixed ?? (value && body
            ? body.clone().sub(camera.position) : camera.getWorldDirection(new T.Vector3()));
        aimed = value;
        turn.enableDamping = false;
        turn.update();
        turn.enableDamping = state.inertia;
        gaze.position.copy(direction).normalize().negate();
        if (dso) gaze.position.setLength(dso.field * 1.4 / gazeFov);
        turn.update();
    }
    function releaseAim() {
        aimed = "";
    }
    const canvas = renderer.domElement;
    function pick(cursor: T.Vector2, active: T.PerspectiveCamera) {
        const direction = pointerRay(cursor, active, stereo);
        const tolerance = 6 / focalLength(canvas.clientHeight,active.fov,stereo);
        if (ortho) {
            const origin = new T.Vector3(cursor.x, cursor.y, 0).multiplyScalar(parallel.top)
                .applyQuaternion(parallel.quaternion).add(parallel.position);
            const forward = parallel.getWorldDirection(new T.Vector3());
            const hit = pickBody(objects,origin,forward,12*parallel.top/canvas.clientHeight,true);
            return {direction,tolerance,hit};
        }
        return { direction, tolerance, hit: pickBody(objects, active.position, direction, tolerance) };
    }
    function zoomParallel(cursor: T.Vector2, logScale: number) {
        const before = orthoZoom;
        orthoZoom = T.MathUtils.clamp(before * Math.exp(-logScale * 2), .01, 1e9);
        const shift = (1/before - 1/orthoZoom) * controls.getDistance() * Math.tan(rad(camera.fov/2));
        const offset = new T.Vector3(cursor.x,cursor.y,0).applyQuaternion(camera.quaternion).multiplyScalar(shift);
        camera.position.add(offset);
        controls.target.add(offset);
    }
    function dolly(cursor: T.Vector2, logScale: number) {
        const { direction, hit } = pick(cursor, camera);
        const ray = hit?.direction ?? direction;
        const forward = camera.getWorldDirection(new T.Vector3());
        // The extreme corners of wide stereographic views can point behind
        // the eye. Use positive pivot depth there without reversing the ray.
        const cosine = Math.max(.1, forward.dot(ray));
        const gap = hit ? hit.gap : controls.getDistance() / cosine;
        if (gap <= 0) return;
        const mesh = hit?.body.mesh;
        const radius = mesh?.scale.x ?? 0;
        // Offset the stopping sphere radially even on an oblique approach.
        const chord = mesh ? Math.max(0, separation.subVectors(mesh.position, camera.position).dot(ray) - gap) : 0;
        const minimum = Math.max(controls.minDistance / cosine,
            Math.hypot(chord, radius * Math.sqrt(1.001 ** 2 - 1)) - chord);
        const requested = mesh ? stepGap(gap, radius, logScale) : gap * Math.exp(logScale);
        const next = T.MathUtils.clamp(requested, Math.min(gap, minimum),
            Math.max(gap, controls.maxDistance / cosine));
        if (next === gap) return;
        // Keep the picked surface point under the cursor. Its depth can lie
        // on either side of the old pivot plane, including behind the Sun.
        camera.position.addScaledVector(ray, gap - next);
        controls.target.copy(camera.position).addScaledVector(forward, next * cosine);
        orbitZoom *= gap / next;
        if (hit) {
            anchor = next < radius * 12 ? hit.body.id : 0;
            anchorPosition.copy(hit.body.mesh.position);
        }
    }

    // Dragging, panning or a grazing ray can otherwise enter a nearby sphere.
    const separation = new T.Vector3();
    function keepOutside() {
        for (const {mesh} of objects) {
            if (!mesh.visible) continue;
            const min = mesh.scale.x * 1.001;
            separation.subVectors(camera.position, mesh.position);
            if (separation.lengthSq() >= min * min) continue;
            const distance = separation.length();
            if (!distance) camera.getWorldDirection(separation).negate();
            separation.setLength(min - distance);
            camera.position.add(separation);
            controls.target.add(separation);
        }
    }
    function zoom(event: WheelEvent) {
        if (!state || overlay.hidden || !event.deltaY) return;
        event.preventDefault();
        // Handle wheel input once, before either OrbitControls instance.
        event.stopPropagation();
        const cursor = cursorAt(canvas, event);
        const orbit = turn.enabled ? turn : controls;
        const logScale = -.01 * Math.log(.95) * wheelPixels(event) * orbit.zoomSpeed;
        if (turn.enabled || surface) {
            const position = orbit.object.position;
            const distance = orbit.getDistance();
            const next = T.MathUtils.clamp(distance * Math.exp(logScale), orbit.minDistance, orbit.maxDistance);
            if (distance === next || distance === 0) return;
            const degrees = surface ? 70 : gazeFov;
            const oldPitch = Math.asin(T.MathUtils.clamp(-position.y / distance, -1, 1));
            const { pitch, yawDelta } = zoomDirection(cursor, oldPitch, distance * degrees, next * degrees,
                surface ? 0 : -Math.PI / 2, stereo);
            const yaw = Math.atan2(-position.x, position.z) + yawDelta;
            const horizontal = next * Math.cos(pitch);
            position.set(-horizontal * Math.sin(yaw), -next * Math.sin(pitch), horizontal * Math.cos(yaw));
            if (cursor.lengthSq() > 1e-4) releaseAim();
        } else if (ortho) {
            zoomParallel(cursor, logScale);
        } else {
            dolly(cursor, logScale);
            keepOutside();
        }
        orbit.update();
    }
    function focusBody(event: MouseEvent) {
        if (!state || overlay.hidden || event.button !== 0) return;
        const active = surface || turn.enabled ? eye : camera;
        const picked = pick(cursorAt(canvas, event), active);
        if (surface && picked.direction.dot(surfaceNormal) < 0) return;
        if (!picked.hit) return deepLayer.focusAt(picked.direction, picked.tolerance);
        const id = picked.hit.body.id;
        if (surface || turn.enabled) aim(String(id));
        else select(id);
    }
    host.addEventListener("wheel", zoom, { capture: true, passive: false });
    canvas.addEventListener("dblclick", focusBody);
    renderer.domElement.addEventListener("pointerdown", releaseAim);
    function update(s:Snapshot, display:Display) {
        const view = display.solar.view;
        const switching = currentView !== view;
        if (switching && currentView && currentView !== "sky") cameras.set(currentView, saveCamera());
        currentView = view;
        trio = view === "trio";
        state = display;
        for (const orbit of [controls,turn]) {
            if (orbit.enableDamping && !display.inertia) {
                // Discard the remaining angular and pan velocity at this pose.
                orbit.saveState();
                orbit.reset();
            }
            orbit.enableDamping = display.inertia;
        }
        lastSnapshot = s;
        earthLight.update(s,display);
        const entering = !turn.enabled && display.solar.lookAround;
        overlay.hidden = isEarthSky(display.solar);
        turn.enabled = display.solar.lookAround && !overlay.hidden && display.solar.mode !== "surface";
        controls.enabled = !overlay.hidden && !turn.enabled;
        if (overlay.hidden) {
            earthLight.moon.quaternion.copy(orientation(301,s,vector));
            return;
        }
        target = display.solar.target;
        group = familyOf(target);
        surface = display.solar.mode === "surface" && target !== 0 && target !== 10;
        stereo = (surface || turn.enabled ? display.skyProjection : display.projection) === "stereographic";
        ortho = display.projection === "orthographic" && !surface && !turn.enabled;
        inertial.set(10,new T.Vector3());
        visual.set(10,new T.Vector3());
        for (const b of s.system) {
            const rel = vector(b.position);
            inertial.set(b.id,rel.clone().add(inertial.get(b.parent)!));
            visual.set(b.id,relative(b.id,rel).add(visual.get(b.parent)!));
        }
        const origin = visual.get(target || 10)!.clone();
        if (surface) {
            const rotation = orientation(target,s,vector);
            const lon=rad(display.solar.longitude), lat=rad(display.solar.latitude);
            surfaceNormal.set(Math.cos(lat)*Math.cos(lon), Math.sin(lat), -Math.cos(lat)*Math.sin(lon)).applyQuaternion(rotation);
            const east = new T.Vector3(-Math.sin(lon),0,-Math.cos(lon)).applyQuaternion(rotation);
            const south = east.clone().cross(surfaceNormal);
            frame.setFromRotationMatrix(new T.Matrix4().makeBasis(east,surfaceNormal,south));
            origin.addScaledVector(surfaceNormal,radius(target));
            ground.quaternion.setFromUnitVectors(Y,surfaceNormal);
        }
        ground.visible = surface;
        skyUp.copy(surfaceNormal).multiplyScalar(surface ? 1 : 0);
        compass.hidden = !surface;
        for (const p of visual.values()) p.sub(origin);
        // Only the dedicated sky camera uses the observer's physical scale
        // for distant bodies. Ordinary orbit views share a heliocentric scale.
        const observerScale = !trio && turn.enabled && !display.physical && target
            ? radius(target) / specs[target].radius : 0;
        if (observerScale) {
            for (const {id} of objects) {
                if (id <= 10 && !inGroup(id)) {
                    visual.get(id)!.copy(inertial.get(id)!).sub(inertial.get(target)!).multiplyScalar(observerScale);
                }
            }
        }
        glow.visible = !surface || visual.get(10)!.dot(surfaceNormal)>0;
        glow.position.copy(visual.get(10)!);
        glow.scale.setScalar((observerScale && !inGroup(10) ? specs[10].radius * observerScale : radius(10))*10);
        const connected:T.Vector3[] = [];
        for (const {id,mesh,light} of objects) {
            mesh.position.copy(visual.get(id)!);
            mesh.visible = trio ? inGroup(id) : surface ? id !== target : id <= 10 || (!!target && inGroup(id));
            mesh.scale.setScalar(observerScale && id <= 10 && !inGroup(id) ? specs[id].radius * observerScale : radius(id));
            if (mesh.visible || id === target) {
                mesh.quaternion.copy(orientation(id,s,vector));
                if (mesh.visible) light?.update(inertial,Y.clone().applyQuaternion(mesh.quaternion),display.solar.shadows);
            }
            if (id === 6) {
                ring.mesh.visible = mesh.visible || surface && target === 6;
                ring.mesh.position.copy(mesh.position);
                ring.mesh.quaternion.copy(mesh.quaternion);
                ring.mesh.scale.copy(mesh.scale);
                ring.sunlight.value.copy(inertial.get(6)!).negate().normalize().applyQuaternion(mesh.quaternion.clone().invert());
                if (!display.solar.shadows) ring.sunlight.value.set(0,1,0);
            }
            if (display.lines && mesh.visible && !surface && !turn.enabled && showOrbit(id))
                connected.push(visual.get(parentOf(id))!,mesh.position);
        }
        if (display.lines && trio && !turn.enabled) connected.push(visual.get(10)!, visual.get(301)!);
        field.uniforms.years.value = (s.jd_tdb-2451545)/365.25;
        axes.visible = display.axes && !surface && !turn.enabled;
        axes.scale.setScalar(target ? 2.1*radius(target) : display.physical ? 6000 : 80);
        axes.quaternion.copy(objects.find(o => o.id===target)?.mesh.quaternion ?? new T.Quaternion());
        lines.visible = connected.length>0;
        if (lines.visible) {
            if (lines.geometry.attributes.position?.count !== connected.length) {
                lines.geometry.dispose();
                lines.geometry = new T.BufferGeometry();
            }
            lines.geometry.setFromPoints(connected);
            lines.geometry.computeBoundingSphere();
        }
        buildPaths();
        for (const [id,curve] of paths) {
            curve.visible = !surface && !turn.enabled && display.paths && showOrbit(id);
            curve.position.copy(visual.get(parentOf(id))!);
        }
        const key = [view,target,display.solar.mode,display.physical].join("/");
        const direction = trackingDirection();
        const saved = switching ? cameras.get(view) : undefined;
        const restoring = saved?.key === key;
        if (switching || key !== previous) resetView();
        if (restoring) {
            controls.target.copy(saved.pivot);
            camera.position.copy(saved.position);
            controls.update();
            turn.enableDamping = false;
            turn.update();
            turn.enableDamping = display.inertia;
            gaze.position.copy(saved.gaze);
            turn.update();
            aimed = saved.aimed;
            tracked.copy(saved.tracked);
            orbitZoom = saved.orbitZoom;
            orthoZoom = saved.orthoZoom;
            anchor = saved.anchor;
            anchorPosition.copy(saved.anchorPosition);
        }
        if (anchor && !turn.enabled) {
            const center = visual.get(anchor)!;
            const delta = separation.subVectors(center, anchorPosition);
            camera.position.add(delta);
            controls.target.add(delta);
            anchorPosition.copy(center);
        } else if (direction && !turn.enabled && (restoring || (!switching && key === previous))) {
            const rotation = new T.Quaternion().setFromUnitVectors(tracked, direction);
            camera.position.applyQuaternion(rotation);
            controls.target.applyQuaternion(rotation);
        }
        if (direction) tracked.copy(direction);
        const dso = deep.find(aimed);
        if (dso && (!display.deepSky || (!surface && !turn.enabled))) aimed = "";
        const surfaceTarget = dso?.direction ?? (aimed === "galaxy" ? galaxy.centre : field.locate(aimed)?.direction)
            ?? (aimed ? visual.get(Number(aimed)) : undefined);
        if (surface && surfaceTarget && aimed) {
            if (surfaceTarget.dot(surfaceNormal) < 0) aimed = "";
            else {
                const zoom = camera.position.length();
                camera.position.copy(surfaceTarget).applyQuaternion(frame.clone().invert()).negate().setLength(zoom);
            }
        }
        if (entering && turn.enabled && !restoring) aim("");
        else if (turn.enabled && aimed && visual.has(Number(aimed))) {
            const zoom = gaze.position.length();
            gaze.position.copy(camera.position).sub(visual.get(Number(aimed))!).setLength(zoom);
        }
        previous=key;
    }
    function prepareParallel(forward: T.Vector3) {
        const half = controls.getDistance() * Math.tan(rad(camera.fov/2)) / orthoZoom;
        let front = 0, back = 0;
        for (const {mesh} of objects) {
            if (!mesh.visible) continue;
            const depth = separation.subVectors(mesh.position,controls.target).dot(forward);
            const margin = 3 * mesh.scale.x;
            front = Math.min(front,depth-margin);
            back = Math.max(back,depth+margin);
        }
        parallel.position.copy(controls.target).addScaledVector(forward,front-half);
        parallel.quaternion.copy(camera.quaternion);
        parallel.left = -half*camera.aspect;
        parallel.right = half*camera.aspect;
        parallel.top = half;
        parallel.bottom = -half;
        parallel.near = 0;
        parallel.far = back-front+2*half;
        parallel.updateProjectionMatrix();
        parallel.updateMatrixWorld();
    }
    function renderParallel() {
        const autoClear = renderer.autoClear;
        const mask = camera.layers.mask;
        try {
            camera.layers.set(1);
            renderer.render(scene,camera);
            renderer.autoClear = false;
            renderer.clearDepth();
            renderer.render(scene,parallel);
        } finally {
            camera.layers.mask = mask;
            renderer.autoClear = autoClear;
        }
    }
    function render() {
        const w = host.clientWidth, h = host.clientHeight;
        controls.panSpeed = ortho ? 1/orthoZoom : 1;
        if (turn.enabled) turn.update();
        else controls.update();
        if (!surface && !turn.enabled && !ortho) {
            keepOutside();
            if (anchor && camera.position.distanceTo(anchorPosition) > radius(anchor) * 14) anchor = 0;
        }
        const active = surface || turn.enabled ? eye : camera;
        if (turn.enabled) {
            eye.position.copy(camera.position);
            eye.quaternion.copy(gaze.quaternion);
            eye.fov = gazeFov * gaze.position.length();
        } else if (surface) {
            eye.position.set(0,0,0);
            eye.quaternion.copy(frame).multiply(camera.quaternion);
            eye.fov = 70 * camera.position.length();
            const view = camera.position.clone().normalize().negate();
            const az = (Math.round(T.MathUtils.radToDeg(Math.atan2(view.x,-view.z))) + 360)%360;
            const altitude = T.MathUtils.radToDeg(Math.asin(view.y));
            const solarAlt = T.MathUtils.radToDeg(Math.asin(visual.get(10)!.clone().normalize().dot(surfaceNormal)));
            const text = "Hướng " + az + "° · Cao " + altitude.toFixed(1) + "° · Mặt Trời " + solarAlt.toFixed(1) + "°";
            if (compass.textContent !== text) compass.textContent=text;
        }
        if (active.aspect !== w/h || active === eye) {
            active.aspect = w/h;
            active.updateProjectionMatrix();
        }
        field.stars.position.copy(active.position);
        if (stereo) glow.lookAt(active.position);
        else glow.quaternion.copy(active.quaternion);
        // The intermediate sRGB framebuffer blends the halo in linear light.
        glow.material.opacity = stereo ? .42 : 1;
        const focal = focalLength(h,active.fov,stereo);
        const forward = active.getWorldDirection(new T.Vector3());
        if (ortho) prepareParallel(forward);
        const pixels = ortho ? h/(2*parallel.top) : 0;
        const discs: Disc[] = [];
        for (const { id, mesh } of objects) {
            if (!mesh.visible) continue;
            const ray = mesh.position.clone().sub(active.position);
            const distance = ray.length();
            if (distance > 0) discs.push({ id, ray, distance, radius: mesh.scale.x });
        }
        for (const { id, ray, distance, radius: r } of discs) {
            if (id > 10 || r * (ortho ? pixels : focal/distance) >= 1.6) continue;
            if (surface && ray.dot(surfaceNormal) <= 0) continue;
            if (!ortho && blocker(discs, ray.clone().normalize(), distance, id)) continue;
            // An uncompressed ray has the same direction as the visual
            // one. Recover the observer distance using the disc's scale.
            const km = ray.clone().multiplyScalar(specs[id].radius / r);
            distant.add(id, ray, r, id === 10 ? -5 : planetMagnitude(id, inertial.get(id)!, km));
        }
        distant.finish(active);
        const sun = discs.find(d => d.id === 10);
        const moon = discs.find(d => d.id === 301);
        const glare = moon && moon.distance > moon.radius
            ? Math.min(1, moon.radius / moon.distance * 15) * lastSnapshot.illuminated * .3 : 0;
        galaxy.light(sun?.ray ?? skyUp, skyUp, 1, moon?.ray, glare);
        deepLayer.prepare(state.deepSky, active.fov, skyUp, sun?.ray ?? skyUp, 1, glare);
        if (ortho) renderParallel();
        else if (stereo) stereoRenderer.render(scene,active);
        else renderer.render(scene,active);
        if (turn.enabled) {
            const object = discs.find(o => o.id === Number(aimed));
            const region = field.locate(aimed);
            const direction = active.getWorldDirection(new T.Vector3());
            const hit = blocker(discs, direction, object?.distance, object?.id);
            const name = aimed === "galaxy" ? "Tâm Ngân Hà" : object ? specs[object.id].name : region?.name ?? deep.find(aimed)?.code;
            const text = (name ? name + (hit ? " bị " + specs[hit].name + " che" : "") + " · " : "")
                + "Góc nhìn " + active.fov.toFixed(1) + "°";
            compass.hidden = false;
            if (compass.textContent !== text) compass.textContent = text;
        }
        const inverse = active.quaternion.clone().invert();
        const screen = objects.flatMap(({id,mesh,label,pointer}) => {
            if (!mesh.visible || !state.solar.labels || (surface && mesh.position.dot(surfaceNormal)<=0)) {
                label.hidden=pointer.hidden=true;
                return [];
            }
            const ray = mesh.position.clone().sub(active.position);
            const distance = ray.length();
            const r = mesh.scale.x;
            const tangent = Math.sqrt(Math.max(1e-24,distance*distance-r*r));
            const center = ray.clone().applyQuaternion(inverse);
            // A spherical limb projects to a circle in stereo. Its centre
            // shifts slightly from the projected 3D centre for nearby bodies.
            const scale = ortho ? pixels : stereo ? 2*focal/(tangent-center.z) : focal/tangent;
            const point = ortho || stereo ? {x:w/2+center.x*scale,y:h/2-center.y*scale}
                : projectRay(center,w,h,focal,false);
            const blocked = ortho ? discs.some(d => {
                if (d.id === id) return false;
                const diff = separation.subVectors(d.ray,ray);
                const depth = diff.dot(forward);
                return depth < 0 && diff.addScaledVector(forward,-depth).lengthSq() < d.radius*d.radius;
            }) : blocker(discs,ray.normalize(),distance,id);
            if (!point || point.x<0 || point.x>w || point.y<0 || point.y>h || !(scale > 0) || blocked) {
                label.hidden=pointer.hidden=true;
                return [];
            }
            return [{id,label,pointer,x:point.x,y:point.y,r:r*scale}];
        });
        if (turn.enabled && aimed) {
            const priority = Number(aimed);
            screen.sort((a,b) => Number(b.id === priority) - Number(a.id === priority));
        }
        const used: Occupied[] = [];
        const toolbar = host.parentElement?.classList.contains("expanded") ? (w <= 770 ? 102 : 51) : 0;
        const top = (surface || turn.enabled ? 115 : 74) + toolbar;
        for (const item of screen) {
            const {label,pointer,x,y,r} = item;
            const candidates = [[0,r+16],[0,-r-16],[r+64,0],[-r-64,0],
                [r+62,29],[-r-62,29],[r+62,-29],[-r-62,-29],[0,r+42],[0,-r-42]];
            const choice = candidates.find(([dx,dy]) => {
                const a=x+dx, b=y+dy;
                return a>55 && a<w-55 && b>top && b<h-72
                    && !used.some(([u,v])=>Math.abs(a-u)<105 && Math.abs(b-v)<23)
                    && !screen.some(o=>Math.hypot(Math.max(0,Math.abs(o.x-a)-52),Math.max(0,Math.abs(o.y-b)-10))<o.r+2);
            });
            label.hidden=pointer.hidden=!choice;
            if (!choice) continue;
            const [dx,dy]=choice;
            used.push([x+dx,y+dy,54]);
            label.style.left=(x+dx)+"px";
            label.style.top=(y+dy-10)+"px";
            const angle = Math.atan2(dy,dx);
            pointer.style.left=(x+r*Math.cos(angle))+"px";
            pointer.style.top=(y+r*Math.sin(angle))+"px";
            pointer.style.width=Math.max(0,Math.hypot(dx,dy)-r-7)+"px";
            pointer.style.transform="rotate("+angle+"rad)";
        }
        // Parallel discs lie on the same image plane for background occlusion.
        const masks = ortho ? discs.map(d => {
            const ray = d.ray.clone().addScaledVector(forward, focal/pixels - d.ray.dot(forward));
            return { ...d, ray, distance: ray.length() };
        }) : discs;
        deepLayer.drawLabels(active, w, h, used, top, masks, stereo, state.deepNames);
        drawNames(active, w, h, masks, used, state.constellationNames, state.starNames, top, stereo);
    }
    return {
        moon: earthLight.moon, aim,
        namedStars: field.names.map(({key, name, code, mag}) => ({key, name, code, mag})),
        get skyKey() { return (turn.enabled || surface) && (aimed === "galaxy" || field.locate(aimed)) ? aimed : ""; },
        setOrbitFov(degrees: number) {
            camera.fov = degrees;
            camera.updateProjectionMatrix();
        },
        get zoomFactor() {
            if (turn.enabled) return fieldZoom(gazeFov, eye.fov, stereo);
            return surface ? fieldZoom(70, eye.fov, stereo) : orbitZoom * (ortho ? orthoZoom : 1);
        },
        get zoomBody() { return !turn.enabled && !surface && anchor ? specs[anchor].name : ""; },
        get trackedId() { return turn.enabled || surface ? Number(aimed) || 0 : anchor; },
        get deepTarget() { return deep.find(aimed)?.code; },
        deepAltitude(code: string) {
            const ray = code === "galaxy" ? galaxy.centre : deep.find(code)?.direction ?? field.locate(code)?.direction;
            return surface && ray ? T.MathUtils.radToDeg(Math.asin(T.MathUtils.clamp(ray.dot(surfaceNormal), -1, 1))) : null;
        },
        update, render,
        reset() { if (turn.enabled) aim(""); else resetView(); },
        setPaths(data:SolarPath[]) {
            lastPaths=data;
            pathKey="";
            if (!overlay.hidden) update(lastSnapshot,state);
        },
        move(x:number,y:number,pan:boolean) {
            aimed = "";
            if (turn.enabled) {
                turn.rotateLeft(-x*rad(3));
                turn.rotateUp(y*rad(3));
            } else if (pan && !surface) controls.pan(-x*20*controls.panSpeed,y*20*controls.panSpeed);
            else {
                controls.rotateLeft(-x*rad(3));
                controls.rotateUp(y*rad(3));
            }
        },
        dispose() {
            host.removeEventListener("wheel", zoom, true);
            canvas.removeEventListener("dblclick", focusBody);
            renderer.domElement.removeEventListener("pointerdown", releaseAim);
            controls.dispose();
            turn.dispose();
            overlay.remove();
            sphere.dispose();
            glow.geometry.dispose();
            glow.material.dispose();
            for (const o of objects) o.mesh.material.dispose();
            for (const item of [field.stars,distant.points,ground,axes,ring.mesh,lines,...paths.values()]) {
                item.geometry.dispose();
                for (const material of [item.material].flat()) material.dispose();
            }
            for (const map of textures) map.dispose();
        },
    };
}

