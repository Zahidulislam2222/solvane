import type { Language } from '../../content/names'
import { DAY, HOUR, MINUTE, service, type Env } from './env'
import { hmac, randomToken, readable, sameText, sha256, totpCode, unlock } from './crypto'

const settings = service.account
export type Role = 'customer' | 'staff' | 'owner'
export type AccountRow = {
  id: string; email: string; name: string; role: Role; language: Language; salt: string; password_hash: string | null; email_confirmed_at: number | null
  active: 0 | 1; totp_secret: string | null; totp_on: 0 | 1; totp_step: number
  phone: string | null; street: string | null; unit: string | null; city: string | null; postal: string | null; created_at: number; seen_at: number
}
export type Me = { account: AccountRow; session: string }

export const cleanEmail = (email: string) => email.trim().toLowerCase()
export const byEmail = (db: D1Database, email: string) => db.prepare('SELECT * FROM account WHERE email = ?').bind(cleanEmail(email)).first<AccountRow>()
export const byId = (db: D1Database, id: string) => db.prepare('SELECT * FROM account WHERE id = ?').bind(id).first<AccountRow>()

/**
 * The slow part of keeping a password (600,000 rounds) runs in the visitor's browser. The server gets only the result,
 * the "proof", and stores a keyed fingerprint of it. Whoever steals the database still needs 600,000 rounds for each guess
 * and the shop's own secret. A Worker on the free plan has 10 ms, so doing the rounds there would be weak or impossible.
 */
export const saltFor = async (env: Env, email: string) => (await hmac(env.ACCOUNT_SECRET, `salt:${cleanEmail(email)}`)).slice(0, 32)
export const hashProof = (env: Env, accountId: string, proof: string) => hmac(env.ACCOUNT_SECRET, `password:${accountId}:${proof}`)
export async function proofFits(env: Env, account: AccountRow, proof: string) {
  const made = await hashProof(env, account.id, proof)
  return account.password_hash !== null && sameText(made, account.password_hash)
}

const cookieName = (env: Env) => (env.SITE_ENV === 'local' ? 'solvane' : '__Host-solvane')
/** Script on the page cannot read it, other sites cannot send it with a form, and it never travels without encryption. */
export const cookieFor = (env: Env, value: string, seconds: number) =>
  `${cookieName(env)}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${env.SITE_ENV === 'local' ? '' : '; Secure'}`

export function deviceOf(agent: string) {
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser'
  const system = /iPhone|iPad/.test(agent) ? 'iPhone or iPad' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : 'unknown device'
  return `${browser}, ${system}`
}
/** Null when the password was changed since `account` was read: whoever came in with the old one at the same moment stays outside. */
export async function openSession(env: Env, account: AccountRow, agent: string, now: number) {
  const token = randomToken()
  const life = account.role === 'customer' ? settings.customerDays * DAY : settings.teamHours * HOUR
  const [made] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO session (id_hash, account_id, device, created_at, seen_at, expires_at)
      SELECT ?1, id, ?2, ?3, ?3, ?4 FROM account WHERE id = ?5 AND active = 1 AND password_hash = ?6 RETURNING id_hash`)
      .bind(await sha256(token), deviceOf(agent), now, now + life, account.id, account.password_hash),
    env.DB.prepare('UPDATE account SET seen_at = ? WHERE id = ?').bind(now, account.id),
  ])
  return made!.results.length ? cookieFor(env, token, Math.floor(life / 1000)) : null
}
export async function whoIs(env: Env, request: Request, now: number): Promise<Me | null> {
  const token = request.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${cookieName(env)}=`))?.split('=')[1]
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null
  const session = await sha256(token)
  const row = await env.DB.prepare(`SELECT a.*, s.seen_at AS session_seen FROM session s JOIN account a ON a.id = s.account_id
    WHERE s.id_hash = ? AND s.expires_at > ? AND a.active = 1`).bind(session, now).first<AccountRow & { session_seen: number }>()
  if (!row) return null
  const { session_seen, ...account } = row
  if (now - session_seen > 10 * MINUTE) await env.DB.prepare('UPDATE session SET seen_at = ? WHERE id_hash = ?').bind(now, session).run()
  return { account, session }
}

