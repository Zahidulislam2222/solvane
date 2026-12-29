import { Hono } from 'hono'
import * as z from 'zod'
import { cleanPostal } from '../../shared/pricing'
import { act, byEmail, byId, cookieFor, dropLinks, forgiveCodes, forgiveFails, giveTryBack, hashProof, mayAsk, mayTry, mayTryCode, newRecoveryCodes, openSession, proofFits, readTicket, saltFor, secondStepFits, useTicket, type AccountRow } from './auth'
import { lock, newTotpSecret, orderToken, sha256, threadToken, totpCode, unlock } from './crypto'
import { emailReady } from './env'
import { field, ipOf, limited, PERSON, read, sendSoon, type App, type Ctx } from './http'
import { mail } from './mail'
import { reviewKey } from './order-work'
import { linesOf, messageOf, type OrderRow } from './orders'
import { step } from './step'

/** Everything a signed-in person can do with their own account. Used by customers, staff and owners alike. */
export const account = new Hono<App>()

const publicSelf = (a: AccountRow, env: App['Bindings']) => ({
  email: a.email, name: a.name, role: a.role, language: a.language, confirmed: a.email_confirmed_at !== null || !emailReady(env), twoStep: a.totp_on === 1,
  phone: a.phone, street: a.street, unit: a.unit, city: a.city, postal: a.postal, created: a.created_at,
})
const agent = (c: Ctx) => c.req.header('user-agent') ?? ''
const enter = async (c: Ctx, a: AccountRow, now: number) => {
  const cookie = await openSession(c.env, a, agent(c), now)
  if (!cookie) return c.json({ error: 'wrong' }, 401)
  c.header('set-cookie', cookie)
  return c.json({ me: publicSelf(a, c.env) })
}

account.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && await limited(c, c.env.LIMIT_SIGN_IN, 'account')) return c.json({ error: 'slow-down' }, 429)
  return next()
})

account.get('/', (c) => { const me = c.get('me'); return c.json({ me: me ? publicSelf(me.account, c.env) : null }) })

/** The value the browser mixes into the password. Unknown addresses get one too, always the same.
    Only signing up says that an address is taken: the person has to know why it does not work, and tries are limited. */
account.post('/salt', async (c) => {
  const input = await read(c, z.strictObject({ email: field.email }))
  if (!input) return c.json({ error: 'email' }, 400)
  return c.json({ salt: (await byEmail(c.env.DB, input.email))?.salt ?? await saltFor(c.env, input.email) })
})

account.post('/sign-up', async (c) => {
  const input = await read(c, z.strictObject({ email: field.email, name: field.name, proof: field.proof, language: field.language }))
  if (!input) return c.json({ error: 'input' }, 400)
  const now = Date.now()
  if (!(await mayAsk(c.env, 'sign-up', ipOf(c), now))) return c.json({ error: 'later' }, 429)
  const id = crypto.randomUUID()
  const made = await c.env.DB.prepare(`INSERT INTO account (id, email, name, role, language, salt, password_hash, created_at, seen_at) VALUES (?, ?, ?, 'customer', ?, ?, ?, ?, ?)
    ON CONFLICT (email) DO NOTHING RETURNING *`).bind(id, input.email, input.name, input.language, await saltFor(c.env, input.email), await hashProof(c.env, id, input.proof), now, now).first<AccountRow>()
  if (!made) return c.json({ error: 'taken' }, 409)
  await mail(c.env.DB, { kind: 'confirm', to: made.email, language: made.language, account: id }, now).run()
  sendSoon(c)
  return enter(c, made, now)
})

account.post('/sign-in', async (c) => {
  const input = await read(c, z.strictObject({ email: field.email, proof: field.proof, code: z.string().max(20).optional() }))
  if (!input) return c.json({ error: 'wrong' }, 400)
  const now = Date.now()
  if (!(await mayTry(c.env, input.email, ipOf(c), now))) return c.json({ error: 'locked' }, 429)
  const found = await byEmail(c.env.DB, input.email)
  if (!found || !found.active || !(await proofFits(c.env, found, input.proof))) return c.json({ error: 'wrong' }, 401)
  if (found.totp_on) {
    if (!input.code) {
      await giveTryBack(c.env, input.email, ipOf(c))
      return c.json({ error: 'code-needed' }, 401)
    }
    if (!(await mayTryCode(c.env, found.id, now))) return c.json({ error: 'locked' }, 429)
    if (!(await secondStepFits(c.env, found, input.code, now))) return c.json({ error: 'code-wrong' }, 401)
    await forgiveCodes(c.env, found.id)
  }
  await forgiveFails(c.env, input.email, ipOf(c))
  return enter(c, found, now)
})

