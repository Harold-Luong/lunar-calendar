// Development only. Replace the offline fixture only after all three queries succeed.
import { writeFile, rename } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const dates = [2396760.5, 2451545, 2460409.25, 2506300.5]
const settings = {
  EPHEM_TYPE: 'VECTORS', CENTER: '500@0', TIME_TYPE: 'TDB', REF_PLANE: 'FRAME',
  REF_SYSTEM: 'ICRF', OUT_UNITS: 'KM-S', VEC_CORR: 'NONE', VEC_TABLE: '2',
  CSV_FORMAT: 'YES', OBJ_DATA: 'NO', TLIST: dates.join(' '),
}
const samples = []
for (const id of [10, 399, 301]) {
  const params = new URLSearchParams({ format: 'json', COMMAND: String(id) })
  for (const [name, value] of Object.entries(settings)) params.set(name, "'" + value + "'")
  const url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + params
  const data = JSON.parse(execFileSync('curl', ['-fsSL', '--max-time', '60', url], { encoding: 'utf8' }))
  const report = data.result ?? ''
  const version = report.match(/Target body name:.*source:\s*(DE\d+)/)?.[1]
  const rows = report.split('$$SOE')[1]?.split('$$EOE')[0].trim().split(/\r?\n/)
  if (!version || rows?.length !== dates.length || !report.includes('ICRF') || !report.includes('JDTDB'))
    throw new Error(data.error ?? report)
  const vectors = rows.map((line, i) => {
    const [jd, , ...columns] = line.split(',')
    const vector = columns.slice(0, 6).map(Number)
    if (+jd !== dates[i] || vector.length !== 6 || !vector.every(Number.isFinite)) throw new Error(line)
    return vector
  })
  samples.push({ id, version, vectors })
  console.log(id, version)
}
const file = new URL('../src-tauri/tests/horizons.json', import.meta.url)
const temp = new URL(file.href + '.tmp')
await writeFile(temp, JSON.stringify({ settings, dates, samples }, null, 2) + '\n')
await rename(temp, file)