/** One visitor, as far as it can be told. One IPv6 connection can have thousands of networks of its own, so only the first 48 bits count. */
export function visitorOf(ip: string) {
  if (!ip.includes(':')) return ip
  const [head = '', tail] = ip.toLowerCase().split('::')
  const [a, b] = [head.split(':').filter(Boolean), tail?.split(':').filter(Boolean) ?? []]
  return [...a, ...Array<string>(tail === undefined ? 0 : Math.max(0, 8 - a.length - b.length)).fill('0'), ...b].slice(0, 3).map((x) => x.replace(/^0+(?=.)/, '')).join(':')
}
/** Counts first and answers then, in one step, so many tries at the same moment cannot slip through. Only a keyed fingerprint is stored. */
async function take(env: Env, name: string, most: number, window: number, now: number) {
  const row = await env.DB.prepare(`INSERT INTO sign_in_try (key_hash, fails, last_at) VALUES (?1, 1, ?2)
    ON CONFLICT (key_hash) DO UPDATE SET fails = CASE WHEN ?2 - last_at >= ?3 THEN 1 ELSE fails + 1 END, last_at = CASE WHEN ?2 - last_at >= ?3 THEN ?2 ELSE last_at END RETURNING fails`)
    .bind(await hmac(env.ACCOUNT_SECRET, name), now, window).first<{ fails: number }>()
  return row!.fails <= most
}
const tryNames = (email: string, ip: string) => [`try:${cleanEmail(email)}:${visitorOf(ip)}`, `try:${cleanEmail(email)}`] as const
/**
 * Asked before every password check. Each visitor has a few tries for an address, known or not. All visitors together have many more:
 * enough to slow down guessing from many computers, and a stranger with one connection cannot lock the real person out.
 * Someone with ten connections still can, for a quarter of an hour.
 */
export async function mayTry(env: Env, email: string, ip: string, now: number) {
  const [here, all] = tryNames(email, ip)
  const window = settings.lockMinutes * MINUTE
  return await take(env, here, settings.failsBeforeLock, window, now) && await take(env, all, settings.failsBeforeLockAll, window, now)
}
/** The password was right, but the code is still missing: this was no wrong try, and no proof either. */
export const giveTryBack = async (env: Env, email: string, ip: string) =>
  env.DB.batch(await Promise.all(tryNames(email, ip).map(async (n) => env.DB.prepare('UPDATE sign_in_try SET fails = MAX(0, fails - 1) WHERE key_hash = ?').bind(await hmac(env.ACCOUNT_SECRET, n)))))
export const forgiveFails = async (env: Env, email: string, ip: string) =>
  env.DB.batch(await Promise.all(tryNames(email, ip).map(async (n) => env.DB.prepare('DELETE FROM sign_in_try WHERE key_hash = ?').bind(await hmac(env.ACCOUNT_SECRET, n)))))
/** Everything that sends an email and costs the visitor nothing: a few a day for each connection. */
export const mayAsk = (env: Env, what: 'sign-up' | 'forgot' | 'change', ip: string, now: number) =>
  take(env, `${what}:${visitorOf(ip)}`, what === 'forgot' ? settings.forgotPerDay : settings.requestsPerDay, DAY, now)
/** Codes have only six digits. Whoever knows the password gets few tries, from however many computers. */
export const mayTryCode = (env: Env, accountId: string, now: number) => take(env, `code:${accountId}`, settings.failsBeforeLock, settings.lockMinutes * MINUTE, now)
export const forgiveCodes = async (env: Env, accountId: string) =>
  env.DB.prepare('DELETE FROM sign_in_try WHERE key_hash = ?').bind(await hmac(env.ACCOUNT_SECRET, `code:${accountId}`)).run()