account.post('/sign-out', async (c) => {
  const me = c.get('me')
  if (me) await c.env.DB.prepare('DELETE FROM session WHERE id_hash = ?').bind(me.session).run()
  c.header('set-cookie', cookieFor(c.env, '', 0))
  return c.json({ ok: true })
})

/** The answer is the same whether the address is known or not. */
account.post('/forgot', async (c) => {
  const input = await read(c, z.strictObject({ email: field.email, language: field.language }))
  if (!input) return c.json({ error: 'email' }, 400)
  const now = Date.now()
  if (!(await mayAsk(c.env, 'forgot', ipOf(c), now))) return c.json({ error: 'later' }, 429)
  const found = await byEmail(c.env.DB, input.email)
  if (found?.active && emailReady(c.env)) {
    // One every ten minutes for each account, so nobody can fill a stranger's mailbox. After a change of password, the next one may go at once.
    const now10 = `${Math.floor(now / 600_000)}:${(await sha256(found.password_hash ?? '')).slice(0, 12)}`
    await mail(c.env.DB, { kind: 'reset', to: found.email, language: input.language, account: found.id, dedupe: `reset:${found.id}:${now10}` }, now).run()
    sendSoon(c)
  }
  return c.json({ ok: true, email: emailReady(c.env) })
})
account.post('/ticket', async (c) => {
  const input = await read(c, z.strictObject({ token: field.token }))
  const ticket = input && await readTicket(c.env.DB, input.token, Date.now())
  const owner = ticket && await byId(c.env.DB, ticket.account_id)
  if (!owner || !owner.active) return c.json({ error: 'link' }, 404)
  return c.json({ kind: ticket.kind, email: ticket.email ?? owner.email, name: owner.name, salt: owner.salt, team: owner.role !== 'customer' })
})
account.post('/new-password', async (c) => {
  const input = await read(c, z.strictObject({ token: field.token, proof: field.proof }))
  const now = Date.now()
  const seen = input && await readTicket(c.env.DB, input.token, now)
  const before = seen && await byId(c.env.DB, seen.account_id)
  const ticket = before && await useTicket(c.env.DB, input.token, ['reset', 'invite'], now)
  if (!ticket) return c.json({ error: 'link' }, 404)
  const [row] = await c.env.DB.batch<AccountRow>([
    // The link came by email, so whoever has it reads that mailbox. It counts only while the account still has that address.
    c.env.DB.prepare('UPDATE account SET password_hash = ?, email_confirmed_at = COALESCE(email_confirmed_at, ?) WHERE id = ? AND active = 1 AND email = ? RETURNING *').bind(await hashProof(c.env, ticket.account_id, input!.proof), emailReady(c.env) ? now : null, ticket.account_id, before.email),
    c.env.DB.prepare('DELETE FROM session WHERE account_id = ?').bind(ticket.account_id),
    ...dropLinks(c.env.DB, ticket.account_id),
  ])
  const changed = row!.results[0]
  if (!changed) return c.json({ error: 'link' }, 404)
  await forgiveFails(c.env, changed.email, ipOf(c))
  await forgiveCodes(c.env, changed.id)
  if (ticket.kind === 'reset') await mail(c.env.DB, { kind: 'changed', to: changed.email, language: changed.language, data: { what: 'password' } }, now).run()
  sendSoon(c)
  // The second step is never skipped: whoever only controls the mailbox does not get in.
  return changed.totp_on ? c.json({ me: null }) : enter(c, changed, now)
})
account.post('/confirm', async (c) => {
  const input = await read(c, z.strictObject({ token: field.token }))
  const now = Date.now()
  // Read before the link is used: when the password changes in between, the address stays as it is.
  const seen = input && await readTicket(c.env.DB, input.token, now)
  const before = seen && await byId(c.env.DB, seen.account_id)
  const ticket = before && await useTicket(c.env.DB, input.token, ['confirm', 'email'], now)
  if (!ticket) return c.json({ error: 'link' }, 404)
  if (ticket.kind === 'confirm') {
    await c.env.DB.prepare('UPDATE account SET email_confirmed_at = ? WHERE id = ?').bind(now, ticket.account_id).run()
    return c.json({ ok: true, kind: 'confirm' })
  }
  const problem = await changeEmail(c, before, ticket.email!, now, true)
  return problem ? c.json({ error: problem === 'wrong' ? 'link' : problem }, 409) : c.json({ ok: true, kind: 'email' })
})

