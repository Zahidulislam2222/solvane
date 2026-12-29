// Blender -> smaller file (Meshopt) -> validator -> limits -> file name with content hash.
// Usage: npm run models [-- product ...]
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import validator from 'gltf-validator'

const settings = JSON.parse(readFileSync('config/models.json', 'utf8'))
const sizes = JSON.parse(readFileSync('models/sizes.json', 'utf8')).products
const raw = path.resolve('.local/models')
const wanted = process.argv.slice(2)
const names = wanted.length ? wanted : Object.keys(sizes)

const blender = process.env.BLENDER_PATH ?? findBlender()
execFileSync(blender, ['--background', '--factory-startup', '--python-exit-code', '1',
  '--python', path.resolve('models/build_models.py'), '--', raw, ...names], { stdio: ['ignore', 'ignore', 'inherit'] })

await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })

mkdirSync(settings.output, { recursive: true })
const listFile = 'catalogue/models.generated.json'
const list = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : {}

for (const name of names) {
  const document = await io.read(path.join(raw, `${name}.glb`))
  // Parts are recoloured by name, so nothing may join, flatten or merge them.
  await document.transform(weld(), dedup({ propertyTypes: ['Accessor'] }), prune({ keepLeaves: true, keepAttributes: true }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  const bytes = Buffer.from(await io.writeBinary(document))

  const parts = document.getRoot().listNodes().filter((n) => n.getMesh()).map((n) => n.getName()).sort()
  const expected = [...settings.parts[sizes[name].type]].sort()
  if (parts.join() !== expected.join()) throw new Error(`${name}: parts are ${parts}, expected ${expected}`)
  const triangles = document.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
    .reduce((sum, p) => sum + p.getIndices().getCount() / 3, 0)
  if (triangles > settings.maxTriangles) throw new Error(`${name}: ${triangles} triangles`)
  if (bytes.length > settings.maxBytes) throw new Error(`${name}: ${bytes.length} bytes`)
  const report = await validator.validateBytes(new Uint8Array(bytes), { maxIssues: 20, ignoredIssues: ['UNSUPPORTED_EXTENSION'] })
  if (report.issues.numErrors) throw new Error(`${name}: ${JSON.stringify(report.issues.messages)}`)

  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 10)
  for (const old of readdirSync(settings.output)) if (old.startsWith(`${name}-`)) rmSync(path.join(settings.output, old))
  writeFileSync(path.join(settings.output, `${name}-${hash}.glb`), bytes)
  list[name] = { file: `/models/${name}-${hash}.glb`, bytes: bytes.length, triangles }
  console.log(name, `${(bytes.length / 1000).toFixed(0)} KB`, triangles, 'triangles', `${report.issues.numWarnings} warnings`)
}
writeFileSync(listFile, `${JSON.stringify(Object.fromEntries(Object.entries(list).sort()), null, 2)}\n`)

function findBlender() {
  const root = 'C:/Program Files/Blender Foundation'
  const found = existsSync(root) && readdirSync(root).sort().reverse().map((d) => path.join(root, d, 'blender.exe')).find(existsSync)
  if (!found) throw new Error('Blender not found. Set BLENDER_PATH.')
  return found
}
