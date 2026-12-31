<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { ArrowLeft, ArrowRight, ChevronUp, Clock3, Compass, Crosshair, Info, Maximize, Minimize, Orbit, Pause, Play, Search, SlidersHorizontal, Stars, Telescope, X, ZoomIn, PanelRightClose, PanelRightOpen, CircleHelp, Database, Focus, Camera, ChevronRight } from 'lucide-vue-next'
import { buildCatalog, matchCatalog, type SearchItem } from './searchCatalog'
import { getBodyInfo } from './bodyInfo'
import BodyPhysics from './BodyPhysics.vue'
import FovControl from './FovControl.vue'
import CameraOptions from './CameraOptions.vue'
import { orbitFov, wheelPixels } from './cameraPointer'
import { centreICRS } from './milkyWay'
import { deepCatalog, type DeepCode, type DeepObject } from './deepSky'
import { createScene, type Display, type Snapshot } from './scene'
import { magnitudeLimit, planetIds, planetDistance, planetInfo, planetLabel, type Planet } from './planets'
import { constellations } from './skyNames'
import { AU, familyOf, ids, isEarthSky, parentOf, primaries, size, specs, trioIds, type SolarPath } from './systemData'

const props = defineProps<{ date: string }>()
const speeds = [
    [1, '1 giây'], [60, '1 phút'], [3600, '1 giờ'], [86400, '1 ngày'],
    [2629746, '1 tháng'], [31556952, '1 năm'],
] as const
const orbitOptions = { paths: 'Quỹ đạo', lines: 'Đường đo', axes: 'Trục tọa độ', physical: 'Tỷ lệ thật' }
const display = reactive<Display>({
    projection: 'perspective', skyProjection: 'perspective', inertia: true,
    galaxy: { enabled: true, intensity: 100, longExposure: false },
    starNames: false, constellationNames: false, planetNames: true, deepSky: true, deepNames: false,
    paths: true, lines: false, axes: false, physical: false, moonlight: true, exposure: 'enhanced',
    solar: { view: 'system', target: 3, mode: 'close', latitude: 0, longitude: 0, labels: true, shadows: true, lookAround: false }
})
const solar = display.solar
const regions = Object.entries(constellations).sort((a, b) => a[1][1].localeCompare(b[1][1], 'vi'))
function lookAround() {
    solar.lookAround = !solar.lookAround
    host.value?.focus({ preventScroll: true })
}
function aim(event: Event) {
    const select = event.target as HTMLSelectElement
    if (deepCatalog.some(obj => obj.code === select.value)) {
        void findDeep(select.value as DeepCode)
        select.value = ''
        return
    }
    if (select.value in constellations) display.constellationNames = true
    if (select.value === 'galaxy') display.galaxy.enabled = true
    scene?.aim(select.value)
    deepFocus.value = undefined
    tracked.value = scene?.trackedId || 0
    select.value = ''
    host.value?.focus({ preventScroll: true })
}
const surface = computed(() => solar.mode === 'surface')
const family = computed(() => familyOf(solar.target))
const localSky = computed(() => isEarthSky(solar))
const trio = computed(() => solar.view === 'trio')
const orbiting = computed(() => !surface.value && !solar.lookAround)
const angles = reactive({ system: orbitFov.initial, trio: orbitFov.initial })
const fov = computed({
    get: () => angles[trio.value ? 'trio' : 'system'],
    set: (value: number) => {
        angles[trio.value ? 'trio' : 'system'] = Math.max(orbitFov.min, Math.min(orbitFov.max, value))
    },
})
const earthDetail = computed(() => trio.value || (family.value === 3 && (!surface.value || localSky.value)))
const aimTargets = computed(() => trio.value ? trioIds : [...primaries, ...moons.value])
const moons = computed(() => ids.filter(id => id > 100 && parentOf(id) === family.value))
const skyTargets = { sun: 'Mặt Trời', moon: 'Mặt Trăng' }
const customSite = reactive({ name: 'Tùy chỉnh', latitude: 10.7769, longitude: 106.7009 })
const sites = [
    { name: 'TP. Hồ Chí Minh', latitude: 10.7769, longitude: 106.7009 },
    { name: 'Hà Nội', latitude: 21.0285, longitude: 105.8542 },
    { name: 'Đà Nẵng', latitude: 16.0544, longitude: 108.2022 },
    { name: 'Cần Thơ', latitude: 10.0452, longitude: 105.7469 },
    customSite,
]
const siteIndex = ref(0)
const eclipseNames = { none: '', penumbral: 'Nguyệt thực nửa tối', partial: 'Nguyệt thực một phần', total: 'Nguyệt thực toàn phần' }
function lux(value: number) {
    if (value === 0) return '0 lx'
    return value < 0.0001 ? '< 0,0001 lx' : value.toLocaleString('vi-VN', { maximumSignificantDigits: 3 }) + ' lx'
}
function coordinate(value: number, axis: 'lat' | 'lon') {
    const dir = axis === 'lat' ? (value >= 0 ? 'B' : 'N') : (value >= 0 ? 'Đ' : 'T')
    return Math.abs(value).toFixed(1) + '°' + dir
}
const host = ref<HTMLElement>()
const zoomText = ref('1×')
const zoomBody = ref('')
const zoomFormat = new Intl.NumberFormat('vi-VN', { maximumSignificantDigits: 3 })
function showZoom(factor: number, body: string) {
    zoomText.value = zoomFormat.format(factor) + '×'
    zoomBody.value = body
}
const expanded = ref(false)
const timeMenu = ref(false)
const clockTrigger = ref<HTMLButtonElement>()
const fullscreenLabel = computed(() => expanded.value ? 'Thoát toàn màn hình' : 'Toàn màn hình')
let switching = false
let restoreWindow = false
let scene: ReturnType<typeof createScene> | undefined
watch(fov, value => scene?.setOrbitFov(value))
function resetCamera() {
    if (orbiting.value) fov.value = orbitFov.initial
    scene?.resetSolar()
}
function onWheel(event: WheelEvent) {
    wakeControls()
    if (!event.ctrlKey || !orbiting.value || !host.value?.contains(event.target as Node)) return
    event.preventDefault()
    event.stopPropagation()
    const delta = wheelPixels(event, false)
    if (delta) fov.value += Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / 25))
}
const snapshot = shallowRef<Snapshot>()
const overview = computed(() => snapshot.value?.system.filter(b => b.parent === 10) ?? [])
function selectBody(id: number, mode: Display['solar']['mode'] = 'close') {
    if (trio.value && !trioIds.includes(id)) return
    deepFocus.value = undefined
    tracked.value = 0
    solar.lookAround = false
    if (solar.target === id && solar.mode === mode) scene?.resetSolar()
    solar.target = id
    solar.mode = mode
    planetMenu.value = false
    host.value?.focus({ preventScroll: true })
}
const light = computed(() => snapshot.value?.lighting)
const horizon = computed(() => light.value?.horizon)
const planetMenu = ref(false)
const galaxyMenu = ref(false)
const deepMenu = ref(false)
const deepInput = ref<HTMLInputElement>()
const deepQuery = ref('')
const deepFocus = ref<DeepCode>()
const deepInfo = computed(() => deepCatalog.find(d => d.code === deepFocus.value))
const panel = ref<'info' | 'display' | 'camera'>('info')
const collapsed = ref(window.innerWidth <= 1000)
const focusMode = ref(false)
const guide = ref<'help' | 'sources'>()
const guideDialog = ref<HTMLDialogElement>()
function openGuide(kind: 'help' | 'sources') {
    guide.value = kind
    guideDialog.value?.showModal()
}
function focusOnly(enabled: boolean) {
    focusMode.value = enabled
    deepMenu.value = galaxyMenu.value = planetMenu.value = false
    host.value?.focus({ preventScroll: true })
}
const catalog = shallowRef<SearchItem[]>([])
const skyKey = ref('')
const skyInfo = computed(() => skyKey.value ? catalog.value.find(item => item.key === skyKey.value) : undefined)
const resultIndex = ref(0)
const matches = computed(() => matchCatalog(catalog.value, deepQuery.value))
const results = computed(() => {
    if (!deepMenu.value || !snapshot.value) return []
    return matches.value.map(item => {
        let note = '', disabled = false
        if (item.kind === 'body') {
            if (localSky.value) {
                const found = planetList.value.find(({ p }) => planetIds[p.name] === item.id)
                if (found) note = found.blocked
                else if (item.id === 10 || item.id === 301) {
                    if ((horizon.value?.[item.id === 10 ? 'sun' : 'moon'].altitude ?? 0) < 0) note = 'Dưới chân trời'
                } else note = 'Mở Hệ Mặt Trời'
                disabled = !!note && note !== 'Mở Hệ Mặt Trời'
            } else if (trio.value && !trioIds.includes(item.id)) note = 'Mở Hệ Mặt Trời'
        } else if (surface.value) {
            const altitude = item.kind === 'galaxy' && localSky.value ? centreAltitude.value : scene?.deepAltitude(item.key)
            if (altitude != null) {
                disabled = altitude < 0
                note = disabled ? 'Dưới chân trời' : 'Cao ' + angleText(altitude)
            }
        }
        return { item, note, disabled }
    })
})
watch(deepQuery, () => {
    resultIndex.value = 0
    document.querySelector('.deep-list')?.scrollTo(0, 0)
})
function stepResult(step: number) {
    const n = results.value.length
    if (!n) return
    resultIndex.value = (resultIndex.value + step + n) % n
    document.getElementById('match-' + resultIndex.value)?.scrollIntoView({block:'nearest'})
}
async function goToResult(index: number) {
    const choice = results.value[index]
    if (!choice || choice.disabled) return
    const { item } = choice
    panel.value = 'info'
    if (item.kind === 'body') {
        const found = planetList.value.find(({ p }) => planetIds[p.name] === item.id)
        if (localSky.value && found) trackPlanet(found.p)
        else if (localSky.value && (item.id === 10 || item.id === 301)) scene?.look(item.id === 10 ? 'sun' : 'moon')
        else {
            if (localSky.value || (trio.value && !trioIds.includes(item.id))) switchView('system')
            selectBody(item.id)
        }
    } else if (item.kind === 'deep') await findDeep(item.code)
    else if (item.kind === 'galaxy') await findGalaxy()
    else {
        if (item.kind === 'region') display.constellationNames = true
        else display.starNames = true
        if (!surface.value) solar.lookAround = true
        await nextTick()
        if (localSky.value) scene?.look(`sky:${item.key}`)
        else if (scene?.aim(item.key) === false) return
    }
    deepMenu.value = false
    host.value?.focus({preventScroll:true})
}
const angleText = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + '°'
const sizeText = (d: DeepObject) => angleText(d.major) + (d.major === d.minor ? '' : ' × ' + angleText(d.minor))
async function toggleDeepMenu() {
    galaxyMenu.value = planetMenu.value = timeMenu.value = false
    toolPanel.value = null
    deepMenu.value = !deepMenu.value
    if (deepMenu.value) {
        deepQuery.value = ''
        resultIndex.value = 0
        await nextTick()
        deepInput.value?.focus({ preventScroll: true })
    }
}
async function findDeep(code: DeepCode) {
    if ((scene?.deepAltitude(code) ?? 0) < 0) return
    display.deepSky = display.deepNames = true
    if (!surface.value) solar.lookAround = true
    await nextTick()
    if (localSky.value) scene?.look(code)
    else if (scene?.aim(code) === false) return
    deepFocus.value = scene?.deepTarget
    deepMenu.value = false
    host.value?.focus({ preventScroll: true })
}
const toolPanel = ref<'display' | 'info' | null>(null)
const tracked = ref(0)
const bodyInfo = computed(() => {
    if ((expanded.value && toolPanel.value !== 'info') || !snapshot.value || deepInfo.value || skyInfo.value) return null
    const id = tracked.value || solar.target || 10
    return getBodyInfo(snapshot.value, id, sites[siteIndex.value].name)
})
const solarFlux = computed(() => {
    const id = bodyInfo.value?.id
    const state = snapshot.value?.system.find(b => b.id === id)
    if (!snapshot.value || !state) return '—'
    const distance = id === 301 ? snapshot.value.sun_moon : size(state.position)
    return (1361 * (AU / distance) ** 2).toLocaleString('vi-VN', { maximumSignificantDigits: 4 })
})
function toggleTool(panel: 'display' | 'info') {
    deepMenu.value = false
    deepFocus.value = scene?.deepTarget
    planetMenu.value = galaxyMenu.value = timeMenu.value = false
    tracked.value = scene?.trackedId || 0
    toolPanel.value = toolPanel.value === panel ? null : panel
}
const controlsIdle = ref(false)
let idleTimer = 0
function wakeControls() {
    clearTimeout(idleTimer)
    controlsIdle.value = false
    if (expanded.value) idleTimer = window.setTimeout(() => { controlsIdle.value = true }, 4000)
}
watch(expanded, () => {
    toolPanel.value = null
    deepMenu.value = false
    wakeControls()
})
const galaxyWidth = ref(0)
const belowHorizon = ref(false)
const centreAltitude = computed(() => {
    if (!localSky.value) return surface.value ? scene?.deepAltitude('galaxy') ?? null : null
    if (!horizon.value) return null
    const up = horizon.value.up
    const dot = centreICRS.reduce((sum, c, i) => sum + c * up[i], 0)
    return Math.asin(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI
})
function closeOutsideMenus(event: PointerEvent) {
    if (!(event.target instanceof Element)) return
    if (!event.target.closest('.fullscreen-tools, .solar-camera select')) toolPanel.value = null
    if (!event.target.closest('.galaxy-control')) galaxyMenu.value = false
    if (!event.target.closest('.deep-trigger, #deep-panel')) deepMenu.value = false
    if (!event.target.closest('.sky-clock')) timeMenu.value = false
}
function toggleTimeMenu() {
    toolPanel.value = null
    planetMenu.value = false
    galaxyMenu.value = false
    timeMenu.value = !timeMenu.value
}
async function findGalaxy() {
    display.galaxy.enabled = true
    if (!surface.value) solar.lookAround = true
    await nextTick()
    if (localSky.value) scene?.look('galaxy')
    else if (scene?.aim('galaxy') === false) {
        belowHorizon.value = true
        return
    }
    galaxyMenu.value = false
    host.value?.focus({ preventScroll: true })
}
const planetList = computed(() => {
    if (!snapshot.value || !light.value) return []
    const { horizon, horizontal_lux } = light.value
    const limit = (fov: number) => magnitudeLimit(horizon.sun.altitude, horizontal_lux, fov) - .2
    return snapshot.value.planets.map(p => {
        const blocked = p.altitude <= 0 ? 'Dưới chân trời' : p.occulted ? 'Bị che khuất'
            : p.magnitude >= limit(8) ? 'Trời quá sáng' : ''
        return { p, blocked, status: blocked || (p.magnitude >= limit(78) ? 'Cần phóng gần' : 'Có thể ngắm') }
    })
})
function trackPlanet(p: Planet) {
    scene?.look(p.name)
    planetMenu.value = false
    host.value?.focus({ preventScroll: true })
}
const range = ref<{ first: number; last: number }>()
const error = ref('')
const graphicsError = ref('')
const message = ref('')
const playing = ref(false)
const reverse = ref(false)
const speed = ref<number>(86400)
const now = () => Math.floor(Date.now() / 1000) + 7 * 3600
const iso = (time: number) => new Date(time * 1000).toISOString().slice(0, 19)
const format = (time: number) => iso(time).slice(0, 10).split('-').reverse().join('/') + ' ' + iso(time).slice(11)
const date = ref(props.date)
const clock = ref(iso(now()).slice(11))
const local = computed(() => date.value + 'T' + clock.value + (clock.value.length === 5 ? ':00' : ''))
const stamp = () => Date.parse(local.value + 'Z') / 1000
const clockText = computed(() => Number.isFinite(stamp()) ? format(stamp()) : 'Chọn ngày giờ')
const speedText = computed(() => speeds.find(([value]) => value === speed.value)?.[1])
const interval = computed(() => range.value ? format(range.value.first) + ' – ' + format(range.value.last) : '')
const phase = computed(() => {
    const angle = snapshot.value?.elongation ?? 0
    return ['Trăng mới', 'Trăng lưỡi liềm đầu tháng', 'Thượng huyền', 'Trăng khuyết đầu tháng',
        'Trăng tròn', 'Trăng khuyết cuối tháng', 'Hạ huyền', 'Trăng lưỡi liềm cuối tháng'][Math.round(angle / 45) % 8]
})
const lit = computed(() => (snapshot.value?.illuminated ?? 0) * 2 - 1)
const distances = computed(() => {
    const s = snapshot.value
    return s ? [['Trái Đất – Mặt Trăng', s.earth_moon], ['Mặt Trời – Trái Đất', s.sun_earth],
    ['Mặt Trời – Mặt Trăng', s.sun_moon]] as const : []
})
const km = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
let revision = 0
let disposed = false
let timer = 0
let cursor = 0
let previous = 0
let playback = 0

async function toggleFullscreen() {
    if (switching) return
    switching = true
    focusMode.value = false
    timeMenu.value = false
    try {
        const win = getCurrentWindow()
        if (expanded.value) {
            if (restoreWindow) await win.setFullscreen(false)
            restoreWindow = false
            expanded.value = false
        } else {
            restoreWindow = !await win.isFullscreen()
            if (disposed) return
            if (restoreWindow) await win.setFullscreen(true)
            if (disposed && restoreWindow) await win.setFullscreen(false)
            else expanded.value = true
        }
        host.value?.focus({ preventScroll: true })
    } catch {
        message.value = 'Không đổi được chế độ toàn màn hình. Hãy thử lại.'
    } finally {
        switching = false
    }
}

function onKey(event: KeyboardEvent) {
    if (guideDialog.value?.open) return
    if (expanded.value) wakeControls()
    if (event.ctrlKey && event.key.toLowerCase() === 'k' && snapshot.value && !graphicsError.value) {
        event.preventDefault()
        if (focusMode.value) focusOnly(false)
        if (!deepMenu.value) void toggleDeepMenu()
        else deepInput.value?.select()
        return
    }
    if (event.key === 'Escape' && focusMode.value && !expanded.value) {
        event.preventDefault()
        focusOnly(false)
        return
    }
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Escape' && deepMenu.value) {
        event.preventDefault()
        deepMenu.value = false
        host.value?.focus({ preventScroll: true })
        return
    }
    if (event.key === 'Escape' && toolPanel.value) {
        event.preventDefault()
        toolPanel.value = null
        host.value?.focus({ preventScroll: true })
        return
    }
    if (event.key === 'Escape' && timeMenu.value) {
        event.preventDefault()
        timeMenu.value = false
        clockTrigger.value?.focus({ preventScroll: true })
        return
    }
    if (event.key === 'Escape' && galaxyMenu.value) {
        event.preventDefault()
        galaxyMenu.value = false
        host.value?.focus({ preventScroll: true })
        return
    }
    if (event.key === 'Escape' && planetMenu.value) {
        event.preventDefault()
        planetMenu.value = false
        return
    }
    if (event.key === 'F11' || (event.key === 'Escape' && expanded.value)) {
        event.preventDefault()
        if (!event.repeat && (expanded.value || (snapshot.value && !graphicsError.value))) toggleFullscreen()
        return
    }
    if (!snapshot.value || graphicsError.value || !scene) return
    if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable]')) return
    const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
    const dy = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown')
    if (!dx && !dy) return
    event.preventDefault()
    scene.move(dx, dy, event.shiftKey)
    tracked.value = scene.trackedId
    deepFocus.value = scene.deepTarget
}