async function changeEmail(c: Ctx, a: AccountRow, email: string, now: number, confirmed: boolean) {
  try {
    const done = await step(c.env.DB, c.env.DB.prepare('UPDATE account SET email = ?, email_confirmed_at = ? WHERE id = ? AND password_hash = ?').bind(email, confirmed ? now : null, a.id, a.password_hash), [
      // Old reset links went to the old mailbox.
      ...dropLinks(c.env.DB, a.id),
      ...(a.role === 'customer' ? [] : [act(c.env.DB, a.name, 'own-email-changed', a.name, '', now)]),
      mail(c.env.DB, { kind: 'changed', to: a.email, language: a.language, data: { what: 'email' } }, now),
    ])
    if (!done) return 'wrong'
  } catch (error) {
    if (/UNIQUE constraint failed: account\.email/.test(messageOf(error))) return 'taken'
    throw error
  }
  sendSoon(c)
  return null
}

// From here on only for signed-in people.
account.use('*', async (c, next) => (c.get('me') ? next() : c.json({ error: 'sign-in' }, 401)))
const own = (c: Ctx) => c.get('me')!.account
/**
 * Every change below names the password that was checked. When it was replaced at the same moment, for example by the real owner
 * who asked for a new one, nothing happens: a check that is a few milliseconds old opens nothing.
 */
const SAME = 'id = ? AND password_hash = ?'
/** These send emails, so each connection has a few a day. */
const mayChange = (c: Ctx, now: number) => mayAsk(c.env, 'change', ipOf(c), now)
/** A stolen, still open browser must not be enough to take an account over: the password is asked again and wrong ones count. */
async function passwordAgain(c: Ctx, proof: string, now: number) {
  const a = own(c)
  if (!(await mayTry(c.env, a.email, ipOf(c), now))) return 'locked'
  if (!(await proofFits(c.env, a, proof))) return 'wrong'
  await forgiveFails(c.env, a.email, ipOf(c))
  return null
}

