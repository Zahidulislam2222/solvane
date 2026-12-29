// Compares every file of the local build with what a site really serves, byte by byte.
//   node tools/compare-live.mjs https://address
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const root = 'build/client'
const site = process.argv[2]?.replace(/\/$/, '')
if (!site) throw new Error('Which address?')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
// These two are instructions for Cloudflare and are never served.
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/'))
  .filter((f) => statSync(path.join(root, f)).isFile() && !['_headers', '_redirects'].includes(f))
const different = []
const queue = [...files]
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let file = queue.pop(); file; file = queue.pop()) {
    const address = file.replace(/\/?index\.html$/, '').replace(/\.html$/, '')
    const answer = await fetch(`${site}/${address}`)
    if (hash(Buffer.from(await answer.arrayBuffer())) !== hash(readFileSync(path.join(root, file)))) different.push(`${file} (${answer.status})`)
  }
}))
// The header rules are not served as a file, so their effect is checked: search engines stay out of every copy that is not live.
const closed = readFileSync(path.join(root, 'robots.txt'), 'utf8').includes('Disallow: /\n')
const page = await fetch(`${site}/en`)
if (closed !== (page.headers.get('x-robots-tag') === 'noindex')) different.push('header X-Robots-Tag')
for (const name of ['x-frame-options', 'x-content-type-options', 'strict-transport-security']) if (!page.headers.get(name)) different.push(`header ${name}`)
console.log(`${files.length - different.length} of ${files.length} files are identical`)
if (different.length) { console.log(different.join('\n')); process.exit(1) }
