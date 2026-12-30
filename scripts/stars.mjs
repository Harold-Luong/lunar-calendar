// node scripts/stars.mjs path/to/hygdata_v41.csv
// Source and terms in src/astronomy/HYG.md. Store only the naked-eye subset.
import { readFileSync, writeFileSync } from 'node:fs'

const lines = readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/)
const rows = []
for (const line of lines.slice(1)) {
  const data = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  if (data.length !== 37) throw Error('Unexpected HYG schema')
  const [id,,,,,, name, ra, dec,, pmra, pmdec,, mag,,, ci] = data
  if (+id === 0 || +mag > 5.5 || !mag) continue
  const numbers = [+ra * 15, +dec, +mag, ci ? +ci : 0.5, +pmra, +pmdec]
  if (!numbers.every(Number.isFinite)) throw Error('Invalid record ' + id)
  const constellation = data[29]
  if (!/^[A-Za-z]{3}$/.test(constellation)) throw Error('Missing constellation ' + id)
  rows.push([...numbers.map(n => +n.toFixed(5)), +mag < 1.6 ? name.replaceAll('"', '') : '', constellation].join(','))
}
console.log(rows.length, 'stars')
writeFileSync(new URL('../src/astronomy/stars.csv', import.meta.url), rows.join('\n') + '\n')

