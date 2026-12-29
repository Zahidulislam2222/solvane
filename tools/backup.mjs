// Weekly copy of the database, and the way back.
//   node tools/backup.mjs export  --local | --remote [--config file]     encrypted copy into backups/
//   node tools/backup.mjs restore <file> --local | --remote [--config file]     into an EMPTY database, then deletes what is overdue
// The password is read from BACKUP_PASSWORD (kept in CREDENTIALS.md). Copies older than four weeks are removed.
import { execFileSync } from 'node:child_process'
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [task, ...rest] = process.argv.slice(2)
const file = rest.find((a, i) => !a.startsWith('--') && !['--config', '--persist-to', '--env'].includes(rest[i - 1]))
const flags = rest.filter((a) => a !== file)
const password = process.env.BACKUP_PASSWORD
if (!password || password.length < 20) throw new Error('BACKUP_PASSWORD with at least 20 characters is needed')
if (!flags.includes('--local') && !flags.includes('--remote')) throw new Error('Say --local or --remote')
const wrangler = (...args) => execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', ...args, ...flags], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
const plain = `.local/copy-${process.pid}.sql`
const folder = 'backups'
const weeks = 4
const now = Date.now()
function prune() {
  for (const old of readdirSync(folder)) {
    const at = path.join(folder, old)
    if (old.endsWith('.sql.enc') && now - statSync(at).mtimeMs > weeks * 7 * 86_400_000) rmSync(at)
  }
}
mkdirSync(folder, { recursive: true })
mkdirSync('.local', { recursive: true })

try {
  if (task === 'export') {
    wrangler('export', 'DB', '--output', plain)
    const salt = randomBytes(16)
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', scryptSync(password, salt, 32), iv)
    const body = Buffer.concat([cipher.update(readFileSync(plain)), cipher.final()])
    const name = path.join(folder, `solvane-${new Date().toISOString().replace(/[:.]/g, '-')}.sql.enc`)
    writeFileSync(name, Buffer.concat([salt, iv, cipher.getAuthTag(), body]))
    prune()
    console.log(name)
  } else if (task === 'prune') {
    // Run this every week, also when no new copy is made: the privacy page promises four weeks.
    prune()
  } else if (task === 'restore' && file) {
    const tables = JSON.parse(wrangler('execute', 'DB', '--json', '--command', "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'orders'"))
    if (tables[0].results[0].n) throw new Error('This database is not empty. Restore only into a new one.')
    const all = readFileSync(file)
    const open = createDecipheriv('aes-256-gcm', scryptSync(password, all.subarray(0, 16), 32), all.subarray(16, 28))
    open.setAuthTag(all.subarray(28, 44))
    writeFileSync(plain, Buffer.concat([open.update(all.subarray(44)), open.final()]))
    wrangler('execute', 'DB', '--file', plain, '--yes')
    // Before anyone uses it: orders that should be gone by now are deleted again (criterion A16).
    wrangler('execute', 'DB', '--yes', '--command', [
      // The same order as cleanup() in worker/src/timer.ts: ending an order first lets the trigger return its stock.
      `UPDATE orders SET state = 'expired' WHERE delete_after <= ${now} AND state = 'waiting'`,
      `UPDATE orders SET state = 'cancelled' WHERE delete_after <= ${now} AND state = 'needs_owner'`,
      `DELETE FROM mail WHERE created_at <= ${now - 30 * 86_400_000}`, `DELETE FROM orders WHERE delete_after <= ${now}`,
    ].join('; '))
    console.log('restored, overdue orders deleted')
  } else throw new Error('Use: export, prune, or restore <file>')
} finally {
  rmSync(plain, { force: true })
}
