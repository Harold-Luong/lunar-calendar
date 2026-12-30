import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Display, Snapshot } from "./scene";
import { createStarField, type ToScene } from "./starField";
import { AU, familyOf, ids, isEarthSky, orientation, parentOf, specs, type SolarPath } from "./systemData";
import { saturnRing, systemMaterial } from "./systemLight";
import { createEarthLighting } from "./earthLight";
import { blocker, orbitalPoints, planetMagnitude, skyLabels, type Disc, type Occupied } from "./spaceSky";
import ringMap from "./maps/saturn_ring_alpha.png";

const Y = new T.Vector3(0,1,0);
const rad = T.MathUtils.degToRad;
const physicalScale = 1e-6;

export function createSolarScene(host: HTMLElement, renderer: T.WebGLRenderer, vector: ToScene,
    select: (id:number) => void, fail: (message:string) => void) {
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(42, 1, 1e-8, 2e9);
    const eye = camera.clone();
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
    glowCanvas.width = glowCanvas.height = 128;
    const context = glowCanvas.getContext("2d")!;
    const halo = context.createRadialGradient(64,64,0,64,64,64);
    halo.addColorStop(0,"#fffddaff");
    halo.addColorStop(.22,"#ffba6366");
    halo.addColorStop(.5,"#ff99451c");
    halo.addColorStop(1,"#ff884400");
    context.fillStyle = halo;
    context.fillRect(0,0,128,128);
    const glowMap = new T.CanvasTexture(glowCanvas);
    textures.push(glowMap);
    const glow = new T.Sprite(new T.SpriteMaterial({map:glowMap, blending:T.AdditiveBlending, depthWrite:false}));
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
    let target = 0;
    let group = 0;
    let lastSnapshot: Snapshot;
    function relative(id:number, position:T.Vector3) {
        if (surface || state.physical) return position.multiplyScalar(physicalScale);
        if (group === 3 && id === 301) return position.multiplyScalar(4 / 384400);
        if (group === 3 && id === 3) return position.multiplyScalar(15 / AU);
        const distance = position.length();
        if (id < 100) return position.setLength(16.5*Math.log1p(7*distance/AU));
        const ratio = distance/specs[parentOf(id)].radius;
        return position.setLength(3.1 + 4.2*Math.log(ratio/2));
    }
    function radius(id:number) {
        const r = specs[id].radius;
        if (surface || state.physical) return r*physicalScale;
        if (!target) return id === 10 ? 2.65 : .56 + .45*Math.log1p(r/3500);
        if (group === 3) return id === 301 ? .36 : id === 10 ? 1.9 : 1;
        if (id > 100) return .09 + .18*Math.sqrt(r/2632);
        return 1;
    }
    function inGroup(id: number) {
        return !target || familyOf(id) === group || (group === 3 && id === 10);
    }
    function showOrbit(id: number) {
        return group !== 10 && id !== 10 && (parentOf(id) === (group || 10) || (group === 3 && id === 3));
    }
    function buildPaths() {
        if (!state || overlay.hidden || surface || !state.paths) return;
        const key = String(state.physical) + "/" + group;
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
    function trackingDirection() {
        if (state.solar.mode === "night" || state.solar.mode === "alignment")
            return inertial.get(3)!.clone().normalize();
        if (target === 301 && !surface)
            return inertial.get(3)!.clone().sub(inertial.get(301)!).normalize();
        return null;
    }
    function resetView() {
        // Consume residual rotation and pan before positioning the new camera.
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = true;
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
            let extent = Math.max(...objects.filter(o => o.mesh.visible && inGroup(o.id) && !(group === 3 && o.id === 10)).map(o => o.mesh.position.length()+radius(o.id)));
            if (target && !family) extent = scale*(target === 6 ? 2.55 : 1.32);
            if (state.solar.mode === "alignment") {
                controls.target.copy(visual.get(10)!).multiplyScalar(.5);
                extent = controls.target.length() + Math.max(radius(10), radius(301) + visual.get(301)!.length());
            }
            const distance = extent * (target ? 3.12 : 3.08) / Math.min(aspect,1);
            controls.minDistance = scale*1.04;
            controls.maxDistance = Math.max(5*distance,scale*500);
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
    function aim(value: string) {
        if (!turn.enabled) return;
        const region = field.regions.find(r => r.code === value);
        const body = visual.get(Number(value));
        const direction = region ? region.direction.clone() : value && body
            ? body.clone().sub(camera.position) : camera.getWorldDirection(new T.Vector3());
        aimed = value;
        turn.enableDamping = false;
        turn.update();
        turn.enableDamping = true;
        gaze.position.copy(direction).normalize().negate();
        turn.update();
    }
    function releaseAim() {
        if (turn.enabled) aimed = "";
    }
    renderer.domElement.addEventListener("pointerdown", releaseAim);
    function update(s:Snapshot, display:Display) {
        state = display;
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
        // In compressed views keep the local diagram. Distant planets use the
        // selected body's km per scene unit, preserving the camera's parallax.
        const localScale = target ? radius(target) / specs[target].radius : physicalScale;
        if (!surface && !display.physical && target) {
            for (const {id} of objects) {
                if (id <= 10 && !inGroup(id)) {
                    visual.get(id)!.copy(inertial.get(id)!).sub(inertial.get(target)!).multiplyScalar(localScale);
                }
            }
        }
        glow.visible = !surface || visual.get(10)!.dot(surfaceNormal)>0;
        glow.position.copy(visual.get(10)!);
        glow.scale.setScalar((inGroup(10) ? radius(10) : specs[10].radius * localScale)*10);
        const connected:T.Vector3[] = [];
        for (const {id,mesh,light} of objects) {
            mesh.position.copy(visual.get(id)!);
            mesh.visible = surface ? id !== target : id <= 10 || (!!target && inGroup(id));
            mesh.scale.setScalar(id <= 10 && !inGroup(id) ? specs[id].radius * localScale : radius(id));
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
        if (display.lines && group === 3 && !surface && !turn.enabled) connected.push(visual.get(10)!, visual.get(301)!);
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
        const key = [target,display.solar.mode,display.physical].join("/");
        const direction = trackingDirection();
        if (key !== previous) resetView();
        else if (direction && !turn.enabled) {
            const rotation = new T.Quaternion().setFromUnitVectors(tracked, direction);
            camera.position.applyQuaternion(rotation);
            controls.target.applyQuaternion(rotation);
        }
        if (direction) tracked.copy(direction);
        if (entering && turn.enabled) aim("");
        else if (turn.enabled && aimed && visual.has(Number(aimed))) {
            const zoom = gaze.position.length();
            gaze.position.copy(camera.position).sub(visual.get(Number(aimed))!).setLength(zoom);
        }
        previous=key;
    }
    function render() {
        const w = host.clientWidth, h = host.clientHeight;
        if (turn.enabled) turn.update();
        else controls.update();
        const active = surface || turn.enabled ? eye : camera;
        if (turn.enabled) {
            eye.position.copy(camera.position);
            eye.quaternion.copy(gaze.quaternion);
            eye.fov = camera.fov * gaze.position.length();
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
        const focal = h/(2*Math.tan(rad(active.fov/2)));
        const discs: Disc[] = [];
        for (const { id, mesh } of objects) {
            if (!mesh.visible) continue;
            const ray = mesh.position.clone().sub(active.position);
            const distance = ray.length();
            if (distance > 0) discs.push({ id, ray, distance, radius: mesh.scale.x });
        }
        for (const { id, ray, distance, radius: r } of discs) {
            if (id > 10 || r * focal >= distance * 1.6) continue;
            if (surface && ray.dot(surfaceNormal) <= 0) continue;
            if (blocker(discs, ray.clone().normalize(), distance, id)) continue;
            // An uncompressed ray has the same direction as the visual
            // one. Recover the observer distance using the disc's scale.
            const km = ray.clone().multiplyScalar(specs[id].radius / r);
            distant.add(id, ray, r, id === 10 ? -5 : planetMagnitude(id, inertial.get(id)!, km));
        }
        distant.finish(active);
        renderer.render(scene,active);
        if (turn.enabled) {
            const object = discs.find(o => o.id === Number(aimed));
            const region = field.regions.find(r => r.code === aimed);
            const direction = active.getWorldDirection(new T.Vector3());
            const hit = blocker(discs, direction, object?.distance, object?.id);
            const name = object ? specs[object.id].name : region?.name;
            const text = (name ? name + (hit ? " bị " + specs[hit].name + " che" : "") + " · " : "")
                + "Góc nhìn " + active.fov.toFixed(1) + "°";
            compass.hidden = false;
            if (compass.textContent !== text) compass.textContent = text;
        }
        const forward = active.getWorldDirection(new T.Vector3());
        const screen = objects.flatMap(({id,mesh,label,pointer}) => {
            if (!mesh.visible || !state.solar.labels || (surface && mesh.position.dot(surfaceNormal)<=0)) {
                label.hidden=pointer.hidden=true;
                return [];
            }
            const ray = mesh.position.clone().sub(active.position);
            const distance = ray.length();
            const p = mesh.position.clone().project(active);
            if (ray.dot(forward) <= 0 || Math.abs(p.x)>1 || Math.abs(p.y)>1
                || blocker(discs, ray.normalize(), distance, id)) {
                label.hidden=pointer.hidden=true;
                return [];
            }
            const r = mesh.scale.x * focal / Math.sqrt(Math.max(1e-24,distance**2-mesh.scale.x**2));
            return [{id,label,pointer,x:(p.x+1)*w/2,y:(1-p.y)*h/2,r}];
        });
        if (turn.enabled && aimed) {
            const priority = Number(aimed);
            screen.sort((a,b) => Number(b.id === priority) - Number(a.id === priority));
        }
        const used: Occupied[] = [];
        const top = surface || turn.enabled ? 115 : 74;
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
        drawNames(active, w, h, discs, used, state.constellationNames, state.starNames, top);
    }
    return {
        moon: earthLight.moon, aim,
        update, render,
        reset() { if (turn.enabled) aim(""); else resetView(); },
        setPaths(data:SolarPath[]) {
            lastPaths=data;
            pathKey="";
            if (!overlay.hidden) update(lastSnapshot,state);
        },
        move(x:number,y:number,pan:boolean) {
            if (turn.enabled) {
                aimed = "";
                turn.rotateLeft(-x*rad(3));
                turn.rotateUp(y*rad(3));
            } else if (pan && !surface) controls.pan(-x*20,y*20);
            else {
                controls.rotateLeft(-x*rad(3));
                controls.rotateUp(y*rad(3));
            }
        },
        dispose() {
            renderer.domElement.removeEventListener("pointerdown", releaseAim);
            controls.dispose();
            turn.dispose();
            overlay.remove();
            sphere.dispose();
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

