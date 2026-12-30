// After the pages were made: a strict content policy for each page, the "not found" page, sitemap and robots.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = 'build/client'
const site = (process.env.SITE_URL ?? 'http://localhost:8787').replace(/\/$/, '')
const env = process.env.SITE_ENV ?? 'local'
const pages = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.html')).map((f) => f.replaceAll('\\', '/'))

// Pages are served as plain files, also at the unencrypted address, so each one moves to the encrypted address by itself. Not on this computer.
const toHttps = site.startsWith('https:') ? "<script>if(location.protocol==='http:')location.replace('https:'+location.href.slice(5))</script>" : ''

for (const page of pages) {
  const file = path.join(root, page)
  let html = readFileSync(file, 'utf8').replace(/<meta charset="utf-8"\/?>/i, (m) => `${m}${toHttps}`)
  // Each page allows exactly its own small scripts, by fingerprint. Nothing else can run.
  const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
  const policy = [
    "default-src 'none'", `script-src 'self' 'wasm-unsafe-eval' ${[...new Set(hashes)].join(' ')}`, "style-src 'self'", "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self' blob:", "form-action 'self'", "base-uri 'none'", "object-src 'none'",
  ].join('; ')
  html = html.replace(/<meta charset="utf-8"\/?>/i, (m) => `${m}<meta http-equiv="Content-Security-Policy" content="${policy}"/>`)
  if (!html.includes('Content-Security-Policy')) throw new Error(`${page}: no place for the content policy`)
  writeFileSync(file, html)
}

// The page for wrong addresses works without scripts: it is shown at any address.
for (const language of ['en', 'fr']) {
  const html = readFileSync(path.join(root, language, 'lost', 'index.html'), 'utf8')
    .replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link rel="modulepreload"[^>]*>/g, '')
  writeFileSync(path.join(root, language, '404.html'), html)
  if (language === 'en') writeFileSync(path.join(root, '404.html'), html)
}
for (const extra of ['__spa-fallback.html', 'index.html']) if (existsSync(path.join(root, extra))) rmSync(path.join(root, extra))

const listed = pages.map((p) => p.replace(/\/?index\.html$/, '')).filter((p) => /^(en|fr)(\/(products\/(?!own$)\w+|guide|about|privacy|help|terms|sign-in|sign-up))?$/.test(p)).sort()
writeFileSync(path.join(root, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${listed.map((p) => {
  const rest = p.slice(2)
  return `<url><loc>${site}/${p}</loc>${['en', 'fr'].map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${site}/${l}${rest}"/>`).join('')}</url>`
}).join('\n')}\n</urlset>\n`)
// Only the live site may be listed by search engines.
writeFileSync(path.join(root, 'robots.txt'), env === 'live' ? `User-agent: *\nDisallow: /api/\nDisallow: /staff\nSitemap: ${site}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n')
if (env !== 'live') {
  const rules = readFileSync(path.join(root, '_headers'), 'utf8').replaceAll('\r\n', '\n')
  const hidden = rules.replace('/*\n', '/*\n  X-Robots-Tag: noindex\n')
  if (hidden === rules) throw new Error('_headers: no place for noindex')
  writeFileSync(path.join(root, '_headers'), hidden)
}

// The licenses of the packages inside the browser code ask that their text travels with every copy.
const inside = ['react', 'react-dom', 'scheduler', 'react-router', 'three', 'meshoptimizer', 'uqr', '@fontsource-variable/atkinson-hyperlegible-next']
writeFileSync(path.join(root, 'third-party-notices.txt'), inside.map((name) => {
  const home = path.join('node_modules', name)
  const file = readdirSync(home).find((f) => /^licen[sc]e(\.\w+)?$/i.test(f))
  if (!file) throw new Error(`${name}: no license text`)
  return `${name} ${JSON.parse(readFileSync(path.join(home, 'package.json'), 'utf8')).version}\n\n${readFileSync(path.join(home, file), 'utf8').replaceAll('\r\n', '\n').trim()}\n`
}).join(`\n${'-'.repeat(72)}\n\n`))

const total = readdirSync(root, { recursive: true, encoding: 'utf8' }).map((f) => statSync(path.join(root, f))).filter((s) => s.isFile())
console.log(`${pages.length} pages finished for ${site}, ${total.length} files, ${(total.reduce((a, s) => a + s.size, 0) / 1e6).toFixed(1)} MB`)
