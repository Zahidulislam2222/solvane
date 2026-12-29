/* global performance, requestAnimationFrame, getComputedStyle */
// How long after a click the picture really moves (A1), on this computer's graphics card. Needs a running shop.
//   node tools/first-movement.mjs [address] [rounds]
import { chromium } from 'playwright'

const site = process.argv[2] ?? 'http://localhost:8788'
const rounds = Number(process.argv[3] ?? 8)
const browser = await chromium.launch()
for (const id of ['brant', 'fulmar']) {
  const seen = []
  for (let i = 0; i < rounds; i++) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    await page.goto(`${site}/en`, { waitUntil: 'networkidle' })
    await page.waitForSelector('html[data-ready]')
    seen.push(await page.evaluate(async (product) => {
      const start = performance.now()
      document.querySelector(`[data-product=${product}] .frame`).click()
      let placed = ''
      for (;;) {
        await new Promise(requestAnimationFrame)
        const flight = document.querySelector('.opened .flight')
        const now = flight ? getComputedStyle(flight).transform : ''
        if (!placed) placed = now
        else if (now !== placed) return Math.round(performance.now() - start)
        if (performance.now() - start > 5000) return Infinity
      }
    }, id))
    await page.close()
  }
  const sorted = [...seen].sort((a, b) => a - b)
  console.log(`${id}: median ${sorted[Math.floor(rounds / 2)]} ms, slowest ${sorted.at(-1)} ms, all ${seen.join(' ')}`)
}
await browser.close()
