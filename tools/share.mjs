// Makes public/share.png, the picture that shows up when somebody shares a link. Run after new photos.
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import photos from '../catalogue/photos.generated.json' with { type: 'json' }
import products from '../catalogue/products.json' with { type: 'json' }
import tokens from '../design/tokens.json' with { type: 'json' }

const { builder } = products.find((p) => p.builder)
const data = (file, type) => `data:${type};base64,${readFileSync(file).toString('base64')}`
const layers = [builder.strap[0], builder.frame[0], builder.lens[0]].map((p) => data(`public/photos/${photos.version}/${p.sku}-start-1400.webp`, 'image/webp'))
const font = data('node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'font/woff2')
const c = tokens.color
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.setContent(`<style>
@font-face{font-family:A;src:url(${font});font-weight:200 800}
body{margin:0;width:1200px;height:630px;background:${c.wall};color:${c.ink};font-family:A;position:relative;overflow:hidden}
b{position:absolute;left:56px;top:48px;font-size:44px;font-weight:750;letter-spacing:-.03em}
h1{position:absolute;left:56px;bottom:44px;margin:0;font-size:104px;line-height:.96;letter-spacing:-.035em;font-weight:750;width:430px}
.f{position:absolute;right:70px;top:70px;width:560px;height:430px;border:20px solid;border-color:${c['frame-top']} ${c['frame-side']} ${c['frame-low']} ${c['frame-side']};background:${c.mat};box-shadow:0 24px 40px -12px #17232f66}
img{position:absolute;right:20px;top:88px;width:720px}
</style><b>Solvane</b><h1>Take it off the wall.</h1><div class=f></div>${layers.map((l) => `<img src="${l}">`).join('')}`)
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(300)
await page.screenshot({ path: 'public/share.png' })
await browser.close()
