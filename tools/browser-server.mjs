// The shop for browser tests: its own database, its own made-up secrets, no real Stripe.
// With REAL_STRIPE=1 it uses the Stripe TEST key from .dev.vars instead.
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import ts from 'typescript'
import { ownerSql } from './first-owner.mjs'
import { stockSql } from './stock.mjs'
import { payStandIn } from './stripe-stand-in.mjs'

const port = process.env.PORT ?? '8788'
const folder = '.local/browser-test'
rmSync(folder, { recursive: true, force: true })
mkdirSync(folder, { recursive: true })
// The file has comments, which plain JSON does not allow.
const { config, error } = ts.parseConfigFileTextToJson('wrangler.jsonc', readFileSync('wrangler.jsonc', 'utf8'))
if (error) throw new Error(`wrangler.jsonc: ${ts.flattenDiagnosticMessageText(error.messageText, ' ')}`)
const up = (p) => `../../${p}`
Object.assign(config, {
  name: 'solvane-browser-test', main: up(config.main), assets: { ...config.assets, directory: up(config.assets.directory) },
  d1_databases: [{ ...config.d1_databases[0], migrations_dir: up('migrations') }],
  // Many tests come from one address. The limits themselves are tested in tests/worker.
  ratelimits: config.ratelimits.map((r) => ({ ...r, simple: { ...r.simple, limit: 100_000 } })),
  vars: { ...config.vars, SITE_URL: `http://localhost:${port}` },
})
delete config.$schema
delete config.env
// Nobody reads these logs here. On a busy computer the local tool's own exporter gets stuck and holds up requests of the shop.
delete config.observability
writeFileSync(`${folder}/wrangler.json`, JSON.stringify(config, null, 2))
const random = () => randomBytes(32).toString('hex')
const secrets = process.env.REAL_STRIPE
  ? readFileSync('.dev.vars', 'utf8')
  : [`STRIPE_SECRET_KEY=${['sk', 'test', random()].join('_')}`, `STRIPE_WEBHOOK_SECRET=whsec_${random()}`, `ORDER_TOKEN_SECRET=${random()}`, `ACCOUNT_SECRET=${random()}`].join('\n')
// A letter box instead of the email service. GET shows what arrived, so a test can follow the links like a person.
const box = Number(port) + 1000
const letters = []
createServer((request, response) => {
  let text = ''
  request.on('data', (d) => { text += d })
  request.on('end', () => {
    if (request.method === 'POST') letters.push(JSON.parse(text))
    response.setHeader('content-type', 'application/json').end(JSON.stringify(request.method === 'POST' ? { id: 'local' } : letters))
  })
}).listen(box, '127.0.0.1')
// Without the real Stripe, a small page takes its place: it has a button to pay and tells the shop about it like Stripe does.
const cashier = Number(port) + 2000
if (!process.env.REAL_STRIPE) payStandIn({ port: cashier, shop: `http://localhost:${port}`, secret: /WEBHOOK_SECRET=(.+)/.exec(secrets)[1] })
writeFileSync(`${folder}/.dev.vars`, `${secrets}\n${process.env.REAL_STRIPE ? '' : `STRIPE_ENDPOINT=http://127.0.0.1:${cashier}\n`}RESEND_API_KEY=local\nMAIL_FROM=orders@example.com\nMAIL_ENDPOINT=http://127.0.0.1:${box}\n`)
// The tests become the first owner the same way as a real one: with a link that works once.
const token = random()
writeFileSync(`${folder}/owner-link.txt`, `/en/new-password#${token}`)
writeFileSync(`${folder}/stock.sql`, stockSql() + ownerSql({ email: 'owner@example.com', name: 'Olive Owner', token }))

const wrangler = 'node_modules/wrangler/bin/wrangler.js'
const common = ['--config', `${folder}/wrangler.json`, '--persist-to', `${folder}/state`]
execFileSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', ...common], { stdio: ['ignore', 'ignore', 'inherit'] })
execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'DB', '--local', '--file', `${folder}/stock.sql`, '--yes', ...common], { stdio: ['ignore', 'ignore', 'inherit'] })
const server = spawn(process.execPath, [wrangler, 'dev', '--port', port, '--test-scheduled', ...common], { stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill())
server.on('exit', (code) => process.exit(code ?? 0))