account.get('/salt', (c) => c.json({ salt: own(c).salt }))
account.post('/details', async (c) => {
  const input = await read(c, z.strictObject({ ...PERSON, name: field.name, postal: z.string().max(12).nullable(), language: field.language }))
  if (!input) return c.json({ error: 'input' }, 400)
  const postal = input.postal ? cleanPostal(input.postal) : null
  if (input.postal && !postal) return c.json({ error: 'postal' }, 422)
  await c.env.DB.prepare('UPDATE account SET name = ?, phone = ?, street = ?, unit = ?, city = ?, postal = ?, language = ? WHERE id = ?')
    .bind(input.name, input.phone, input.street, input.unit, input.city, postal, input.language, own(c).id).run()
  return c.json({ me: publicSelf((await byId(c.env.DB, own(c).id))!, c.env) })
})
account.post('/password', async (c) => {
  const input = await read(c, z.strictObject({ proof: field.proof, next: field.proof }))
  if (!input) return c.json({ error: 'input' }, 400)
  const now = Date.now()
  const problem = await passwordAgain(c, input.proof, now)
  if (problem) return c.json({ error: problem }, 403)
  if (!(await mayChange(c, now))) return c.json({ error: 'later' }, 429)
  const me = c.get('me')!
  const done = await step(c.env.DB, c.env.DB.prepare(`UPDATE account SET password_hash = ? WHERE ${SAME}`).bind(await hashProof(c.env, me.account.id, input.next), me.account.id, me.account.password_hash), [
    c.env.DB.prepare('DELETE FROM session WHERE account_id = ? AND id_hash <> ?').bind(me.account.id, me.session),
    ...dropLinks(c.env.DB, me.account.id),
    ...(me.account.role === 'customer' ? [] : [act(c.env.DB, me.account.name, 'own-password-changed', me.account.name, '', now)]),
    mail(c.env.DB, { kind: 'changed', to: me.account.email, language: me.account.language, data: { what: 'password' } }, now),
  ])
  if (!done) return c.json({ error: 'wrong' }, 403)
  sendSoon(c)
  return c.json({ ok: true })
})
account.post('/email', async (c) => {
  const input = await read(c, z.strictObject({ proof: field.proof, email: field.email }))
  if (!input) return c.json({ error: 'email' }, 400)
  const now = Date.now()
  const problem = await passwordAgain(c, input.proof, now)
  if (problem) return c.json({ error: problem }, 403)
  const a = own(c)
  if (input.email === a.email) return c.json({ ok: true, wait: false })
  if (!(await mayChange(c, now))) return c.json({ error: 'later' }, 429)
  if (emailReady(c.env)) {
    // Whether the new address is taken is said only to the person who can read its mailbox.
    const waits = await mail(c.env.DB, { kind: 'email', to: input.email, language: a.language, account: a.id, ifPassword: a.password_hash }, now).run()
    if (!waits.meta.changes) return c.json({ error: 'wrong' }, 403)
    sendSoon(c)
    return c.json({ ok: true, wait: true })
  }
  const refused = await changeEmail(c, a, input.email, now, false)
  if (refused) return c.json({ error: refused }, refused === 'wrong' ? 403 : 409)
  return c.json({ ok: true, wait: false })
})
account.post('/confirm-again', async (c) => {
  const a = own(c)
  if (!(await mayChange(c, Date.now()))) return c.json({ error: 'later' }, 429)
  if (a.email_confirmed_at === null) await mail(c.env.DB, { kind: 'confirm', to: a.email, language: a.language, account: a.id, dedupe: `confirm:${a.id}:${Math.floor(Date.now() / 600_000)}` }, Date.now()).run()
  sendSoon(c)
  return c.json({ ok: true })
})

account.get('/sessions', async (c) => {
  const me = c.get('me')!
  const { results } = await c.env.DB.prepare('SELECT id_hash, device, created_at, seen_at FROM session WHERE account_id = ? AND expires_at > ? ORDER BY seen_at DESC')
    .bind(me.account.id, Date.now()).all<{ id_hash: string; device: string; created_at: number; seen_at: number }>()
  return c.json({ sessions: results.map((s) => ({ device: s.device, since: s.created_at, seen: s.seen_at, here: s.id_hash === me.session })) })
})
account.post('/sign-out-others', async (c) => {
  const me = c.get('me')!
  await c.env.DB.prepare('DELETE FROM session WHERE account_id = ? AND id_hash <> ?').bind(me.account.id, me.session).run()
  return c.json({ ok: true })
})

