// The first owner of a shop, or a way back in when no owner can sign in any more. Everyone else is invited in the panel.
//   OWNER_EMAIL=... OWNER_NAME=... node tools/first-owner.mjs --local
//   OWNER_EMAIL=... OWNER_NAME=... node tools/first-owner.mjs --env test --remote
// The link opens the shop to whoever has it. It is written to CREDENTIALS.md (never in Git) and is not printed.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const text = (value) => `'${value.replaceAll("'", "''")}'`
/** Only the fingerprint of the token goes into the database, as with every other link. */
export function ownerSql({ email, name, token, days = 7 }) {
  if (!/^[^\s@']+@[^\s@']+\.[a-z]{2,}$/i.test(email) || !name.trim()) throw new Error('OWNER_EMAIL and OWNER_NAME are needed')
  const now = Date.now()
  const mail = text(email.trim().toLowerCase())
  const owner = `(SELECT id FROM account WHERE email = ${mail})`
  return [
    `INSERT INTO account (id, email, name, role, language, salt, created_at, seen_at) VALUES ('${randomUUID()}', ${mail}, ${text(name.trim())}, 'owner', 'en', '${randomBytes(16).toString('hex')}', ${now}, ${now}) ON CONFLICT (email) DO UPDATE SET role = 'owner', active = 1, name = excluded.name, password_hash = NULL, totp_on = 0, totp_secret = NULL, email_confirmed_at = NULL;`,
    // Someone else may have signed up with this address before. Nothing that opened the account until now may open it as an owner.
    ...['session', 'ticket', 'recovery_code'].map((table) => `DELETE FROM ${table} WHERE account_id = ${owner};`),
    `DELETE FROM mail WHERE account_id = ${owner} AND state = 'waiting';`,
    `INSERT INTO ticket (token_hash, account_id, kind, expires_at) VALUES ('${createHash('sha256').update(token).digest('hex')}', ${owner}, 'invite', ${now + days * 86_400_000});`,
    `INSERT INTO activity (at, who, action, subject, detail) VALUES (${now}, 'tools/first-owner', 'person-invited', ${text(name.trim())}, 'owner');`,
  ].join('\n') + '\n'
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flags = process.argv.slice(2)
  if (!flags.includes('--local') && !flags.includes('--remote')) throw new Error('Say --local or --remote')
  const env = flags.includes('--env') ? flags[flags.indexOf('--env') + 1] : null
  const { config } = ts.parseConfigFileTextToJson('wrangler.jsonc', readFileSync('wrangler.jsonc', 'utf8'))
  const site = (env ? config.env[env] : config).vars.SITE_URL
  const token = randomBytes(32).toString('hex')
  mkdirSync('.local', { recursive: true })
  const file = `.local/owner-${process.pid}.sql`
  writeFileSync(file, ownerSql({ email: process.env.OWNER_EMAIL ?? '', name: process.env.OWNER_NAME ?? '', token }))
  try {
    execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'DB', '--file', file, '--yes', ...flags], { stdio: ['ignore', 'ignore', 'inherit'] })
  } finally { rmSync(file, { force: true }) }
  const place = 'CREDENTIALS.md'
  const key = `Owner link (${env ?? 'local'}), works once, seven days`
  const line = `| ${key} | ${site}/en/new-password#${token} |`
  const old = existsSync(place) ? readFileSync(place, 'utf8') : '# ⚠️ NEVER commit this file. It is in .gitignore.\n'
  const heading = '## Team panel'
  const without = old.split('\n').filter((l) => !l.startsWith(`| ${key} |`)).join('\n')
  writeFileSync(place, without.includes(heading) ? without.replace(`${heading}\n\n| Key | Value |\n|---|---|\n`, (m) => `${m}${line}\n`) : `${without.trimEnd()}\n\n${heading}\n\n| Key | Value |\n|---|---|\n${line}\n`)
  console.log(`Owner ready. The link is in ${place} under "${heading.slice(3)}".`)
}
