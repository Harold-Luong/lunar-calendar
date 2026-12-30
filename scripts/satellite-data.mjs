// Regenerate using "node scripts/satellite-data.mjs --fetch", or omit
// --fetch to pack previously downloaded Horizons text in src-tauri/target.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const targets = [401,402,501,502,503,504,601,602,603,604,605,606,608,701,702,703,704,705,801,901]
const sampleCount = 3426
const out = Buffer.alloc(targets.length * (4 + 24 * sampleCount))
let cursor = 0
for (const id of targets) {
    const parent = Math.floor(id / 100) * 100 + 99
    const file = fileURLToPath(new URL('../src-tauri/target/sat-' + id + '.txt', import.meta.url))
    if (process.argv.includes('--fetch')) {
        const url = 'https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=' + id +
            '&OBJ_DATA=NO&EPHEM_TYPE=VECTORS&CENTER=%27500%40' + parent +
            '%27&START_TIME=JD2396752.5&STOP_TIME=JD2506368.5&STEP_SIZE=%2732%20d%27&VEC_TABLE=2&REF_PLANE=FRAME&CSV_FORMAT=YES&VEC_LABELS=NO'
        execFileSync('curl.exe', ['-fsSL', '--retry','2', url, '-o',file])
    }
    const text = readFileSync(file,'utf8')
    if (!text.match(/Target body name:.*/)?.[0].includes('(' + id + ')') ||
        !text.match(/Center body name:.*/)?.[0].includes('(' + parent + ')') ||
        !['GEOMETRIC cartesian states', 'KM-S', 'ICRF', '$$SOE', '$$EOE'].every(key => text.includes(key)))
        throw Error('Unexpected JPL output for ' + id)
    const rows = text.split('$$SOE')[1].split('$$EOE')[0].trim().split(/\r?\n/)
    if (rows.length !== sampleCount) throw Error('Incomplete series ' + id)
    cursor = out.writeInt32LE(id, cursor)
    rows.forEach((row,i) => {
        const values = row.split(',')
        if (+values[0] !== 2396752.5 + 32*i) throw Error('Unexpected TDB timestamp')
        for (const v of values.slice(2,8)) {
            if (!v.trim() || !Number.isFinite(+v)) throw Error('Bad state')
            cursor = out.writeFloatLE(+v, cursor)
        }
    })
}
if (cursor !== out.length) throw Error('Incomplete output')
writeFileSync(new URL('../src-tauri/astronomy/satellites.bin',import.meta.url),out)
console.log(targets.length, 'satellites,', cursor, 'bytes')

