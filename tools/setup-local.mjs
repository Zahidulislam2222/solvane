// Prepares the shop on this computer: secrets file, database, stock. Safe to run again: it never overwrites a secret.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { stockSql } from './stock.mjs'

const file = '.dev.vars'
if (!existsSync(file)) {
  const random = () => randomBytes(32).toString('hex')
  writeFileSync(file, [
    '# Local values. Never commit this file. Fill in a Stripe TEST key to try the payment page.',
    `STRIPE_SECRET_KEY=${['sk', 'test', 'replace', 'me'].join('_')}`, `STRIPE_WEBHOOK_SECRET=whsec_${random()}`, `ORDER_TOKEN_SECRET=${random()}`, `ACCOUNT_SECRET=${random()}`,
  ].join('\n') + '\n')
  console.log('.dev.vars created')
} else {
  // Files from before the accounts were added have no secret for them.
  if (!/^ACCOUNT_SECRET=/m.test(readFileSync(file, 'utf8'))) appendFileSync(file, `ACCOUNT_SECRET=${randomBytes(32).toString('hex')}\n`)
  console.log('.dev.vars kept')
}
if (!/^STRIPE_SECRET_KEY=(sk|rk)_test_/m.test(readFileSync(file, 'utf8'))) throw new Error('STRIPE_SECRET_KEY must be a test key')

const wrangler = (...args) => execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], { stdio: ['ignore', 'ignore', 'inherit'] })
wrangler('d1', 'migrations', 'apply', 'DB', '--local')
writeFileSync('.local/stock.sql', stockSql())
wrangler('d1', 'execute', 'DB', '--local', '--file', '.local/stock.sql', '--yes')
console.log('database and stock ready')