function stop() {
    playback++
    playing.value = false
    clearTimeout(timer)
}
function setTime(seconds: number) {
    const value = iso(seconds)
    date.value = value.slice(0, 10)
    clock.value = value.slice(11)
}
type View = Display['solar']['view']
function viewOptions(names: boolean, lines = false) {
    return { paths: true, lines, axes: false, starNames: names, constellationNames: names, deepNames: names,
        deepSky: true, labels: true, shadows: true, galaxy: true }
}
const viewSettings = {
    system: { ...viewOptions(false), target: 3, mode: 'close', lookAround: false, physical: false },
    trio: { ...viewOptions(false, true), target: 3, mode: 'alignment', lookAround: false, physical: false },
    sky: { ...viewOptions(true), target: 3, mode: 'surface', lookAround: false, physical: true },
} satisfies Record<View, ReturnType<typeof viewOptions> & Pick<Display['solar'],'target'|'mode'|'lookAround'> & {physical:boolean}>
let returnView: View = 'system'
function switchView(view: View) {
    if (solar.view === view) return
    const { target, mode, lookAround, labels, shadows } = solar
    const { paths, lines, axes, starNames, constellationNames, deepNames, deepSky, physical } = display
    Object.assign(viewSettings[solar.view], { target, mode, lookAround, labels, shadows, paths, lines, axes, starNames,
        constellationNames, deepNames, deepSky, physical, galaxy: display.galaxy.enabled })
    if (view === 'sky') returnView = solar.view
    const next = viewSettings[view]
    Object.assign(solar, { target: next.target, mode: next.mode, lookAround: next.lookAround,
        labels: next.labels, shadows: next.shadows, view })
    for (const key of ['paths','lines','axes','starNames','constellationNames','deepNames','deepSky','physical'] as const)
        display[key] = next[key]
    display.galaxy.enabled = next.galaxy
    panel.value = 'info'
    planetMenu.value = galaxyMenu.value = deepMenu.value = timeMenu.value = false
    toolPanel.value = null
    tracked.value = 0
    deepFocus.value = undefined
    host.value?.focus({ preventScroll: true })
}
let lastSolar = -Infinity
let fetchingSolar = false
async function updatePaths() {
    const seconds = stamp()
    if (!scene || fetchingSolar || !snapshot.value || surface.value || !display.paths
        || Math.abs(seconds - lastSolar) < 3 * 86400) return
    fetchingSolar = true
    try {
        const data = await invoke<SolarPath[]>('solar_paths', { request: { local: local.value } })
        if (!disposed && snapshot.value) {
            lastSolar = seconds
            scene.setSolarPaths(data)
        }
    } catch (e) {
        display.paths = false
        message.value = String(e)
    } finally {
        fetchingSolar = false
        if (!disposed && seconds !== stamp()) updatePaths()
    }
}
watch(display, () => {
    if (snapshot.value) scene?.update(snapshot.value, display)
    if (display.paths) updatePaths()
})
async function refresh() {
    const id = ++revision
    error.value = ''
    try {
        const seconds = stamp()
        if (!range.value || !Number.isFinite(seconds) || iso(seconds) !== local.value) throw 'Hãy chọn ngày và giờ hợp lệ.'
        if (seconds < range.value.first || seconds > range.value.last) throw 'Thời điểm đã chọn nằm ngoài phạm vi DE440s.'
        const { latitude, longitude } = sites[siteIndex.value]
        const data = await invoke<Snapshot>('get_astronomical_positions', { request: { local: local.value, site: { latitude, longitude } } })
        if (id !== revision || disposed) return
        snapshot.value = data
        scene?.update(data, display)
        deepFocus.value = scene?.deepTarget
        updatePaths()
    } catch (e) {
        if (id !== revision || disposed) return
        stop()
        error.value = String(e)
        snapshot.value = undefined
    }
}
function choose(current = false) {
    stop()
    message.value = ''
    if (current) setTime(now())
    snapshot.value = undefined
    if (range.value) refresh()
}
async function tick(run: number) {
    if (run !== playback || !playing.value || !range.value) return
    const t = performance.now()
    cursor += (t - previous) / 1000 * speed.value * (reverse.value ? -1 : 1)
    previous = t
    const { first, last } = range.value
    const seconds = Math.min(last, Math.max(first, reverse.value ? Math.ceil(cursor) : Math.floor(cursor)))
    const boundary = reverse.value ? cursor <= first : cursor >= last
    if (seconds !== stamp()) {
        setTime(seconds)
        await refresh()
    }
    if (run !== playback || !playing.value || disposed) return
    if (boundary) {
        stop()
        message.value = 'Đã dừng ở giới hạn dữ liệu DE440s.'
    } else timer = window.setTimeout(() => tick(run), 33)
}
function toggle() {
    if (playing.value) return stop()
    playing.value = true
    message.value = ''
    cursor = stamp()
    previous = performance.now()
    tick(++playback)
}
onMounted(async () => {
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', closeOutsideMenus)
    try {
        const coverage = await invoke<{ first: number; last: number }>('astronomy_coverage')
        if (disposed) return
        range.value = coverage
        try {
            scene = createScene(host.value!, msg => { if (!disposed) graphicsError.value = msg }, selectBody,
                width => { galaxyWidth.value = width }, findDeep, showZoom, (id, deep, key) => {
                    tracked.value = id
                    deepFocus.value = deep
                    skyKey.value = key
                })
            catalog.value = buildCatalog(scene.namedStars)
        } catch {
            graphicsError.value = 'Không khởi tạo được WebGL 2. Bạn vẫn có thể tra cứu số liệu hoặc quay về lịch.'
        }
        await refresh()
    } catch (e) {
        error.value = String(e)
    }
})
onUnmounted(() => {
    disposed = true
    clearTimeout(idleTimer)
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('pointerdown', closeOutsideMenus)
    if (expanded.value && restoreWindow) void getCurrentWindow().setFullscreen(false)
    stop()
    scene?.dispose()
})
</script>