account.post('/two-step/start', async (c) => {
  const input = await read(c, z.strictObject({ proof: field.proof }))
  const a = own(c)
  if (!input) return c.json({ error: 'input' }, 400)
  if (a.totp_on) return c.json({ error: 'already' }, 409)
  // Otherwise a stranger could sign up with somebody's address and shut the real person out for good.
  if (emailReady(c.env) && a.email_confirmed_at === null) return c.json({ error: 'confirm-first' }, 403)
  const problem = await passwordAgain(c, input.proof, Date.now())
  if (problem) return c.json({ error: problem }, 403)
  const secret = newTotpSecret()
  const ready = await c.env.DB.prepare(`UPDATE account SET totp_secret = ? WHERE ${SAME} AND totp_on = 0 RETURNING id`).bind(await lock(c.env.ACCOUNT_SECRET, secret), a.id, a.password_hash).first()
  if (!ready) return c.json({ error: 'wrong' }, 403)
  return c.json({ secret, link: `otpauth://totp/Solvane:${encodeURIComponent(a.email)}?secret=${secret}&issuer=Solvane` })
})
account.post('/two-step/on', async (c) => {
  const input = await read(c, z.strictObject({ code: z.string().regex(/^\s*\d{3}\s?\d{3}\s*$/) }))
  const a = own(c)
  if (!input || !a.totp_secret || a.totp_on) return c.json({ error: 'code-wrong' }, 400)
  const now = Date.now()
  const secret = await unlock(c.env.ACCOUNT_SECRET, a.totp_secret)
  const slot = Math.floor(now / 30_000)
  const typed = input.code.replace(/\s/g, '')
  const hit = (await Promise.all([slot - 1, slot, slot + 1].map(async (s) => ({ s, code: await totpCode(secret, s) })))).find((x) => x.code === typed)
  if (!hit) return c.json({ error: 'code-wrong' }, 400)
  const { codes, save } = await newRecoveryCodes(c.env, a.id)
  const done = await step(c.env.DB, c.env.DB.prepare(`UPDATE account SET totp_on = 1, totp_step = ? WHERE ${SAME} AND totp_on = 0 AND totp_secret = ?`).bind(hit.s, a.id, a.password_hash, a.totp_secret), [
    ...save,
    ...(a.role === 'customer' ? [] : [act(c.env.DB, a.name, 'two-step-on', a.name, '', now)]),
  ])
  if (!done) return c.json({ error: 'code-wrong' }, 400)
  return c.json({ codes })
})
account.post('/two-step/off', async (c) => {
  const input = await read(c, z.strictObject({ proof: field.proof }))
  if (!input) return c.json({ error: 'input' }, 400)
  const a = own(c)
  const now = Date.now()
  const problem = await passwordAgain(c, input.proof, now)
  if (problem) return c.json({ error: problem }, 403)
  if (!a.totp_on) return c.json({ ok: true })
  if (!(await mayChange(c, now))) return c.json({ error: 'later' }, 429)
  const done = await step(c.env.DB, c.env.DB.prepare(`UPDATE account SET totp_on = 0, totp_secret = NULL WHERE ${SAME} AND totp_on = 1`).bind(a.id, a.password_hash), [
    c.env.DB.prepare('DELETE FROM recovery_code WHERE account_id = ?').bind(a.id),
    ...(a.role === 'customer' ? [] : [act(c.env.DB, a.name, 'two-step-off', a.name, '', now)]),
    mail(c.env.DB, { kind: 'changed', to: a.email, language: a.language, data: { what: 'twoStep' } }, now),
  ])
  if (!done) return c.json({ error: 'wrong' }, 403)
  sendSoon(c)
  return c.json({ ok: true })
})

const ordersOf = async (c: Ctx) => (await c.env.DB.prepare("SELECT * FROM orders WHERE account_id = ? AND state NOT IN ('new', 'expired') ORDER BY created_at DESC LIMIT 50").bind(own(c).id).all<OrderRow>()).results
account.get('/orders', async (c) => {
  const orders = await Promise.all((await ordersOf(c)).map(async (o) => ({
    id: o.id, key: await orderToken(c.env.ORDER_TOKEN_SECRET, o.id), number: o.number, state: o.state, mode: o.mode, sent: o.sent_at, created: o.created_at, total: o.total,
    lines: (await linesOf(c.env.DB, o.id)).map((l) => ({ product: l.product_id, skus: l.choice.split(','), qty: l.qty })),
  })))
  return c.json({ orders })
})
account.get('/messages', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT id, topic, order_number, state, changed_at FROM thread WHERE account_id = ? ORDER BY changed_at DESC LIMIT 50').bind(own(c).id)
    .all<{ id: string; topic: string; order_number: string | null; state: string; changed_at: number }>()
  return c.json({ threads: await Promise.all(results.map(async (t) => ({ ...t, key: await threadToken(c.env.ORDER_TOKEN_SECRET, t.id) }))) })
})
const savedOf = async (c: Ctx) => (await c.env.DB.prepare('SELECT product_id FROM saved_product WHERE account_id = ?').bind(own(c).id).all<{ product_id: string }>()).results.map((r) => r.product_id)
account.get('/saved', async (c) => c.json({ saved: await savedOf(c) }))
account.post('/saved', async (c) => {
  const input = await read(c, z.strictObject({ add: z.array(z.string().max(45)).max(50), remove: z.array(z.string().max(45)).max(50) }))
  if (!input) return c.json({ error: 'input' }, 400)
  const id = own(c).id
  const all = [
    ...input.add.map((p) => c.env.DB.prepare('INSERT OR IGNORE INTO saved_product SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM saved_product WHERE account_id = ?1) < 100').bind(id, p)),
    ...input.remove.map((p) => c.env.DB.prepare('DELETE FROM saved_product WHERE account_id = ? AND product_id = ?').bind(id, p)),
  ]
  if (all.length) await c.env.DB.batch(all)
  return c.json({ saved: await savedOf(c) })
})

