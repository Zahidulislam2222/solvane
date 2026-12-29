// The shop for browser tests: its own database, its own made-up secrets, no real Stripe.
// With REAL_STRIPE=1 it uses the Stripe TEST key from .dev.vars instead.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import ts from 'typescript'
import { stockSql } from './stock.mjs'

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
writeFileSync(`${folder}/wrangler.json`, JSON.stringify(config, null, 2))
const random = () => randomBytes(32).toString('hex')
const secrets = process.env.REAL_STRIPE
  ? readFileSync('.dev.vars', 'utf8')
  : [`STRIPE_SECRET_KEY=${['sk', 'test', random()].join('_')}`, `STRIPE_WEBHOOK_SECRET=whsec_${random()}`, `ORDER_TOKEN_SECRET=${random()}`].join('\n')
writeFileSync(`${folder}/.dev.vars`, secrets)
writeFileSync(`${folder}/stock.sql`, stockSql())

const wrangler = 'node_modules/wrangler/bin/wrangler.js'
const common = ['--config', `${folder}/wrangler.json`, '--persist-to', `${folder}/state`]
execFileSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', ...common], { stdio: ['ignore', 'ignore', 'inherit'] })
execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'DB', '--local', '--file', `${folder}/stock.sql`, '--yes', ...common], { stdio: ['ignore', 'ignore', 'inherit'] })
const server = spawn(process.execPath, [wrangler, 'dev', '--port', port, '--test-scheduled', ...common], { stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill())
server.on('exit', (code) => process.exit(code ?? 0))