<template>
    <div class="wrap sky" :class="{ 'focus-only': focusMode, 'side-hidden': collapsed }">
        <div class="sky-heading">
            <Teleport defer :to="expanded ? '#view-slot' : '#sky-navigation'">
                <nav class="view-tabs" aria-label="Chế độ quan sát">
                    <button :aria-pressed="solar.view === 'system'" @click="switchView('system')">
                        <Orbit :size="16" />Hệ Mặt Trời
                    </button>
                    <button :aria-pressed="trio" @click="switchView('trio')">
                        <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6">
                            <circle cx="5.5" cy="10" r="4" /><circle cx="14" cy="12.5" r="2.7" /><circle cx="17" cy="5" r="1.4" />
                        </svg>Ba thiên thể
                    </button>
                    <button :aria-pressed="localSky" @click="switchView('sky')">
                        <Telescope :size="16" />Ngắm bầu trời
                    </button>
                </nav>
            </Teleport>
            <div id="finder-slot"></div>
            <button @click="openGuide('help')"><CircleHelp :size="16" />Trợ giúp</button>
            <button @click="openGuide('sources')"><Database :size="16" />Nguồn dữ liệu</button>
            <button :disabled="!snapshot || !!graphicsError" @click="focusOnly(true)"><Focus :size="16" />Tập trung</button>
            <button :aria-expanded="!collapsed" :title="collapsed ? 'Mở bảng bên phải' : 'Thu gọn bảng bên phải'"
                :aria-label="collapsed ? 'Mở bảng bên phải' : 'Thu gọn bảng bên phải'" @click="collapsed = !collapsed">
                <PanelRightOpen v-if="collapsed" :size="18" /><PanelRightClose v-else :size="18" />
            </button>
        </div>
        <div class="sky-body">
            <div class="viewport card" :class="{ expanded, 'controls-idle': expanded && controlsIdle && snapshot && !graphicsError }"
                @pointermove="wakeControls" @pointerdown.capture="wakeControls" @pointerup="wakeControls"
                @wheel.capture="onWheel" @focusin="wakeControls" @change="wakeControls">
                <div id="view-slot"></div>
                <div ref="host" class="space" tabindex="0" aria-label="Góc nhìn 3D"
                    @pointerdown="planetMenu = false; host?.focus({ preventScroll: true })"
                    :class="{ invisible: !snapshot || graphicsError }"></div>
                <div v-if="error || graphicsError || !snapshot" class="sky-status" role="status">
                    {{ error || graphicsError || 'Đang đọc dữ liệu thiên văn…' }}
                    <small v-if="error && range">{{ interval }} (UTC+7)</small>
                </div>
                <div v-else-if="solar.lookAround" class="camera solar-camera">
                    <button @click="lookAround">
                        <ArrowLeft :size="15" />Trở lại
                    </button>
                    <select aria-label="Hướng nhìn" @change="aim">
                        <option value="" disabled selected>Hướng nhìn</option>
                        <option value="galaxy">Tâm Ngân Hà</option>
                        <optgroup label="Thiên thể không gian sâu">
                            <option v-for="obj in deepCatalog" :key="obj.code" :value="obj.code">{{ obj.code }} · {{ obj.name }}</option>
                        </optgroup>
                        <optgroup label="Thiên thể">
                            <option v-for="id in aimTargets" :key="id" :value="id">{{ specs[id].name }}</option>
                        </optgroup>
                        <optgroup label="Chòm sao">
                            <option v-for="[code, names] in regions" :key="code" :value="code">{{ names[1] }}
                                ({{ names[0] }})</option>
                        </optgroup>
                    </select>
                    <button aria-label="Đặt lại camera" title="Đặt lại camera" @click="resetCamera">
                        <Crosshair :size="16" />
                    </button>
                </div>
                <div v-else-if="!localSky" class="camera solar-camera">
                    <template v-if="trio">
                        <button :aria-pressed="solar.mode === 'alignment'" @click="selectBody(3, 'alignment')">Tổng quan</button>
                        <button v-for="id in [3, 301, 10]" :key="id" @click="selectBody(id)"
                            :aria-pressed="solar.target === id && solar.mode === 'close'">{{ specs[id].name }}</button>
                        <button :aria-pressed="solar.mode === 'night'" @click="selectBody(3, 'night')">Mặt đêm</button>
                    </template>
                    <template v-else>
                    <button :aria-pressed="!solar.target" @click="selectBody(0)">Tổng quan</button>
                    <select aria-label="Chọn thiên thể" :value="solar.target"
                        @change="selectBody(Number(($event.target as HTMLSelectElement).value))">
                        <option :value="0">Chọn thiên thể</option>
                        <option v-for="id in primaries" :key="id" :value="id">{{ specs[id].name }}</option>
                        <optgroup v-if="moons.length" label="Vệ tinh">
                            <option v-for="id in moons" :key="id" :value="id">{{ specs[id].name }}</option>
                        </optgroup>
                    </select>
                    <button v-if="solar.target" :aria-pressed="solar.mode === 'close'" @click="solar.mode = 'close'">Cận
                        cảnh</button>
                    <button v-if="moons.length" :aria-pressed="solar.mode === 'family'"
                        @click="selectBody(family, 'family')">Vệ tinh</button>
                    <button v-if="solar.target && solar.target !== 10" :aria-pressed="surface"
                        @click="solar.target === 3 ? switchView('sky') : selectBody(solar.target, 'surface')">Bề mặt</button>
                    </template>
                    <button v-if="!surface" class="look-around" aria-label="Nhìn quanh"
                        title="Nhìn quanh từ vị trí hiện tại" @click="lookAround">
                        <Compass :size="16" />Nhìn quanh
                    </button>
                    <button aria-label="Đặt lại camera" title="Đặt lại camera" @click="resetCamera">
                        <Crosshair :size="16" />
                    </button>
                </div>
                <div v-else-if="localSky && horizon" class="camera local-camera">
                    <button v-if="expanded" @click="switchView(returnView)">
                        <Orbit :size="14" />Không gian
                    </button>
                    <button @click="planetMenu = false; scene?.look('horizon')">Chân trời</button>
                    <button @click="planetMenu = false; scene?.look('zenith')">Thiên đỉnh</button>
                    <button v-for="(label, key) in skyTargets" :key="key" :disabled="horizon[key].altitude < 0"
                        :title="horizon[key].altitude < 0 ? 'Tâm dưới chân trời' : 'Phóng gần và bám theo ' + label"
                        @click="planetMenu = false; scene?.look(key)">{{ label }}</button>
                    <button :aria-expanded="planetMenu" @click="planetMenu = !planetMenu">
                        <Orbit :size="14" />Hành tinh
                    </button>
                    <button aria-label="Đặt lại camera" title="Đặt lại camera" @click="planetMenu = false; resetCamera()">
                        <Crosshair :size="16" />
                    </button>
                    <section v-if="planetMenu" class="planet-menu" aria-label="Các hành tinh">
                        <div class="planet-row"><span>Hành tinh</span><span>Phương vị</span><span>Độ cao</span><span>Cấp
                                V</span></div>
                        <button v-for="{ p, blocked, status } in planetList" :key="p.name" class="planet-row"
                            :disabled="!!blocked" :data-testid="'planet-' + p.name" @click="trackPlanet(p)"
                            :title="planetLabel(p.name) + ' · ' + planetDistance(p)">
                            <span>{{ planetInfo[p.name][0] }}<small>{{ status }}</small></span>
                            <span>{{ p.azimuth.toFixed(1) }}°</span><span>{{ p.altitude.toFixed(1) }}°</span>
                            <b>{{ p.magnitude.toFixed(2) }}</b>
                        </button>
                        <p>Cấp V càng nhỏ, hành tinh càng sáng. Chọn một hàng để phóng gần và bám theo.</p>
                    </section>
                </div>
                <button v-if="focusMode" class="leave-focus" @click="focusOnly(false)"><X :size="16" />Thoát tập trung · Esc</button>
                <Teleport defer to="#finder-slot" :disabled="expanded">
                    <div v-if="snapshot && !graphicsError" class="galaxy-control">
                        <button class="galaxy-trigger" aria-label="Dải Ngân Hà" title="Dải Ngân Hà"
                            :aria-expanded="galaxyMenu" :aria-controls="galaxyMenu ? 'galaxy-panel' : undefined"
                            @click="galaxyMenu = !galaxyMenu; planetMenu = false; deepMenu = false; belowHorizon = false">
                            <Stars :size="19" /><span>Ngân Hà</span>
                        </button>
                        <button class="galaxy-trigger deep-trigger" aria-label="Tìm thiên thể" aria-keyshortcuts="Control+k"
                            title="Tìm thiên thể (Ctrl + K)" :aria-expanded="deepMenu" @click="toggleDeepMenu">
                            <Search :size="17" />
                            <template v-if="!expanded"><span>Tìm hành tinh, sao, chòm sao…</span><kbd>Ctrl K</kbd></template>
                        </button>
                        <section v-if="deepMenu" id="deep-panel" aria-label="Tìm thiên thể">
                            <div class="galaxy-heading">
                                <strong>Tìm thiên thể</strong>
                                <button aria-label="Đóng tìm kiếm" @click="toggleDeepMenu"><X :size="16" /></button>
                            </div>
                            <input ref="deepInput" type="search" v-model="deepQuery" placeholder="Orion, M31, Sao Thổ…"
                                aria-label="Tìm theo tên hoặc mã" @keydown.enter.prevent="goToResult(resultIndex)"
                                @keydown.down.prevent="stepResult(1)" @keydown.up.prevent="stepResult(-1)">
                            <p v-if="localSky && horizon && horizon.sun.altitude >= -4">Trời còn sáng. Chọn giờ ban đêm để quan sát rõ hơn.</p>
                            <div v-if="results.length" class="deep-list">
                                <button v-for="({ item, note, disabled }, i) in results" :id="'match-' + i"
                                    :key="item.key" :data-code="item.key" :class="{ current: i === resultIndex }"
                                    :disabled="disabled" @click="goToResult(i)">
                                    <span>{{ item.name }}<small>{{ item.detail }}{{ note ? ' · ' + note : '' }}</small></span>
                                    <Crosshair v-if="!disabled" :size="15" />
                                </button>
                            </div>
                            <p v-else>Không tìm thấy thiên thể phù hợp.</p>
                        </section>
                        <section v-if="galaxyMenu" id="galaxy-panel" aria-label="Hiển thị Dải Ngân Hà">
                            <div class="galaxy-heading">
                                <strong>Dải Ngân Hà</strong>
                                <button aria-label="Đóng tùy chọn Ngân Hà" @click="galaxyMenu = false">
                                    <X :size="16" />
                                </button>
                            </div>
                            <p v-if="galaxyWidth < 0">Không tải được bản đồ Gaia. Các sao riêng lẻ vẫn hiển thị.</p>
                            <template v-else>
                                <label class="galaxy-line">
                                    <input type="checkbox" v-model="display.galaxy.enabled" aria-label="Hiện Dải Ngân Hà">
                                    Hiển thị
                                    <small>Gaia EDR3 · {{ galaxyWidth ? (galaxyWidth / 1000) + 'K' : 'Đang tải…' }}</small>
                                </label>
                                <div class="galaxy-modes">
                                    <button :aria-pressed="!display.galaxy.longExposure" :disabled="!display.galaxy.enabled"
                                        @click="display.galaxy.longExposure = false">Mắt thường</button>
                                    <button :aria-pressed="display.galaxy.longExposure" :disabled="!display.galaxy.enabled"
                                        @click="display.galaxy.longExposure = true">Phơi sáng dài</button>
                                </div>
                                <label>Cường độ <b>{{ display.galaxy.intensity }}%</b>
                                    <input type="range" min="10" max="200" step="5" aria-label="Cường độ Ngân Hà"
                                        :disabled="!display.galaxy.enabled" v-model.number="display.galaxy.intensity">
                                </label>
                                <p v-if="centreAltitude !== null">
                                    Tâm Ngân Hà {{ centreAltitude < 0 ? 'dưới' : 'trên' }} chân trời
                                    {{ Math.abs(centreAltitude).toFixed(1) }}°.
                                    <template v-if="horizon && horizon.sun.altitude >= -4"> Trời còn quá sáng.</template>
                                </p>
                                <p v-else-if="belowHorizon">Tâm Ngân Hà đang dưới chân trời.</p>
                                <button class="galaxy-find" :disabled="centreAltitude !== null && centreAltitude < 0"
                                    @click="findGalaxy">
                                    <Crosshair :size="15" />Tìm tâm Ngân Hà
                                </button>
                            </template>
                        </section>
                    </div>
                </Teleport>
                <div v-if="expanded && snapshot && !graphicsError" class="fullscreen-tools">
                    <button title="Tùy chỉnh hiển thị" aria-label="Tùy chỉnh hiển thị"
                        :aria-expanded="toolPanel === 'display'" aria-controls="display-panel" @click="toggleTool('display')">
                        <SlidersHorizontal :size="18" />
                    </button>
                    <button title="Thông tin thiên thể" aria-label="Thông tin thiên thể"
                        :aria-expanded="toolPanel === 'info'" aria-controls="body-panel" @click="toggleTool('info')">
                        <Info :size="19" />
                    </button>
                    <section v-if="toolPanel === 'display'" id="display-panel" aria-label="Tùy chỉnh hiển thị">
                        <div class="galaxy-heading">
                            <strong>Tùy chỉnh hiển thị</strong>
                            <button aria-label="Đóng tùy chỉnh" @click="toolPanel = null"><X :size="16" /></button>
                        </div>
                        <CameraOptions :display="display" :orbiting="orbiting" />
                        <template v-if="orbiting">
                            <FovControl v-model="fov" />
                            <label v-for="(label, key) in orbitOptions" :key="key">
                                {{ label }}<input type="checkbox" v-model="display[key]">
                            </label>
                        </template>
                        <p v-else>Quay lại góc nhìn quỹ đạo để chỉnh tỷ lệ, quỹ đạo, đường đo và trục tọa độ.</p>
                        <label v-if="localSky">Tên hành tinh<input type="checkbox" v-model="display.planetNames"></label>
                        <label v-else>Tên thiên thể<input type="checkbox" v-model="solar.labels"></label>
                        <label>Tên sao sáng<input type="checkbox" v-model="display.starNames"></label>
                        <label>Tên chòm sao<input type="checkbox" v-model="display.constellationNames"></label>
                        <label>Thiên thể không gian sâu<input type="checkbox" v-model="display.deepSky"></label>
                        <label>Tên vật thể sâu<input type="checkbox" :disabled="!display.deepSky" v-model="display.deepNames"></label>
                        <label>Bóng đổ<input type="checkbox" v-model="solar.shadows"></label>
                    </section>
                    <section v-else-if="toolPanel === 'info' && deepInfo" id="body-panel" aria-label="Thông tin thiên thể">
                        <div class="galaxy-heading">
                            <strong>{{ deepInfo.code }} · {{ deepInfo.name }}</strong>
                            <button aria-label="Đóng thông tin" @click="toolPanel = null"><X :size="16" /></button>
                        </div>
                        <dl class="body-motion">
                            <div><dt>Xích kinh (ICRS)</dt><dd>{{ angleText(deepInfo.ra) }}</dd></div>
                            <div><dt>Xích vĩ (ICRS)</dt><dd>{{ angleText(deepInfo.dec) }}</dd></div>
                            <div><dt>Kích thước góc</dt><dd>{{ sizeText(deepInfo) }}</dd></div>
                            <div><dt>Độ sáng biểu kiến</dt><dd>{{ deepInfo.mag.toLocaleString('vi-VN') }} mag</dd></div>
                        </dl>
                        <p>Cấp sao V tính cho toàn bộ thiên thể. Ảnh DSS2 được tăng sáng khi phóng gần.</p>
                    </section>
                    <section v-else-if="toolPanel === 'info' && skyInfo" id="body-panel" aria-label="Thông tin thiên thể">
                        <div class="galaxy-heading">
                            <strong>{{ skyInfo.name }}</strong>
                            <button aria-label="Đóng thông tin" @click="toolPanel = null"><X :size="16" /></button>
                        </div>
                        <p>{{ skyInfo.detail }}</p>
                    </section>
                    <section v-else-if="bodyInfo" id="body-panel" aria-label="Thông tin thiên thể">
                        <div class="galaxy-heading">
                            <strong>{{ bodyInfo.name }}</strong>
                            <button aria-label="Đóng thông tin" @click="toolPanel = null"><X :size="16" /></button>
                        </div>
                        <p>Khoảng cách và vận tốc so với {{ bodyInfo.reference }}</p>
                        <dl class="body-motion">
                            <div><dt>Khoảng cách</dt><dd>{{ bodyInfo.distance }}</dd></div>
                            <div><dt>Vận tốc</dt><dd>{{ bodyInfo.speed }}</dd></div>
                            <div><dt>Độ sáng biểu kiến</dt><dd>{{ bodyInfo.brightness }}</dd></div>
                        </dl>
                        <p>Cấp sao V ước tính từ {{ bodyInfo.observer }}. Giá trị càng nhỏ, thiên thể càng sáng.</p>
                        <p v-if="bodyInfo.status">{{ bodyInfo.status }} tại điểm quan sát.</p>
                        <BodyPhysics :body-id="bodyInfo.id" />
                    </section>
                </div>
                <button v-if="expanded || (snapshot && !graphicsError)" class="fullscreen" :aria-label="fullscreenLabel"
                    :title="fullscreenLabel + ' (F11)'" aria-keyshortcuts="F11" @click="toggleFullscreen">
                    <Minimize v-if="expanded" :size="19" />
                    <Maximize v-else :size="19" />
                </button>
                <div v-show="expanded" class="sky-clock">
                    <button ref="clockTrigger" class="clock-trigger" aria-label="Điều chỉnh thời gian"
                        title="Điều chỉnh thời gian" aria-controls="time-controls" :aria-expanded="timeMenu"
                        @click="toggleTimeMenu">
                        <Clock3 :size="17" />
                        <span>{{ clockText }} · UTC+7
                            <small>{{ reverse ? 'Chạy ngược' : 'Chạy xuôi' }} · {{ speedText }} / giây</small>
                        </span>
                        <ChevronUp :size="15" />
                    </button>
                    <button class="clock-play" :disabled="!snapshot" :aria-label="playing ? 'Tạm dừng' : 'Phát'"
                        :title="playing ? 'Tạm dừng' : 'Phát'" @click="toggle">
                        <Pause v-if="playing" :size="16" />
                        <Play v-else :size="16" />
                    </button>
                    <div id="clock-panel"></div>
                </div>
                <div v-if="snapshot && !graphicsError" class="zoom-level" aria-label="Mức thu phóng" role="group">
                    <ZoomIn :size="15" aria-hidden="true" />
                    <strong>{{ zoomText }}</strong>
                    <span v-if="orbiting" class="zoom-fov">FOV {{ fov }}°</span>
                    <span v-if="zoomBody">{{ zoomBody }}</span>
                </div>
                <div v-if="solar.lookAround && snapshot && !graphicsError" class="space-hint">
                    <span>Nhìn quanh · {{ trio ? 'Ba thiên thể' : solar.target ? specs[solar.target].name : 'Tổng quan' }}</span>
                    <span v-if="expanded">Kéo để đổi hướng · Cuộn theo con trỏ · Nhấp đúp vào thiên thể để bám theo</span>
                </div>
                <div v-else-if="!earthDetail && snapshot && !graphicsError" class="space-hint solar-hint">
                    <span>{{ solar.target ? specs[solar.target].name : 'Hệ Mặt Trời' }} ·
                        {{ surface ? 'Góc nhìn từ bề mặt · ' + solar.latitude + '° vĩ độ · ' + solar.longitude + '° kinh độ' :
                            display.physical ? 'Tỷ lệ thật' : 'Khoảng cách nén · Kích thước phóng đại' }}</span>
                    <span v-if="expanded">Kéo để xoay · Cuộn theo con trỏ · Nhấp đúp vào thiên thể để đặt tâm{{ expanded ? ' · Esc để thoát' : '' }}</span>
                </div>
                <div v-else-if="localSky && snapshot && !graphicsError" class="local-site">
                    <Compass :size="15" />{{ sites[siteIndex].name }}
                    <span v-if="expanded && message">{{ message }}</span>
                </div>
                <div v-else-if="snapshot && !graphicsError" class="space-hint">
                    <span v-if="expanded && message">{{ message }}</span>
                    <div v-if="display.exposure === 'map' && solar.target === 3" class="lux-key">
                        <b>Độ rọi ánh trăng · lx</b>
                        <i></i>
                        <div><span>0,0001</span><span>0,001</span><span>0,01</span><span>0,1</span><span>1</span></div>
                    </div>
                    <span v-if="light && light.shadow.kind !== 'none'">{{ eclipseNames[light.shadow.kind] }}</span>
                    <span>{{ display.physical ? 'Tỷ lệ thật · Chọn thiên thể để nhìn gần' : 'Khoảng cách nén · Kích thước phóng đại' }}</span>
                    <span v-if="expanded">Kéo để xoay · Cuộn theo con trỏ · Nhấp đúp vào thiên thể để đặt tâm</span>
                    <span v-if="expanded">Shift + mũi tên hoặc kéo chuột phải để di chuyển{{ expanded ? ' · Esc để thoát' : '' }}</span>
                </div>
            </div>
            <aside v-if="!expanded && !collapsed && !focusMode" class="sky-info card" aria-label="Bảng điều khiển">
                <nav class="inspector-tabs" aria-label="Bảng bên phải">
                    <button :aria-pressed="panel === 'info'" @click="panel = 'info'"><Info :size="15" />Thông tin</button>
                    <button :aria-pressed="panel === 'display'" @click="panel = 'display'"><SlidersHorizontal :size="15" />Hiển thị</button>
                    <button :aria-pressed="panel === 'camera'" @click="panel = 'camera'"><Camera :size="15" />Camera</button>
                </nav>
                <section v-if="panel === 'info'" class="inspector" aria-label="Thông tin thiên thể">
                    <template v-if="deepInfo">
                        <h2>{{ deepInfo.code }} · {{ deepInfo.name }}</h2>
                        <dl class="body-motion">
                            <div><dt>Xích kinh (ICRS)</dt><dd>{{ angleText(deepInfo.ra) }}</dd></div>
                            <div><dt>Xích vĩ (ICRS)</dt><dd>{{ angleText(deepInfo.dec) }}</dd></div>
                            <div><dt>Kích thước góc</dt><dd>{{ sizeText(deepInfo) }}</dd></div>
                            <div><dt>Độ sáng biểu kiến</dt><dd>{{ deepInfo.mag.toLocaleString('vi-VN') }} mag</dd></div>
                        </dl>
                        <p>Cấp sao V tính cho toàn bộ thiên thể. Ảnh DSS2 được tăng sáng khi phóng gần.</p>
                    </template>
                    <template v-else-if="skyInfo">
                        <h2>{{ skyInfo.name }}</h2>
                        <p>{{ skyInfo.detail }}</p>
                    </template>
                    <template v-else-if="!solar.target && !tracked">
                        <h2>Hệ Mặt Trời</h2>
                            <p>Chọn một thiên thể để xem cận cảnh. Khoảng cách và vận tốc bên dưới tính so với Mặt Trời.</p>
                            <div class="system-list">
                                <div><span>Thiên thể</span><span>AU</span><span>km/s</span></div>
                                <button v-for="b in overview" :key="b.id" :data-testid="'system-' + b.id"
                                    @click="selectBody(b.id)">
                                    <strong>{{ specs[b.id].name }}</strong>
                                    <span>{{ (size(b.position) / AU).toFixed(3) }}</span><span>{{ size(b.velocity).toFixed(2) }}</span>
                                </button>
                            </div>
                    </template>
                    <template v-else-if="bodyInfo && (!localSky || tracked)">
                        <div class="body-title">
                            <i aria-hidden="true" :style="{
                                backgroundColor: '#' + specs[bodyInfo.id].color.toString(16).padStart(6,'0'),
                                backgroundImage: specs[bodyInfo.id].map ? 'url(' + specs[bodyInfo.id].map + ')' : undefined
                            }"></i>
                            <div>
                                <h2>{{ bodyInfo.name }}</h2>
                                <p>{{ catalog.find(item => item.key === String(bodyInfo?.id))?.detail }}</p>
                            </div>
                        </div>
                        <BodyPhysics :body-id="bodyInfo.id" part="basic" />
                        <h3>Chuyển động so với {{ bodyInfo.reference }}</h3>
                        <dl class="body-motion">
                            <div><dt>Khoảng cách</dt><dd>{{ bodyInfo.distance }}</dd></div>
                            <div><dt>Vận tốc</dt><dd>{{ bodyInfo.speed }}</dd></div>
                        </dl>
                        <h3>Quan sát từ {{ bodyInfo.observer }}</h3>
                        <dl>
                            <div><dt>Độ sáng biểu kiến</dt><dd>{{ bodyInfo.brightness }}</dd></div>
                        </dl>
                        <p v-if="bodyInfo.status">{{ bodyInfo.status }} tại điểm quan sát.</p>
                        <details class="orbit-data">
                            <summary>Thông số kỹ thuật</summary>
                            <BodyPhysics :body-id="bodyInfo.id" part="more" />
                            <dl>
                                <div><dt>Bán kính mô hình</dt><dd>{{ specs[bodyInfo.id].radius.toLocaleString('vi-VN') }} km</dd></div>
                                <div v-if="snapshot && (bodyInfo.id <= 9 || bodyInfo.id === 301)">
                                    <dt>Bức xạ Mặt Trời</dt>
                                    <dd>{{ solarFlux }} W/m²</dd>
                                </div>
                            </dl>
                            <p>Cấp sao V càng nhỏ, thiên thể càng sáng.</p>
                        </details>
                    </template>
                    <template v-if="!localSky && !trio && solar.target && !solar.lookAround">
                        <div v-if="surface" class="solar-site">
                            <p>{{ family >= 5 && family <= 8 && solar.target < 100 ? 'Điểm nhìn giả định trên đỉnh mây.' : 'Chân trời lý tưởng, bỏ qua khí quyển.' }}
                            </p>
                            <label>Vĩ độ {{ solar.latitude }}°<input type="range" min="-90" max="90"
                                    v-model.number="solar.latitude"></label>
                            <label>Kinh độ đông {{ solar.longitude }}°<input type="range" min="-180" max="180"
                                    v-model.number="solar.longitude"></label>
                        </div>
                        <template v-if="moons.length && family !== 3">
                            <h2>Hệ {{ specs[family].name }}</h2>
                            <div class="sat-select">
                                <button v-for="id in [family, ...moons]" :key="id" :aria-pressed="solar.target === id"
                                    @click="selectBody(id)">{{ specs[id].name }}</button>
                            </div>
                            <p v-if="family !== 3">Vị trí vệ tinh nội suy từ JPL Horizons · Bề mặt minh họa.</p>
                        </template>
                        <button v-if="family !== 3" class="panel-action" @click="selectBody(3)">
                            <Orbit :size="16" />Về Trái Đất
                        </button>
                    </template>
                    <details v-if="earthDetail" :key="solar.view" :open="trio || localSky" class="orbit-data">
                        <summary>{{ localSky ? 'Điểm quan sát và ánh trăng' : 'Pha Mặt Trăng và độ rọi' }}</summary>
                        <div class="lunar-content">
                            <div class="phase">
                                <svg viewBox="0 0 100 100" width="74" height="74" aria-hidden="true">
                                    <circle cx="50" cy="50" r="48" fill="#25334a" />
                                    <g v-if="snapshot"
                                        :transform="snapshot.elongation > 180 ? 'translate(100 0) scale(-1 1)' : ''">
                                        <path d="M50 2 A48 48 0 0 1 50 98Z" fill="#ffdf98" />
                                        <ellipse cx="50" cy="50" :rx="48 * Math.abs(lit)" ry="48"
                                            :fill="lit > 0 ? '#ffdf98' : '#25334a'" />
                                    </g>
                                </svg>
                                <div><strong>{{ snapshot ? phase : '—' }}</strong>
                                    <span>{{ snapshot ? (100 * snapshot.illuminated).toFixed(1) + '% theo pha · ' + snapshot.lighting.phase_deg.toFixed(1) + '°' : 'Chưa có dữ liệu' }}</span>
                                </div>
                            </div>
                            <section class="photometry" aria-label="Độ rọi ánh trăng">
                                <div class="reading">
                                    <select v-model="siteIndex" aria-label="Điểm quan sát" @change="choose()">
                                        <option v-for="(site, i) in sites" :key="site.name" :value="i">{{ site.name }}</option>
                                    </select>
                                    <strong data-testid="local-lux">{{ light ? lux(light.horizontal_lux) : '—' }}</strong>
                                </div>
                                <div v-if="sites[siteIndex] === customSite" class="solar-site">
                                    <label>Vĩ độ {{ customSite.latitude }}°<input type="range" min="-90" max="90" step="0.01"
                                            v-model.number="customSite.latitude" @change="choose()"></label>
                                    <label>Kinh độ {{ customSite.longitude }}°<input type="range" min="-180" max="180"
                                            step="0.01" v-model.number="customSite.longitude" @change="choose()"></label>
                                </div>
                                <button v-if="localSky" class="switch-sky" @click="switchView(returnView)">
                                    <Orbit :size="16" />Trở về không gian
                                </button>
                                <template v-if="light">
                                    <div v-if="!localSky" class="reading"><span>Độ cao Mặt
                                            Trăng</span><b>{{ light.altitude_deg.toFixed(1) }}°</b></div>
                                    <div v-if="!localSky" class="reading"
                                        :title="coordinate(light.sublunar_lat, 'lat') + ' · ' + coordinate(light.sublunar_lon, 'lon')">
                                        <span>Tại điểm dưới trăng</span><b
                                            data-testid="zenith-lux">{{ lux(light.zenith_lux) }}</b>
                                    </div>
                                    <p v-if="light.shadow.kind !== 'none'" class="eclipse">
                                        {{ eclipseNames[light.shadow.kind] }} · Còn
                                        {{ (light.shadow.transmission * 100).toFixed(2) }}% ánh trăng
                                    </p>
                                    <p v-else-if="light.altitude_deg <= 0">Mặt Trăng dưới chân trời tại
                                        {{ sites[siteIndex].name }}.
                                    </p>
                                    <p v-else>Độ rọi trên mặt ngang, bỏ qua khí quyển và mây.</p>
                                </template>
                            </section>
                        </div>
                    </details>
                    <template v-if="localSky">
                        <h2>
                            <Compass />Vị trí trên bầu trời
                        </h2>
                        <div class="sights">
                            <div><span>Thiên thể</span><span>Phương vị</span><span>Độ cao</span></div>
                            <template v-if="horizon">
                                <div v-for="(label, key) in skyTargets" :key="key" :data-testid="'sight-' + key">
                                    <b>{{ label }}</b><b>{{ horizon[key].azimuth.toFixed(1) }}°</b>
                                    <b>{{ horizon[key].altitude.toFixed(1) }}°</b>
                                </div>
                            </template>
                            <p>0° là hướng Bắc, 90° là hướng Đông. Độ cao âm nghĩa là tâm thiên thể ở dưới chân trời.
                            </p>
                        </div>
                    </template>
                    <details v-else-if="earthDetail" :key="'dist-' + solar.view" :open="trio" class="orbit-data">
                        <summary>Khoảng cách giữa ba thiên thể</summary>
                            <dl>
                                <div v-for="[label, value] in distances" :key="label">
                                    <dt>{{ label }}</dt>
                                    <dd>{{ km.format(value) }} km</dd>
                                </div>
                        </dl>
                    </details>
                    <details v-if="snapshot" class="orbit-data">
                        <summary>Thời gian thiên văn</summary>
                        <dl><div><dt>Ngày Julius (TDB)</dt><dd>{{ snapshot.jd_tdb.toFixed(6) }}</dd></div></dl>
                    </details>
                </section>
                <section v-else-if="panel === 'display'" class="inspector" aria-label="Tùy chỉnh hiển thị">
                    <template v-if="orbiting">
                        <h3>Quỹ đạo và tỷ lệ</h3>
                        <div class="sky-options">
                            <label v-for="(label, key) in orbitOptions" :key="key">
                                <input type="checkbox" v-model="display[key]">{{ label }}
                            </label>
                        </div>
                    </template>
                    <h3>Chú thích</h3>
                    <div class="sky-options">
                        <label v-if="localSky"><input type="checkbox" v-model="display.planetNames">Tên hành tinh</label>
                        <label v-else><input type="checkbox" v-model="solar.labels">Tên thiên thể</label>
                        <label><input type="checkbox" v-model="display.starNames">Tên sao sáng</label>
                        <label><input type="checkbox" v-model="display.constellationNames">Tên chòm sao</label>
                        <label><input type="checkbox" v-model="display.deepNames" :disabled="!display.deepSky">Tên vật thể sâu</label>
                    </div>
                    <h3>Bầu trời</h3>
                    <div class="sky-options">
                        <label class="deep-option"><input type="checkbox" v-model="display.deepSky">Thiên thể không gian sâu</label>
                        <label><input type="checkbox" v-model="display.galaxy.enabled">Dải Ngân Hà</label>
                        <button class="galaxy-adjust" @click="galaxyMenu = true; belowHorizon = false">Độ sáng <ChevronRight :size="14" /></button>
                        <label v-if="!localSky"><input type="checkbox" v-model="solar.shadows">Bóng đổ</label>
                    </div>
                    <template v-if="earthDetail && !localSky">
                        <h3>Ánh sáng Trái Đất</h3>
                        <div class="sky-options earth-light">
                            <label title="Bật hoặc tắt ánh trăng trên mô hình">
                                <input type="checkbox" v-model="display.moonlight"
                                    :disabled="!!graphicsError || display.exposure === 'map'">Ánh trăng
                            </label>
                            <button v-if="!trio" class="night-view" :disabled="!snapshot || !!graphicsError"
                                @click="selectBody(3, 'night')" :aria-pressed="solar.mode === 'night'">
                                <Crosshair :size="15" />Xem mặt đêm
                            </button>
                            <label class="exposure">Ánh sáng
                                <select v-model="display.exposure" aria-label="Ánh sáng" :disabled="!!graphicsError">
                                    <option value="enhanced">Tăng sáng ban đêm</option>
                                    <option value="physical">Tỷ lệ vật lý</option>
                                    <option value="map">Bản đồ độ rọi (lx)</option>
                                </select>
                            </label>
                        </div>
                    </template>
                </section>
                <section v-else class="inspector" aria-label="Điều khiển camera">
                    <h3>Ống kính và chuyển động</h3>
                    <CameraOptions :display="display" :orbiting="orbiting" />
                    <FovControl v-if="orbiting" v-model="fov" />
                    <p v-else>Cuộn chuột để thay đổi góc nhìn theo con trỏ.</p>
                    <p v-if="orbiting && display.projection === 'orthographic'">Trực giao giữ nguyên kích thước biểu kiến khi các vật cùng kích thước ở xa hay gần.</p>
                    <p v-else-if="(orbiting ? display.projection : display.skyProjection) === 'stereographic'">Lập thể giữ hình tròn của các thiên thể ở rìa ảnh.</p>
                    <p v-else>Phối cảnh tạo cảm giác chiều sâu. Góc nhìn rộng có thể làm thiên thể ở rìa ảnh bị kéo dài.</p>
                    <button class="panel-action" @click="resetCamera"><Crosshair :size="16" />Khôi phục góc nhìn</button>
                </section>
            </aside>
        </div>
        <Teleport defer to="#clock-panel" :disabled="!expanded">
            <div v-show="!expanded || timeMenu" id="time-controls" class="timebar card" role="group"
                aria-label="Thời gian mô phỏng">
                <strong v-if="expanded">Thời gian mô phỏng</strong>
                <label>Ngày (UTC+7)<input type="date" v-model="date" @input="stop" @change="choose()"></label>
                <label>Giờ<input type="time" step="1" v-model="clock" @input="stop" @change="choose()"></label>
                <button class="today" @click="choose(true)">
                    <Clock3 :size="16" />Hiện tại
                </button>
                <div class="transport">
                    <button class="icon" aria-label="Chạy ngược" title="Chạy ngược" :aria-pressed="reverse"
                        @click="reverse = true">
                        <ArrowLeft /><span v-if="expanded">Chạy ngược</span>
                    </button>
                    <button v-if="!expanded" class="run" :disabled="!snapshot" @click="toggle">
                        <Pause v-if="playing" :size="16" />
                        <Play v-else :size="16" />{{ playing ? 'Tạm dừng' : 'Phát' }}
                    </button>
                    <button class="icon" aria-label="Chạy xuôi" title="Chạy xuôi" :aria-pressed="!reverse"
                        @click="reverse = false">
                        <span v-if="expanded">Chạy xuôi</span>
                        <ArrowRight />
                    </button>
                </div>
                <label>Tốc độ<select v-model="speed">
                        <option v-for="[n, label] in speeds" :key="n" :value="n">{{ label }} / giây</option>
                    </select></label>
            </div>
        </Teleport>
        <p v-if="message && !expanded" class="sky-message" role="status">{{ message }}</p>
        <dialog ref="guideDialog" class="sky-guide" aria-labelledby="guide-title" @click.self="guideDialog?.close()">
            <div class="dialog-body">
                <div class="galaxy-heading">
                    <h2 id="guide-title">{{ guide === 'help' ? 'Trợ giúp quan sát' : 'Nguồn dữ liệu' }}</h2>
                    <button aria-label="Đóng" @click="guideDialog?.close()"><X :size="18" /></button>
                </div>
                <template v-if="guide === 'help'">
                    <dl>
                        <div><dt>Tìm thiên thể</dt><dd>Ctrl + K</dd></div>
                        <div><dt>Xoay hoặc đổi hướng</dt><dd>Kéo hoặc phím mũi tên</dd></div>
                        <div><dt>Di chuyển trong không gian</dt><dd>Shift + mũi tên</dd></div>
                        <div><dt>Thu phóng theo con trỏ</dt><dd>Cuộn chuột</dd></div>
                        <div><dt>Đổi góc nhìn quỹ đạo</dt><dd>Ctrl + cuộn</dd></div>
                        <div><dt>Đặt tâm hoặc bám theo</dt><dd>Nhấp đúp thiên thể</dd></div>
                        <div><dt>Toàn màn hình</dt><dd>F11</dd></div>
                        <div><dt>Thoát chế độ tập trung</dt><dd>Esc</dd></div>
                    </dl>
                    <p>Trong mục Hiển thị, bật Tỷ lệ thật để xem kích thước và khoảng cách cùng tỷ lệ. Chọn Camera để đổi phép chiếu và quán tính.</p>
                </template>
                <div v-else class="sky-footer">
                    <strong>Dữ liệu ngoại tuyến · NASA / JPL DE440s</strong>
                    <span v-if="range">{{ interval }} (UTC+7)</span>
                    <span>Sao HYG 4.1 · Astronexus · CC BY-SA 4.0</span>
                    <span>Ngân Hà · Gaia EDR3 · Kevinmloch · CC BY-SA 4.0</span>
                    <span>Ảnh DSS2 · STScI / Caltech / AAO · CDS</span>
                    <span>Diêm Vương · NASA/JHUAPL/SwRI</span>
                    <span>Bản đồ bề mặt © Solar System Scope · CC BY 4.0</span>
                </div>
            </div>
        </dialog>
    </div>
</template>

<style scoped src="./sky.css"></style>
