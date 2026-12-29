// Opens a browser with the photo page and returns a function that takes one picture.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { build } from 'esbuild'

export async function openStudio() {
  const { outputFiles } = await build({
    entryPoints: ['tools/photo/page.ts'], bundle: true, write: false, format: 'esm', target: 'es2022', loader: { '.json': 'json' },
  })
  const script = outputFiles[0].text
  // Software drawing gives the same picture on every computer.
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error('page:', e.message))
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()) })
  await page.route('http://studio.test/**', (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas></canvas><script type="module" src="/page.js"></script>' })
    if (pathname === '/page.js') return route.fulfill({ contentType: 'text/javascript', body: script })
    if (/^\/models\/[\w-]+\.glb$/.test(pathname)) return route.fulfill({ body: readFileSync(path.join('public', pathname)), contentType: 'model/gltf-binary' })
    return route.fulfill({ status: 404, body: '' })
  })
  await page.goto('http://studio.test/')
  await page.waitForFunction('window.ready === true')
  return {
    shoot: async (job) => Buffer.from(await page.evaluate((j) => window.shoot(j), job), 'base64'),
    close: () => browser.close(),
  }
}
