// Runs in the browser that tools/photos.mjs opens. Same scene code as the shop's stage.
import stage from '../../config/stage.json'
import { ProductScene, type View } from '../../app/three/scene'
import { lookOf, MODELS, PRODUCTS, productById } from '../../shared/catalogue'

const canvas = document.querySelector('canvas')!
const scene = new ProductScene(canvas, stage, { keepPicture: true })
let shown = ''

async function shoot(job: { product: string; skus: string[]; view: View; width: number; parts?: string[]; cutBy?: string[] }) {
  const product = productById(job.product)!
  const look = lookOf(product, job.skus)
  if (shown !== product.id) {
    await scene.show(await ProductScene.download(MODELS[product.id]!.file), look)
    shown = product.id
  } else scene.setLook(look)
  scene.setSize(job.width, Math.round(job.width / stage.aspect), 1)
  scene.setView(job.view)
  scene.only(job.parts ?? null, job.cutBy)
  scene.render()
  const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), 'image/png'))
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}
Object.assign(window, { shoot, products: PRODUCTS, ready: true })
