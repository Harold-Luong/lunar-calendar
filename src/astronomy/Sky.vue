<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { ArrowLeft, ArrowRight, Clock3, Compass, Crosshair, Maximize, Minimize, Orbit, Pause, Play, Ruler, Telescope } from 'lucide-vue-next'
import { createScene, type Display, type Snapshot } from './scene'
import { magnitudeLimit, planetDistance, planetInfo, planetLabel, type Planet } from './planets'
import { constellations } from './skyNames'
import { AU, familyOf, ids, isEarthSky, normKm, parentOf, primaries, size, specs, type SolarPath } from './systemData'

const props = defineProps<{ date: string }>()
const speeds = [
    [1, '1 giây'], [60, '1 phút'], [3600, '1 giờ'], [86400, '1 ngày'],
    [2629746, '1 tháng'], [31556952, '1 năm'],
] as const
const options = { paths: 'Quỹ đạo', lines: 'Đường đo', axes: 'Trục tọa độ', physical: 'Tỷ lệ thật' }
const display = reactive<Display>({
    starNames: true, constellationNames: true, planetNames: true,
    paths: true, lines: false, axes: false, physical: false, moonlight: true, exposure: 'enhanced',
    solar: { target: 3, mode: 'close', latitude: 0, longitude: 0, labels: true, shadows: true, lookAround: false }
})
const solar = display.solar
const regions = Object.entries(constellations).sort((a,b) => a[1][1].localeCompare(b[1][1], 'vi'))
function lookAround() {
    solar.lookAround = !solar.lookAround
    host.value?.focus({ preventScroll: true })
}
function aim(event: Event) {
    const select = event.target as HTMLSelectElement
    scene?.aim(select.value)
    select.value = ''
    host.value?.focus({ preventScroll: true })
}
const surface = computed(() => solar.mode === 'surface')
const family = computed(() => familyOf(solar.target))
const localSky = computed(() => isEarthSky(solar))
const earthDetail = computed(() => family.value === 3 && (!surface.value || localSky.value))
const moons = computed(() => ids.filter(id => id > 100 && parentOf(id) === family.value))
const skyTargets = { sun: 'Mặt Trời', moon: 'Mặt Trăng' }
const customSite = reactive({ name: 'Tùy chỉnh', latitude: 10.7769, longitude: 106.7009 })
const sites = [
    { name: 'Hà Nội', latitude: 21.0285, longitude: 105.8542 },
    { name: 'Đà Nẵng', latitude: 16.0544, longitude: 108.2022 },
    { name: 'TP. Hồ Chí Minh', latitude: 10.7769, longitude: 106.7009 },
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
const expanded = ref(false)
const fullscreenLabel = computed(() => expanded.value ? 'Thoát toàn màn hình' : 'Toàn màn hình')
let switching = false
let restoreWindow = false
let scene: ReturnType<typeof createScene> | undefined
const snapshot = shallowRef<Snapshot>()
const selected = computed(() => snapshot.value?.system.find(b => b.id === solar.target))
const overview = computed(() => snapshot.value?.system.filter(b => b.parent === 10) ?? [])
function selectBody(id: number, mode: Display['solar']['mode'] = 'close') {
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
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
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
let returnView: Pick<Display['solar'], 'target' | 'mode'> = { target: 3, mode: 'close' }
function switchView() {
    solar.lookAround = false
    if (localSky.value) {
        selectBody(returnView.target, returnView.mode)
    } else {
        returnView = { target: solar.target, mode: solar.mode }
        selectBody(3, 'surface')
    }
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
    try {
        const coverage = await invoke<{ first: number; last: number }>('astronomy_coverage')
        if (disposed) return
        range.value = coverage
        try {
            scene = createScene(host.value!, msg => { if (!disposed) graphicsError.value = msg }, selectBody)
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
    window.removeEventListener('keydown', onKey)
    if (expanded.value && restoreWindow) void getCurrentWindow().setFullscreen(false)
    stop()
    scene?.dispose()
})
</script>

<template>
    <div class="wrap sky">
        <div class="sky-heading">
            <h1>Thiên văn 3D</h1>
            <button v-if="family !== 3" class="system-switch" @click="selectBody(3)">
                <Orbit :size="17" />Về Trái Đất
            </button>
            <span><i></i> NASA / JPL · DE440s · Ngoại tuyến</span>
        </div>
        <div class="sky-body">
            <div class="viewport card" :class="{ expanded }">
                <div ref="host" class="space" tabindex="0" aria-label="Góc nhìn 3D"
                    @pointerdown="planetMenu = false; host?.focus({ preventScroll: true })"
                    :class="{ invisible: !snapshot || graphicsError }"></div>
                <div v-if="error || graphicsError || !snapshot" class="sky-status" role="status">
                    {{ error || graphicsError || 'Đang đọc dữ liệu thiên văn…' }}
                    <small v-if="error && range">{{ interval }} (UTC+7)</small>
                </div>
                <div v-else-if="solar.lookAround" class="camera solar-camera">
                    <button @click="lookAround"><ArrowLeft :size="15" />Trở lại</button>
                    <select aria-label="Hướng nhìn" @change="aim">
                        <option value="" disabled selected>Hướng nhìn</option>
                        <optgroup label="Thiên thể">
                            <option v-for="id in primaries" :key="id" :value="id">{{ specs[id].name }}</option>
                            <option v-for="id in moons" :key="id" :value="id">{{ specs[id].name }}</option>
                        </optgroup>
                        <optgroup label="Chòm sao">
                            <option v-for="[code, names] in regions" :key="code" :value="code">{{ names[1] }} ({{ names[0] }})</option>
                        </optgroup>
                    </select>
                    <button aria-label="Đặt lại camera" title="Đặt lại camera" @click="scene?.resetSolar()"><Crosshair :size="16" /></button>
                </div>
                <div v-else-if="!localSky" class="camera solar-camera">
                    <button :aria-pressed="!solar.target" @click="selectBody(0)">Toàn hệ</button>
                    <select aria-label="Chọn thiên thể" :value="solar.target" @change="selectBody(Number(($event.target as HTMLSelectElement).value))">
                        <option :value="0">Chọn thiên thể</option>
                        <option v-for="id in primaries" :key="id" :value="id">{{ specs[id].name }}</option>
                        <optgroup v-if="moons.length" label="Vệ tinh">
                            <option v-for="id in moons" :key="id" :value="id">{{ specs[id].name }}</option>
                        </optgroup>
                    </select>
                    <button v-if="solar.target" :aria-pressed="solar.mode === 'close'" @click="solar.mode = 'close'">Cận cảnh</button>
                    <button v-if="moons.length" :aria-pressed="solar.mode === 'family'"
                        @click="selectBody(family, 'family')">Vệ tinh</button>
                    <button v-if="solar.target && solar.target !== 10" :aria-pressed="surface" @click="solar.target === 3 ? switchView() : selectBody(solar.target, 'surface')">Bề mặt</button>
                    <button v-if="!surface" class="look-around" aria-label="Nhìn quanh" title="Nhìn quanh từ vị trí hiện tại" @click="lookAround"><Compass :size="16" /></button>
                    <button aria-label="Đặt lại camera" title="Đặt lại camera" @click="scene?.resetSolar()"><Crosshair :size="16" /></button>
                </div>
                <div v-else-if="localSky && horizon" class="camera local-camera">
                    <button v-if="expanded" @click="switchView"><Orbit :size="14" />Không gian</button>
                    <button @click="planetMenu = false; scene?.look('horizon')">Chân trời</button>
                    <button @click="planetMenu = false; scene?.look('zenith')">Thiên đỉnh</button>
                    <button v-for="(label, key) in skyTargets" :key="key" :disabled="horizon[key].altitude < 0"
                        :title="horizon[key].altitude < 0 ? 'Tâm dưới chân trời' : 'Phóng gần và bám theo ' + label"
                        @click="planetMenu = false; scene?.look(key)">{{ label }}</button>
                    <button :aria-expanded="planetMenu" @click="planetMenu = !planetMenu"><Orbit :size="14" />Hành tinh</button>
                    <section v-if="planetMenu" class="planet-menu" aria-label="Các hành tinh">
                        <div class="planet-row"><span>Hành tinh</span><span>Phương vị</span><span>Độ cao</span><span>Cấp V</span></div>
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
                <button v-if="expanded || (snapshot && !graphicsError)" class="fullscreen" :aria-label="fullscreenLabel"
                    :title="fullscreenLabel + ' (F11)'" aria-keyshortcuts="F11" @click="toggleFullscreen">
                    <Minimize v-if="expanded" :size="19" />
                    <Maximize v-else :size="19" />
                </button>
                <div v-if="expanded" class="sky-clock">
                    {{ format(stamp()) }} · UTC+7
                    <button v-if="snapshot" :aria-label="playing ? 'Tạm dừng' : 'Phát'" @click="toggle">
                        <Pause v-if="playing" :size="16" />
                        <Play v-else :size="16" />
                    </button>
                </div>
                <div v-if="solar.lookAround && snapshot && !graphicsError" class="space-hint">
                    <span>Nhìn quanh · {{ solar.target ? specs[solar.target].name : 'Toàn hệ' }}</span>
                    <span>Kéo để đổi hướng · Cuộn để phóng gần · Chọn hướng nhìn để tìm hành tinh hoặc chòm sao</span>
                </div>
                <div v-else-if="!earthDetail && snapshot && !graphicsError" class="space-hint solar-hint">
                    <span>{{ solar.target ? specs[solar.target].name : 'Hệ Mặt Trời' }} ·
                        {{ surface ? 'Góc nhìn từ bề mặt · ' + solar.latitude + '° vĩ độ · ' + solar.longitude + '° kinh độ' :
                            display.physical ? 'Tỷ lệ thật' : 'Khoảng cách nén · Kích thước phóng đại' }}</span>
                    <span>Kéo hoặc dùng phím mũi tên để xoay · Cuộn để thu phóng{{ expanded ? ' · Esc để thoát' : '' }}</span>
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
                    <span>Kéo hoặc dùng phím mũi tên để xoay · Cuộn để thu phóng</span>
                    <span>Shift + mũi tên hoặc kéo chuột phải để di chuyển{{ expanded ? ' · Esc để thoát' : '' }}</span>
                </div>
            </div>
            <div class="sky-info card" :class="{ 'solar-info': !earthDetail }">
                <template v-if="!earthDetail">
                    <h2><Orbit />{{ solar.target ? specs[solar.target].name : 'Hệ Mặt Trời' }}</h2>
                    <template v-if="!solar.target">
                        <p>Chọn một thiên thể để xem cận cảnh. Khoảng cách và vận tốc bên dưới tính so với Mặt Trời.</p>
                        <div class="system-list">
                            <div><span>Thiên thể</span><span>AU</span><span>km/s</span></div>
                            <button v-for="b in overview" :key="b.id" :data-testid="'system-' + b.id" @click="selectBody(b.id)">
                                <strong>{{ specs[b.id].name }}</strong>
                                <span>{{ (size(b.position)/AU).toFixed(3) }}</span><span>{{ size(b.velocity).toFixed(2) }}</span>
                            </button>
                        </div>
                    </template>
                    <template v-else>
                        <p>{{ solar.target === 10 ? 'Ngôi sao trung tâm' : solar.target === 9 ? 'Hành tinh lùn' :
                            solar.target > 100 ? 'Vệ tinh của ' + specs[family].name : 'Hành tinh' }}</p>
                        <dl>
                            <div><dt>Bán kính mô hình</dt><dd>{{ specs[solar.target].radius.toLocaleString('vi-VN') }} km</dd></div>
                            <template v-if="selected">
                                <div><dt>Đến {{ specs[selected.parent].name }}</dt><dd>{{ normKm(selected.position) }}</dd></div>
                                <div><dt>Vận tốc tương đối</dt><dd>{{ size(selected.velocity).toFixed(3) }} km/s</dd></div>
                                <div v-if="selected.parent === 10"><dt>Năng lượng Mặt Trời</dt>
                                    <dd>{{ (1361 * (AU / size(selected.position)) ** 2).toLocaleString('vi-VN', {maximumSignificantDigits: 4}) }} W/m²</dd></div>
                            </template>
                            <div v-if="snapshot"><dt>Ngày Julius (TDB)</dt><dd>{{ snapshot.jd_tdb.toFixed(6) }}</dd></div>
                        </dl>
                        <div v-if="surface" class="solar-site">
                            <p>{{ family >= 5 && family <= 8 && solar.target < 100 ? 'Điểm nhìn giả định trên đỉnh mây.' : 'Chân trời lý tưởng, bỏ qua khí quyển.' }}</p>
                            <label>Vĩ độ {{ solar.latitude }}°<input type="range" min="-90" max="90" v-model.number="solar.latitude"></label>
                            <label>Kinh độ đông {{ solar.longitude }}°<input type="range" min="-180" max="180" v-model.number="solar.longitude"></label>
                        </div>
                        <template v-if="moons.length">
                            <h2>Hệ {{ specs[family].name }}</h2>
                            <div class="sat-select">
                                <button v-for="id in [family, ...moons]" :key="id" :aria-pressed="solar.target === id" @click="selectBody(id)">{{ specs[id].name }}</button>
                            </div>
                            <p v-if="family !== 3">Vị trí vệ tinh nội suy từ JPL Horizons · Bề mặt minh họa.</p>
                        </template>
                    </template>
                </template>
                <template v-else>
                    <div v-if="!localSky && !graphicsError" class="sat-select earth-views">
                        <button :aria-pressed="solar.target === 3 && solar.mode === 'close'" @click="selectBody(3)">Trái Đất</button>
                        <button :aria-pressed="solar.target === 301" @click="selectBody(301)">Mặt Trăng</button>
                        <button :aria-pressed="solar.mode === 'alignment'" @click="selectBody(3, 'alignment')">Ba thiên thể</button>
                    </div>
                    <h2>
                        <Orbit />Pha Mặt Trăng
                    </h2>
                    <div class="phase">
                        <svg viewBox="0 0 100 100" width="74" height="74" aria-hidden="true">
                            <circle cx="50" cy="50" r="48" fill="#25334a" />
                            <g v-if="snapshot" :transform="snapshot.elongation > 180 ? 'translate(100 0) scale(-1 1)' : ''">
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
                            <label>Vĩ độ {{ customSite.latitude }}°<input type="range" min="-90" max="90" step="0.01" v-model.number="customSite.latitude" @change="choose()"></label>
                            <label>Kinh độ {{ customSite.longitude }}°<input type="range" min="-180" max="180" step="0.01" v-model.number="customSite.longitude" @change="choose()"></label>
                        </div>
                        <button class="switch-sky" :disabled="!snapshot || !!graphicsError" @click="switchView">
                            <Orbit v-if="localSky" :size="16" />
                            <Telescope v-else :size="16" />
                            {{ localSky ? 'Trở về không gian' : 'Ngắm bầu trời' }}
                        </button>
                        <template v-if="light">
                            <div v-if="!localSky" class="reading"><span>Độ cao Mặt
                                    Trăng</span><b>{{ light.altitude_deg.toFixed(1) }}°</b></div>
                            <div v-if="!localSky" class="reading"
                                :title="coordinate(light.sublunar_lat, 'lat') + ' · ' + coordinate(light.sublunar_lon, 'lon')">
                                <span>Tại điểm dưới trăng</span><b data-testid="zenith-lux">{{ lux(light.zenith_lux) }}</b>
                            </div>
                            <p v-if="light.shadow.kind !== 'none'" class="eclipse">
                                {{ eclipseNames[light.shadow.kind] }} · Còn
                                {{ (light.shadow.transmission * 100).toFixed(2) }}% ánh trăng
                            </p>
                            <p v-else-if="light.altitude_deg <= 0">Mặt Trăng dưới chân trời tại {{ sites[siteIndex].name }}.
                            </p>
                            <p v-else>Độ rọi trên mặt ngang, bỏ qua khí quyển và mây.</p>
                        </template>
                    </section>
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
                            <p>0° là hướng Bắc, 90° là hướng Đông. Độ cao âm nghĩa là tâm thiên thể ở dưới chân trời.</p>
                        </div>
                        <div class="sky-options local-options">
                            <label><input type="checkbox" v-model="display.starNames">Tên sao sáng</label>
                            <label><input type="checkbox" v-model="display.constellationNames">Tên chòm sao</label>
                            <label><input type="checkbox" v-model="display.planetNames">Tên hành tinh</label>
                            <p>Kéo hoặc dùng phím mũi tên để đổi hướng. Cuộn để thu phóng. Chọn Mặt Trời hoặc Mặt Trăng để
                                nhìn gần và bám theo.</p>
                        </div>
                    </template>
                    <template v-else>
                        <div class="sky-options earth-light">
                            <label title="Bật hoặc tắt ánh trăng trên mô hình">
                                <input type="checkbox" v-model="display.moonlight"
                                    :disabled="!!graphicsError || display.exposure === 'map'">Ánh trăng
                            </label>
                            <button class="night-view" :disabled="!snapshot || !!graphicsError"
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
                        <h2>
                            <Ruler />Khoảng cách
                        </h2>
                        <dl>
                            <div v-for="[label, value] in distances" :key="label">
                                <dt>{{ label }}</dt>
                                <dd>{{ km.format(value) }} km</dd>
                            </div>
                            <div v-if="snapshot">
                                <dt>Ngày Julius (TDB)</dt>
                                <dd>{{ snapshot.jd_tdb.toFixed(6) }}</dd>
                            </div>
                            <p v-else>Chưa có dữ liệu</p>
                        </dl>
                        <details v-if="selected" class="orbit-data">
                            <summary>Thông số {{ specs[solar.target].name }}</summary>
                            <p>Bán kính {{ specs[solar.target].radius.toLocaleString('vi-VN') }} km · Vận tốc so với {{ specs[selected.parent].name }} {{ size(selected.velocity).toFixed(3) }} km/s</p>
                            <p v-if="snapshot">Bức xạ Mặt Trời {{ (1361 * (AU / (solar.target === 3 ? snapshot.sun_earth : snapshot.sun_moon)) ** 2).toFixed(1) }} W/m²</p>
                        </details>
                    </template>
                </template>
                <div v-if="!localSky" class="sky-options orbital-options">
                    <template v-if="!surface && !solar.lookAround">
                        <label v-for="(label, key) in options" :key="key">
                            <input type="checkbox" v-model="display[key]" :disabled="!!graphicsError">{{ label }}
                        </label>
                    </template>
                    <label><input type="checkbox" :disabled="!!graphicsError" v-model="solar.labels">Tên thiên thể</label>
                    <label><input type="checkbox" :disabled="!!graphicsError" v-model="solar.shadows">Bóng đổ</label>
                    <label><input type="checkbox" :disabled="!!graphicsError" v-model="display.starNames">Tên sao sáng</label>
                    <label><input type="checkbox" :disabled="!!graphicsError" v-model="display.constellationNames">Tên chòm sao</label>
                </div>
            </div>
        </div>
        <div class="timebar card">
            <label>Ngày (UTC+7)<input type="date" v-model="date" @input="stop" @change="choose()"></label>
            <label>Giờ<input type="time" step="1" v-model="clock" @input="stop" @change="choose()"></label>
            <button class="today" @click="choose(true)">
                <Clock3 :size="16" />Hiện tại
            </button>
            <div class="transport">
                <button class="icon" aria-label="Chạy ngược" title="Chạy ngược" :aria-pressed="reverse"
                    @click="reverse = true">
                    <ArrowLeft />
                </button>
                <button class="run" :disabled="!snapshot" @click="toggle">
                    <Pause v-if="playing" :size="16" />
                    <Play v-else :size="16" />{{ playing ? 'Tạm dừng' : 'Phát' }}
                </button>
                <button class="icon" aria-label="Chạy xuôi" title="Chạy xuôi" :aria-pressed="!reverse"
                    @click="reverse = false">
                    <ArrowRight />
                </button>
            </div>
            <label>Tốc độ<select v-model="speed">
                    <option v-for="[n, label] in speeds" :key="n" :value="n">{{ label }} / giây</option>
                </select></label>
        </div>
        <p v-if="message" role="status">{{ message }}</p>
        <div class="sky-footer">
            <span v-if="range">{{ interval }} (UTC+7)</span>
            <span>Sao HYG 4.1 · Astronexus · CC BY-SA 4.0</span>
            <span>Diêm Vương · NASA/JHUAPL/SwRI</span>
            <span>Bản đồ bề mặt © Solar System Scope · CC BY 4.0</span>
        </div>
    </div>
</template>

<style scoped src="./sky.css"></style>