/** Everything we hold about this person, in one file. What belongs only to the address is included once that address is proven. */
account.get('/export', async (c) => {
  const a = own(c)
  const db = c.env.DB
  const email = a.email_confirmed_at !== null ? a.email : null
  const of = 'IN (SELECT id FROM orders WHERE account_id = ?1 OR email = ?2)'
  const [orders, lines, refunds, returns, reviews, threads, messages, alerts, devices, emails] = (await db.batch<Record<string, unknown>>([
    db.prepare("SELECT * FROM orders WHERE (account_id = ?1 OR email = ?2) AND state <> 'new' ORDER BY created_at DESC").bind(a.id, email),
    db.prepare(`SELECT * FROM order_line WHERE order_id ${of} ORDER BY order_id, line_no`).bind(a.id, email),
    db.prepare(`SELECT order_id, amount, state, created_at, done_at FROM refund WHERE order_id ${of}`).bind(a.id, email),
    db.prepare(`SELECT order_id, state, reason, note, lines, answer, created_at, changed_at FROM return_request WHERE order_id ${of}`).bind(a.id, email),
    db.prepare(`SELECT order_id, product_id, name, stars, text, language, state, answer, created_at FROM review WHERE person_key = ?3 OR order_id ${of}`).bind(a.id, email, email && await reviewKey(c.env, email)),
    db.prepare('SELECT id, name, email, topic, order_number, state, created_at, changed_at FROM thread WHERE account_id = ?1 OR email = ?2').bind(a.id, email),
    db.prepare('SELECT thread_id, from_team, text, created_at FROM message WHERE thread_id IN (SELECT id FROM thread WHERE account_id = ?1 OR email = ?2) ORDER BY id').bind(a.id, email),
    db.prepare('SELECT sku_id, language, created_at FROM stock_alert WHERE email = ?1').bind(email),
    db.prepare('SELECT device, created_at, seen_at, expires_at FROM session WHERE account_id = ?1').bind(a.id),
    db.prepare(`SELECT kind, address, state, created_at, sent_at FROM mail WHERE account_id = ?1 OR order_id ${of}`).bind(a.id, email),
  ])).map((r) => r.results)
  const data = {
    account: publicSelf(a, c.env), saved: await savedOf(c), devices,
    orders: orders!.map(({ request_hash: _1, attempt_id: _2, account_id: _3, view_token_hash: _4, ...o }) => ({ ...o, lines: lines!.filter((l) => l.order_id === o.id) })),
    refunds, returns, reviews, messages: threads!.map((t) => ({ ...t, messages: messages!.filter((m) => m.thread_id === t.id) })), backInStock: alerts, emails,
  }
  c.header('content-disposition', 'attachment; filename="solvane-my-data.json"')
  return c.body(JSON.stringify(data, null, 2), 200, { 'content-type': 'application/json' })
})
account.post('/delete', async (c) => {
  const input = await read(c, z.strictObject({ proof: field.proof }))
  if (!input) return c.json({ error: 'input' }, 400)
  const problem = await passwordAgain(c, input.proof, Date.now())
  if (problem) return c.json({ error: problem }, 403)
  try {
    // The first line changes nothing. It only asks whether this is still the account whose password was checked.
    const done = await step(c.env.DB, c.env.DB.prepare(`UPDATE account SET seen_at = seen_at WHERE ${SAME}`).bind(own(c).id, own(c).password_hash), [
      c.env.DB.prepare('DELETE FROM thread WHERE account_id = ?').bind(own(c).id),
      c.env.DB.prepare('DELETE FROM stock_alert WHERE email = ?').bind(own(c).email_confirmed_at === null ? null : own(c).email),
      c.env.DB.prepare('DELETE FROM account WHERE id = ?').bind(own(c).id),
    ])
    if (!done) return c.json({ error: 'wrong' }, 403)
  } catch (error) {
    if (/last owner/.test(messageOf(error))) return c.json({ error: 'last-owner' }, 409)
    throw error
  }
  c.header('set-cookie', cookieFor(c.env, '', 0))
  return c.json({ ok: true })
})
