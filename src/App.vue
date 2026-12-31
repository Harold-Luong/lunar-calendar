<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watchEffect } from 'vue'
import {
  CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Circle, Moon, NotebookPen,
  Orbit, Palmtree, Search, Settings2, StickyNote, Sun, X,
} from 'lucide-vue-next'
import { calendarMonth, colors, loadEntries, saveEntry, searchable, weekdays, type Entry } from './calendar'

declare const __WINDOWS_SKY__: boolean
const Sky = __WINDOWS_SKY__ ? defineAsyncComponent(() => import('./astronomy/Sky.vue')) : null
const skyOpen = ref(false)
const view = ref<Awaited<ReturnType<typeof calendarMonth>>>()
const grid = computed(() => view.value?.grid ?? [])
const today = computed(() => view.value?.today)
const selected = computed(() => view.value?.selected ?? '')
const day = computed(() => grid.value.find(d => d.key === selected.value)!)
const minYear = computed(() => view.value!.minYear)
const maxYear = computed(() => view.value!.maxYear)
const entries = ref<Record<string, Entry>>({})
const current = computed(() => entries.value[selected.value])
const draft = ref('')
const dirty = computed(() => draft.value.trim() !== (current.value?.note ?? ''))
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const saved = ref(false)
const dialog = ref<HTMLDialogElement>()
const panel = ref<'search' | 'settings' | 'month'>('month')
const year = ref(0)
const query = ref('')
const searchInput = ref<HTMLInputElement>()
const firstDay = ref(Number(localStorage.getItem('weekStart') ?? 1))
const showEvents = ref(localStorage.getItem('events') !== 'false')
const dark = ref(localStorage.getItem('theme') === 'dark')
const themeAction = computed(() => dark.value ? 'Chuyển sang nền sáng' : 'Chuyển sang nền tối')
watchEffect(() => {
  const theme = dark.value ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark.value ? '#152329' : '#126b59')
  localStorage.setItem('theme', theme)
})
const headings = computed(() => Array.from({ length: 7 }, (_, i) => (i + firstDay.value) % 7))
const monthDays = computed(() => grid.value.filter(d => d.month === day.value.month))
const lunarRange = computed(() => {
  const months = [...new Set(monthDays.value.map(d => d.lunarMonth))]
  const years = [...new Set(monthDays.value.map(d => d.lunar.year_name))]
  return 'Tháng ' + months.join(' – ') + ' · ' + years.join(' – ')
})
const agenda = computed(() => monthDays.value.filter(d =>
  (showEvents.value && d.eventName) || entries.value[d.key]))
const results = computed(() => {
  const term = searchable(query.value.trim())
  return Object.values(entries.value)
    .filter(e => e.note && searchable(e.note).includes(term))
    .sort((a, b) => b.date.localeCompare(a.date))
})

async function load() {
  error.value = ''
  try {
    const [month, items] = await Promise.all([calendarMonth(null, firstDay.value), loadEntries()])
    view.value = month
    entries.value = items
    draft.value = current.value?.note ?? ''
    loading.value = false
  } catch {
    error.value = 'Không thể đọc dữ liệu trên máy.'
  }
}

async function save(color = current.value?.color ?? null, auto = false) {
  if (loading.value || saving.value) return false
  saving.value = true
  try {
    const entry = await saveEntry({ date: selected.value, note: draft.value, color }, auto)
    if (!entry.note && entry.color === null) delete entries.value[entry.date]
    else entries.value[entry.date] = entry
    draft.value = entry.note
    saved.value = true
    error.value = ''
    return true
  } catch {
    error.value = 'Chưa lưu được thay đổi. Vui lòng thử lại.'
    return false
  } finally {
    saving.value = false
  }
}

let request = 0
async function select(key: string | null, offset = 0) {
  if (saving.value || loading.value) return
  dialog.value?.close()
  if (dirty.value && !await save()) return
  const id = ++request
  try {
    const month = await calendarMonth(key, firstDay.value, offset)
    if (id !== request) return
    view.value = month
    draft.value = current.value?.note ?? ''
    saved.value = false
    error.value = ''
  } catch {
    error.value = 'Không thể mở tháng này.'
  }
}

function toggleDayOff() {
  save(null, current.value?.color == null)
}

function dayColor(key: string) {
  const index = entries.value[key]?.color
  return index == null ? undefined : colors[index][1]
}

