// Takes every shop photo from the same scene the stage shows: npm run photos
// Ready colours: 6 angles. Builder goggle: one clear picture per part and angle, stacked by the shop.
// Then checks that stacked parts look like the whole goggle, for every allowed choice.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { openStudio } from './photo/studio.mjs'

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const settings = read('config/photos.json')
const stage = read('config/stage.json')
const products = read('catalogue/products.json')

// The folder name changes when anything that shapes a photo changes.
const sources = ['config/photos.json', 'config/stage.json', 'catalogue/products.json', 'catalogue/finishes.json', 'catalogue/lenses.json',
  'catalogue/models.generated.json', 'app/three/scene.ts', 'app/three/materials.ts', 'app/three/studio.ts']
const version = createHash('sha256').update(sources.map((f) => readFileSync(f, 'utf8').replaceAll('\r\n', '\n')).join('\0')).digest('hex').slice(0, 8)
const folder = path.join(settings.output, version)
mkdirSync(folder, { recursive: true })

const largest = Math.max(...settings.widths)
const measureOnly = process.argv.includes('--measure')
const studio = measureOnly ? null : await openStudio()
let bytes = 0

// Layers are stacked in the order of config/photos.json. A layer is cut where a part of a lower layer is in front of it.
const order = Object.keys(settings.layers)
const below = (kind) => order.slice(0, order.indexOf(kind)).flatMap((k) => settings.layers[k])

async function save(name, job) {
  const png = await studio.shoot({ ...job, width: largest * settings.supersample })
  for (const width of settings.widths) {
    const file = path.join(folder, `${name}-${width}.webp`)
    const info = await sharp(png).resize(width).webp({ quality: settings.quality, alphaQuality: 90, effort: 5 }).toFile(file)
    bytes += info.size
  }
}

for (const p of measureOnly ? [] : products) {
  if (p.builder) {
    const first = Object.fromEntries(Object.entries(p.builder).map(([kind, list]) => [kind, list[0].sku]))
    for (const [kind, list] of Object.entries(p.builder)) {
      for (const part of list) {
        for (const angle of stage.builderAngles) {
          const skus = Object.values({ ...first, [kind]: part.sku })
          await save(`${part.sku}-${angle}`, { product: p.id, skus, view: stage.angles[angle], parts: settings.layers[kind], cutBy: below(kind) })
        }
      }
    }
  } else {
    for (const choice of p.choices) {
      for (const [angle, view] of Object.entries(stage.angles)) await save(`${choice.sku}-${angle}`, { product: p.id, skus: [choice.sku], view })
    }
  }
  console.log('photos', p.id)
}

// Stacked parts against the whole goggle.
const problems = []
let worst = 0
for (const p of measureOnly ? [] : products.filter((x) => x.builder)) {
  for (const angle of stage.builderAngles) {
    for (const lens of p.builder.lens) for (const frame of p.builder.frame) for (const strap of p.builder.strap) {
      const width = settings.widths[1]
      const whole = await sharp(await studio.shoot({ product: p.id, skus: [lens.sku, frame.sku, strap.sku], view: stage.angles[angle], width: largest * settings.supersample }))
        .resize(width).flatten({ background: '#dfe3e3' }).raw().toBuffer({ resolveWithObject: true })
      const layer = (part) => path.join(folder, `${part.sku}-${angle}-${width}.webp`)
      const stacked = await sharp({ create: { width, height: whole.info.height, channels: 4, background: '#dfe3e3' } })
        .composite([{ input: layer(strap) }, { input: layer(frame) }, { input: layer(lens) }]).removeAlpha().raw().toBuffer()
      let different = 0
      for (let i = 0; i < stacked.length; i += 3) {
        const d = Math.max(Math.abs(stacked[i] - whole.data[i]), Math.abs(stacked[i + 1] - whole.data[i + 1]), Math.abs(stacked[i + 2] - whole.data[i + 2]))
        if (d > settings.seamLimit.pixelDifference) different++
      }
      const share = different / (stacked.length / 3)
      worst = Math.max(worst, share)
      if (share > settings.seamLimit.share) problems.push(`${angle} ${lens.sku} ${frame.sku} ${strap.sku}: ${(share * 100).toFixed(2)}% of pixels differ`)
    }
  }
}
await studio?.close()

// Where the product begins and ends in its front photo, so the size line on the page is as wide as the product.
const span = {}
for (const p of products) {
  const sku = p.builder ? p.builder.frame[0].sku : p.choices[0].sku
  const { data, info } = await sharp(path.join(folder, `${sku}-front-${largest}.webp`)).raw().toBuffer({ resolveWithObject: true })
  let [from, to] = [info.width, 0]
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (data[(y * info.width + x) * 4 + 3] > 128) { from = Math.min(from, x); to = Math.max(to, x) }
  }
  span[p.id] = [from, to].map((n) => Number((n / info.width).toFixed(4)))
}
writeFileSync('catalogue/photos.generated.json', `${JSON.stringify({ version, widths: settings.widths, span }, null, 2)}\n`)
for (const old of readdirSync(settings.output)) if (old !== version && existsSync(folder)) rmSync(path.join(settings.output, old), { recursive: true })
console.log(`version ${version}, ${(bytes / 1e6).toFixed(1)} MB, worst seam ${(worst * 100).toFixed(3)}% of pixels`)
if (problems.length) { console.error(problems.slice(0, 20).join('\n'), `\n${problems.length} choices differ too much`); process.exit(1) }
