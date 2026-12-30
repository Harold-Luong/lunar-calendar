import { invoke } from '@tauri-apps/api/core'

export const weekdays = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
export const colors = [
  ['San hô', '#ec7865'], ['Xanh dương', '#5394dc'], ['Tím', '#9676d1'],
  ['Cam', '#ee9b36'], ['Xanh ngọc', '#29ad99'], ['Hồng', '#d9699c'],
  ['Xanh lá', '#81ab45'], ['Chàm', '#686bcc'], ['Nâu', '#b07d5b'], ['Lam', '#269cbc'],
]

export interface Entry {
  date: string
  note: string
  color: number | null
}

const scheduleLabels = {
  holiday: 'Nghỉ lễ',
  compensatory: 'Nghỉ bù',
  swapped: 'Nghỉ hoán đổi',
  working: 'Làm bù',
  weekend: 'Nghỉ cuối tuần',
}

interface Day {
  key: string
  day: number
  month: number
  year: number
  weekday: number
  lunar: { day: number; month: number; leap_month: boolean; year_name: string }
  holiday: string
  schedule: { kind: keyof typeof scheduleLabels; name: string } | null
  enabled: boolean
}

interface Month {
  selected: string
  today: string
  grid: Day[]
  minYear: number
  maxYear: number
}

function formatDay(day: Day) {
  const { lunar } = day
  const phase = lunar.day === 1 ? 'Mùng 1' : lunar.day === 15 ? 'Ngày rằm' : ''
  const lunarMonth = lunar.month + (lunar.leap_month ? ' nhuận' : '')
  const lunarText = lunar.day + ' tháng ' + lunarMonth + ' · ' + lunar.year_name
  const { schedule, holiday } = day
  const label = schedule ? scheduleLabels[schedule.kind] : ''
  const eventName = schedule?.name || holiday || phase
  const extra = schedule ? holiday.split(' · ').filter(name => name && name !== eventName).join(' · ') : ''
  const description = [label, eventName, extra].filter(Boolean).join(' · ')
  const badge = schedule && schedule.kind !== 'holiday' ? label : eventName
  const category = schedule?.kind || (holiday ? 'observance' : 'phase')
  return { ...day, phase, lunarMonth, lunarText, label, eventName, extra, description, badge, category }
}

export async function calendarMonth(date: string | null, firstDay: number, offset = 0) {
  const month = await invoke<Month>('calendar_month', { date, firstDay, offset, now: Date.now() })
  return { ...month, grid: month.grid.map(formatDay) }
}

export async function loadEntries(): Promise<Record<string, Entry>> {
  const entries = await invoke<Entry[]>('list_entries')
  return Object.fromEntries(entries.map(entry => [entry.date, entry]))
}

export function saveEntry(entry: Entry, auto: boolean) {
  return invoke<Entry>('save_entry', { entry, auto })
}

export function searchable(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}