async function openPanel(name: typeof panel.value) {
  if (!view.value) return
  panel.value = name
  year.value = day.value.year
  query.value = ''
  await nextTick()
  dialog.value?.showModal()
  if (name === 'search') searchInput.value?.focus()
}

function updateSettings() {
  if (Number(localStorage.getItem('weekStart') ?? 1) !== firstDay.value) select(selected.value)
  localStorage.setItem('weekStart', String(firstDay.value))
  localStorage.setItem('events', String(showEvents.value))
}

function onShortcut(e: KeyboardEvent) {
  if (skyOpen.value) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    openPanel('search')
  }
}

async function refreshToday() {
  if (!view.value || document.hidden || skyOpen.value) return
  const currentTime = await calendarMonth(null, firstDay.value)
  if (currentTime.today !== today.value) {
    if (today.value === selected.value && !dirty.value && !saving.value) await select(null)
    else view.value.today = currentTime.today
  }
}

let timer: number
onMounted(() => {
  load()
  window.addEventListener('keydown', onShortcut)
  document.addEventListener('visibilitychange', refreshToday)
  timer = window.setInterval(refreshToday, 60000)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onShortcut)
  document.removeEventListener('visibilitychange', refreshToday)
  clearInterval(timer)
})
</script>

<template>
  <header>
    <div class="wrap topbar" :class="{ 'sky-header': skyOpen }">
      <div class="brand"><img src="/moon.svg" alt="" width="38" height="38">{{ skyOpen ? 'Thiên văn 3D' : 'Lịch Việt' }}</div>
      <div v-if="skyOpen" id="sky-navigation"></div>
      <button v-if="Sky && view" class="today sky-toggle" @click="skyOpen = !skyOpen">
        <CalendarDays v-if="skyOpen" :size="17"/><Orbit v-else :size="17"/>
        {{ skyOpen ? 'Về lịch' : 'Thiên văn 3D' }}
      </button>
      <button v-if="!skyOpen" class="search" aria-label="Tìm ghi chú" @click="openPanel('search')">
        <Search :size="17"/><span>Tìm ghi chú</span><kbd>Ctrl K</kbd>
      </button>
      <button class="icon theme" :aria-label="themeAction" :title="themeAction" @click="dark = !dark">
        <Sun v-if="dark" :size="19"/><Moon v-else :size="19"/>
      </button>
      <button v-if="!skyOpen" class="icon settings" aria-label="Tùy chỉnh lịch" @click="openPanel('settings')">
        <Settings2 :size="20"/>
      </button>
    </div>
  </header>

  <div v-if="error" class="wrap error" role="alert">
    {{ error }} <button v-if="loading" @click="load">Thử lại</button>
  </div>
  <Sky v-if="Sky && skyOpen" :date="selected"/>
  <main v-if="view" v-show="!skyOpen" class="wrap">
    <section class="calendar card" aria-label="Lịch tháng">
      <div class="toolbar">
        <div>
          <h1>
            <button @click="openPanel('month')" aria-label="Chọn tháng và năm">
              Tháng {{ day.month }}, {{ day.year }} <ChevronDown :size="20"/>
            </button>
          </h1>
          <div class="lunar-range"><Moon :size="15"/>{{ lunarRange }}</div>
        </div>
        <nav aria-label="Chuyển tháng">
          <button class="icon" aria-label="Tháng trước" :disabled="day.year === minYear && day.month === 1"
            @click="select(selected, -1)"><ChevronLeft/></button>
          <button class="today" @click="select(null)">Hôm nay</button>
          <button class="icon" aria-label="Tháng sau" :disabled="day.year === maxYear && day.month === 12"
            @click="select(selected, 1)"><ChevronRight/></button>
        </nav>
      </div>

      <div class="grid" :style="{ '--weeks': grid.length / 7 }">
        <div v-for="idx in headings" :key="idx" class="weekday" :class="{ saturday: idx === 6, sunday: idx === 0 }">
          <span>{{ weekdays[idx] }}</span><b>{{ idx ? 'T' + (idx + 1) : 'CN' }}</b>
        </div>
        <button v-for="d in grid" :key="d.key" :data-date="d.key"
          class="cell" :class="{
            outside: d.month !== day.month, saturday: d.weekday === 6, sunday: d.weekday === 0,
            selected: d.key === selected, off: dayColor(d.key),
          }"
          :style="{ '--marker': dayColor(d.key) }"
          :disabled="!d.enabled"
          :aria-current="d.key === today ? 'date' : undefined"
          :aria-pressed="d.key === selected"
          :data-event="showEvents && d.eventName ? d.category : undefined"
          :aria-label="[d.day + '/' + d.month + '/' + d.year + ', âm lịch ' + d.lunarText,
            showEvents && d.description, dayColor(d.key) && 'Nghỉ cá nhân', entries[d.key]?.note && 'Có ghi chú'].filter(Boolean).join(', ')"
          :title="[showEvents && d.description, dayColor(d.key) && 'Nghỉ cá nhân', entries[d.key]?.note].filter(Boolean).join(' · ')"
          @click="select(d.key)">
          <span class="numbers">
            <span class="solar">{{ d.day }}</span>
            <Palmtree v-if="dayColor(d.key) && entries[d.key]?.note" class="rest-icon" :size="14"/>
            <span class="lunar" :class="{ special: d.phase }">
              <Moon v-if="d.lunar.day === 1" :size="12" fill="currentColor"/>
              <Circle v-if="d.lunar.day === 15" :size="11" fill="currentColor"/>
              {{ d.lunar.day }}<template v-if="d.lunar.day === 1 || d.day === 1">/{{ d.lunar.month }}{{ d.lunar.leap_month ? 'N' : '' }}</template>
            </span>
          </span>
          <span class="events">
            <span v-if="dayColor(d.key) && !entries[d.key]?.note" class="off-label"><Palmtree :size="13"/>Nghỉ</span>
            <span v-if="entries[d.key]?.note" class="note-preview">{{ entries[d.key].note }}</span>
            <span v-if="showEvents && d.badge" class="festival">{{ d.badge }}</span>
          </span>
        </button>
      </div>

      <div class="legend">
        <span><Sun :size="16"/>Dương lịch</span>
        <span><Moon :size="15"/>Âm lịch</span>
        <span v-if="showEvents" data-event="holiday"><i class="dot"></i>Nghỉ lễ</span>
        <span v-if="showEvents" data-event="observance"><i class="dot"></i>Kỷ niệm</span>
        <span><i class="rainbow"></i>Nghỉ cá nhân</span>
        <span><i class="dot"></i>Ghi chú</span>
      </div>
    </section>

    <aside>
      <section class="card detail" aria-label="Ngày đã chọn">
        <div class="scenery">
          <div class="date-line">
            <strong>{{ day.day }}</strong>
            <div><b>{{ weekdays[day.weekday] }}</b><span>Tháng {{ day.month }}, {{ day.year }}</span></div>
          </div>
          <div class="lunar-detail"><Moon :size="16"/>{{ day.lunarText }}</div>
        </div>
        <div class="editor">
          <div v-if="showEvents && day.eventName" class="occasion" :data-event="day.category">
            <strong>{{ day.label || (day.phase && !day.holiday ? 'Âm lịch' : 'Ngày lễ, kỷ niệm') }}</strong>
            <span>{{ day.eventName }}</span>
            <small v-if="day.extra">{{ day.extra }}</small>
          </div>
          <p v-else class="occasion-empty">{{ showEvents ? 'Không có sự kiện' : '' }}</p>
          <div class="setting-row">
            <h2><Palmtree/>Nghỉ cá nhân</h2>
            <button role="switch" class="toggle" aria-label="Nghỉ cá nhân"
              :aria-checked="current?.color != null" :disabled="loading || saving" @click="toggleDayOff"></button>
          </div>
          <div class="palette" :class="{ inactive: current?.color == null }">
            <button v-for="([name, hex], i) in colors" :key="name" :title="name" :aria-label="name"
              :aria-pressed="current?.color === i" :style="{ background: hex }"
              :disabled="saving || current?.color == null" @click="save(i)">
              <Check v-if="current?.color === i" :size="15" :stroke-width="3"/>
            </button>
          </div>
          <div class="note-header">
            <h2><NotebookPen/><label for="note">Ghi chú</label></h2>
            <small v-if="saved && !dirty" role="status"><Check :size="14"/>Đã lưu</small>
          </div>
          <textarea id="note" maxlength="4000" v-model="draft" placeholder="Viết ghi chú cho ngày này…"
            :disabled="loading || saving" @input="saved = false" @keydown.ctrl.enter.prevent="save()"></textarea>
          <button class="primary" :disabled="!dirty || saving" @click="save()">
            {{ saving ? 'Đang lưu…' : current?.note && !draft.trim() ? 'Xóa ghi chú' : 'Lưu ghi chú' }}
          </button>
        </div>
      </section>

      <section class="card agenda">
        <h2><CalendarDays/>Trong tháng <span>{{ agenda.length }}</span></h2>
        <p v-if="!agenda.length" class="empty">Chưa có ngày nào được đánh dấu.</p>
        <div class="agenda-list">
          <button v-for="d in agenda" :key="d.key" @click="select(d.key)"
            :data-event="showEvents && d.eventName ? d.category : undefined"
            :style="{ '--marker': dayColor(d.key) || (entries[d.key]?.note ? 'var(--green)' : undefined) }">
            <b>{{ String(d.day).padStart(2, '0') }}</b>
            <span>
              <strong>{{ entries[d.key]?.note || (dayColor(d.key) && 'Nghỉ cá nhân') || d.eventName }}</strong>
              <small>{{ [weekdays[d.weekday], dayColor(d.key) && entries[d.key]?.note && 'Nghỉ cá nhân',
                showEvents && (entries[d.key] ? d.description : d.label)].filter(Boolean).join(' · ') }}</small>
            </span>
            <ChevronRight :size="16"/>
          </button>
        </div>
      </section>
    </aside>
  </main>

  <dialog v-if="view" ref="dialog" @click.self="dialog?.close()">
    <div class="dialog-body">
      <div class="setting-row">
        <h2>{{ panel === 'month' ? 'Chọn tháng và năm' : panel === 'settings' ? 'Tùy chỉnh lịch' : 'Tìm ghi chú' }}</h2>
        <button class="icon" aria-label="Đóng" @click="dialog?.close()"><X :size="19"/></button>
      </div>
      <template v-if="panel === 'month'">
        <div class="year">
          <button class="icon" aria-label="Năm trước" :disabled="year <= minYear" @click="year--"><ChevronLeft/></button>
          <input type="number" aria-label="Năm" :min="minYear" :max="maxYear" v-model.number="year">
          <button class="icon" aria-label="Năm sau" :disabled="year >= maxYear" @click="year++"><ChevronRight/></button>
        </div>
        <div class="months">
          <button v-for="m in 12" :key="m" :class="{ active: year === day.year && m === day.month }"
            :disabled="!Number.isInteger(year) || year < minYear || year > maxYear"
            @click="select(selected, (year - day.year) * 12 + m - day.month)">
            Tháng {{ m }}
          </button>
        </div>
        <p v-if="!Number.isInteger(year) || year < minYear || year > maxYear" role="alert">Chọn năm từ {{ minYear }} đến {{ maxYear }}.</p>
      </template>
      <template v-else-if="panel === 'settings'">
        <label class="setting-row">Bắt đầu tuần
          <select v-model="firstDay" @change="updateSettings">
            <option :value="1">Thứ Hai</option><option :value="0">Chủ nhật</option>
          </select>
        </label>
        <label class="setting-row">Hiện ngày lễ, kỷ niệm, mùng 1 và rằm
          <input type="checkbox" v-model="showEvents" @change="updateSettings">
        </label>
        <p class="schedule-help">Lịch nghỉ 2026–2027 áp dụng cho công chức, viên chức nghỉ thứ Bảy và Chủ nhật.
          Doanh nghiệp có thể sắp xếp khác. Từ năm 2028, lịch chỉ đánh dấu nghỉ lễ vào các ngày cố định.</p>
      </template>
      <template v-else>
        <input ref="searchInput" type="search" v-model="query" placeholder="Tìm trong tất cả ghi chú…" aria-label="Nội dung ghi chú">
        <p v-if="!results.length" class="empty">{{ query ? 'Không tìm thấy ghi chú.' : 'Bạn chưa có ghi chú nào.' }}</p>
        <div class="results">
          <button v-for="item in results" :key="item.date" @click="select(item.date)">
            <StickyNote :size="16"/><span>{{ item.note }}</span>
            <small>{{ item.date.split('-').reverse().join('/') }}</small>
          </button>
        </div>
      </template>
    </div>
  </dialog>
</template>
