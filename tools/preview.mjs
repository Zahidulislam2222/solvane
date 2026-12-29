// Contact sheet for looking at shapes and colours: node tools/preview.mjs [product ...]
import { mkdirSync, readFileSync } from 'node:fs'
import sharp from 'sharp'
import { openStudio } from './photo/studio.mjs'

const stage = JSON.parse(readFileSync('config/stage.json', 'utf8'))
const products = JSON.parse(readFileSync('catalogue/products.json', 'utf8'))
const wanted = process.argv.slice(2)
const studio = await openStudio()
mkdirSync('.local/preview', { recursive: true })
const [w, h] = [640, 457]
for (const p of products.filter((x) => !wanted.length || wanted.includes(x.id))) {
  const picks = p.builder
    ? [0, 1, 2, 3].map((i) => [p.builder.lens[i].sku, p.builder.frame[i % 3].sku, p.builder.strap[i].sku])
    : p.choices.map((c) => [c.sku])
  const shots = []
  for (const [name, view] of Object.entries(stage.angles)) shots.push({ skus: picks[0], view, name })
  for (const skus of picks.slice(1)) shots.push({ skus, view: stage.angles.start })
  const tiles = []
  for (const [i, s] of shots.entries()) {
    const png = await studio.shoot({ product: p.id, skus: s.skus, view: s.view, width: w * 2 })
    tiles.push({ input: await sharp(png).resize(w, h).toBuffer(), left: (i % 3) * w, top: Math.floor(i / 3) * h })
  }
  await sharp({ create: { width: w * 3, height: h * Math.ceil(shots.length / 3), channels: 3, background: '#dfe3e3' } })
    .composite(tiles).png().toFile(`.local/preview/${p.id}.png`)
  console.log(p.id)
}
await studio.close()