/** A code from the authenticator app, each one only once, or one of the saved recovery codes, which is then used up. */
export async function secondStepFits(env: Env, account: AccountRow, typed: string, now: number) {
  const code = typed.replace(/[\s-]/g, '').toUpperCase()
  if (/^\d{6}$/.test(code) && account.totp_secret) {
    const secret = await unlock(env.ACCOUNT_SECRET, account.totp_secret)
    const step = Math.floor(now / 30_000)
    for (const s of [step, step - 1, step + 1]) {
      if (s > account.totp_step && sameText(await totpCode(secret, s), code)) {
        const used = await env.DB.prepare('UPDATE account SET totp_step = ? WHERE id = ? AND totp_step < ? RETURNING id').bind(s, account.id, s).first()
        return used !== null
      }
    }
    return false
  }
  const gone = await env.DB.prepare('DELETE FROM recovery_code WHERE account_id = ? AND code_hash = ? RETURNING code_hash')
    .bind(account.id, await hmac(env.ACCOUNT_SECRET, `recovery:${account.id}:${code}`)).first()
  return gone !== null
}
export async function newRecoveryCodes(env: Env, accountId: string) {
  const codes = Array.from({ length: settings.recoveryCodes }, () => readable(10))
  const save = [
    env.DB.prepare('DELETE FROM recovery_code WHERE account_id = ?').bind(accountId),
    ...await Promise.all(codes.map(async (c) => env.DB.prepare('INSERT INTO recovery_code VALUES (?, ?)').bind(accountId, await hmac(env.ACCOUNT_SECRET, `recovery:${accountId}:${c}`)))),
  ]
  return { codes: codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`), save }
}

export type TicketKind = 'reset' | 'invite' | 'confirm' | 'email'
const LIFE: Record<TicketKind, number> = {
  reset: settings.resetMinutes * MINUTE, invite: settings.inviteDays * DAY, confirm: settings.confirmDays * DAY, email: settings.confirmDays * DAY,
}
/** A link that works once. A new one of the same kind ends the older ones. `mail`: only while that email still waits, so a link that was called off meanwhile is not made. */
export async function newTicket(env: Env, accountId: string, kind: TicketKind, now: number, email: string | null = null, mail: number | null = null) {
  const token = randomToken()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM ticket WHERE account_id = ? AND kind = ?').bind(accountId, kind),
    env.DB.prepare(`INSERT INTO ticket (token_hash, account_id, kind, email, expires_at) SELECT ?1, ?2, ?3, ?4, ?5
      WHERE ?6 IS NULL OR EXISTS (SELECT 1 FROM mail WHERE id = ?6 AND state = 'waiting')`).bind(await sha256(token), accountId, kind, email, now + LIFE[kind], mail),
  ])
  return token
}
/** Every link of this account ends: those that were sent, and those whose email still waits. Belongs to each change of password, address or access. */
export const dropLinks = (db: D1Database, accountId: string) => [
  db.prepare('DELETE FROM ticket WHERE account_id = ?').bind(accountId),
  db.prepare("DELETE FROM mail WHERE account_id = ? AND state = 'waiting' AND kind IN ('reset', 'invite', 'confirm', 'email')").bind(accountId),
]
export type Ticket = { token_hash: string; account_id: string; kind: TicketKind; email: string | null }
export const readTicket = async (db: D1Database, token: string, now: number) =>
  db.prepare('SELECT token_hash, account_id, kind, email FROM ticket WHERE token_hash = ? AND expires_at > ?').bind(await sha256(token), now).first<Ticket>()
export const useTicket = async (db: D1Database, token: string, kinds: TicketKind[], now: number) =>
  db.prepare(`DELETE FROM ticket WHERE token_hash = ? AND expires_at > ? AND kind IN (${kinds.map(() => '?').join()}) RETURNING token_hash, account_id, kind, email`)
    .bind(await sha256(token), now, ...kinds).first<Ticket>()

/** The page where the person sets a password or confirms an address. The secret is after "#", so no server log ever sees it. */
export const ticketLink = (env: Env, account: { role: Role; language: Language }, kind: TicketKind, token: string) =>
  `${env.SITE_URL}/${account.language}/${kind === 'reset' || kind === 'invite' ? 'new-password' : 'confirm'}#${token}`

export const act = (db: D1Database, who: string, action: string, subject: string, detail = '', now = Date.now()) =>
  db.prepare('INSERT INTO activity (at, who, action, subject, detail) VALUES (?, ?, ?, ?, ?)').bind(now, who, action, subject, detail)
