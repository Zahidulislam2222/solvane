// Fails when the site grows over its limits. Numbers are what the visitor downloads (gzip for text).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import limits from '../config/size-limits.json' with { type: 'json' }

const root = 'build/client'
const zip = (f) => gzipSync(readFileSync(f)).length
const assets = readdirSync(`${root}/assets`)
const home = readFileSync(`${root}/en/index.html`, 'utf8')
const first = [...new Set([...home.matchAll(/\/assets\/[\w.-]+\.(?:js|css)/g)].map((m) => m[0]))]
const scene = assets.filter((f) => /^scene-.*\.js$/.test(f))
const models = readdirSync('public/models').map((f) => path.join('public/models', f))
const startPhoto = readdirSync('public/photos').flatMap((v) => readdirSync(`public/photos/${v}`).map((f) => `public/photos/${v}/${f}`)).filter((f) => f.endsWith('-start-800.webp'))
const kb = (n) => Math.round(n / 100) / 10
const measured = {
  firstPageCodeKb: kb(first.reduce((n, f) => n + zip(root + f), 0)),
  threeCodeKb: kb(scene.reduce((n, f) => n + zip(`${root}/assets/${f}`), 0)),
  largestModelKb: kb(Math.max(...models.map((f) => statSync(f).size))),
  largestStartPhotoKb: kb(Math.max(...startPhoto.map((f) => statSync(f).size))),
}
measured.firstOpeningKb = kb((measured.threeCodeKb + measured.largestModelKb + 3 * measured.largestStartPhotoKb) * 1000)
let bad = scene.length !== 1
for (const [name, value] of Object.entries(measured)) {
  const ok = value <= limits[name]
  bad ||= !ok
  console.log(`${ok ? 'ok ' : 'BAD'} ${name}: ${value} (limit ${limits[name]})`)
}
if (first.some((f) => /scene/.test(f))) { bad = true; console.log('BAD 3D code is loaded with the first page') }
process.exit(bad ? 1 : 0)
