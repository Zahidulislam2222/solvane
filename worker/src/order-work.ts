import { shownProducts } from '../../shared/catalogue'
import { act } from './auth'
import { hmac } from './crypto'
import { DAY, log, shop, type Env } from './env'
import { orderMail } from './mail'
import { linesOf, messageOf, orderById, type OrderRow } from './orders'
import { PaymentRefused, type PaymentGateway } from './payment'
import { step } from './step'

/** Everything that happens to an order after the payment. Each step names the state it expects; zero changed rows means nothing happened. */

export type RefundRow = { id: string; order_id: string; amount: number; reason: string; who: string; state: 'asked' | 'done' | 'failed'; stripe_id: string | null; created_at: number; done_at: number | null }
export type ReturnRow = { id: string; order_id: string; state: 'asked' | 'approved' | 'refused' | 'received'; reason: string; note: string; lines: string; answer: string; created_at: number; changed_at: number }
export const refundsOf = async (db: D1Database, id: string) => (await db.prepare('SELECT * FROM refund WHERE order_id = ? ORDER BY created_at').bind(id).all<RefundRow>()).results
export const returnsOf = async (db: D1Database, id: string) => (await db.prepare('SELECT * FROM return_request WHERE order_id = ? ORDER BY created_at DESC').bind(id).all<ReturnRow>()).results

export const prepare = (db: D1Database, o: OrderRow, who: string, now: number) =>
  step(db, db.prepare("UPDATE orders SET state = 'prepared', prepared_at = ? WHERE id = ? AND state = 'paid' RETURNING id").bind(now, o.id), [
    act(db, who, 'order-prepared', o.number, '', now), ...(o.mode === 'pickup' ? orderMail(db, o, 'ready', now, undefined, `ready:${o.id}`) : []),
  ])
export const send = (db: D1Database, o: OrderRow, carrier: string, tracking: string, who: string, now: number) =>
  step(db, db.prepare("UPDATE orders SET sent_at = COALESCE(sent_at, ?), carrier = ?, tracking = ? WHERE id = ? AND state = 'prepared' AND mode = 'delivery' RETURNING id")
    .bind(now, carrier, tracking, o.id), [act(db, who, o.sent_at ? 'tracking-corrected' : 'order-sent', o.number, [carrier, tracking].filter(Boolean).join(' '), now), ...orderMail(db, o, 'sent', now, undefined, `sent:${o.id}`)])
export const finish = (db: D1Database, o: OrderRow, who: string, now: number) =>
  step(db, db.prepare("UPDATE orders SET state = 'closed', closed_at = ? WHERE id = ? AND (state = 'needs_owner' OR (state = 'prepared' AND (mode = 'pickup' OR sent_at IS NOT NULL))) RETURNING id")
    .bind(now, o.id), [act(db, who, 'order-closed', o.number, '', now)])

/** What is left to give back, written down as one refund. The database refuses more than was paid. */
const refundRest = (db: D1Database, id: string, order: string, reason: string, who: string, now: number) =>
  db.prepare(`INSERT INTO refund (id, order_id, amount, reason, who, state, created_at)
    SELECT ?1, o.id, o.total - (SELECT COALESCE(SUM(amount), 0) FROM refund WHERE order_id = o.id AND state <> 'failed'), ?3, ?4, 'asked', ?5 FROM orders o
     WHERE o.id = ?2 AND o.state = 'cancelled' AND o.payment_id IS NOT NULL
       AND o.total > (SELECT COALESCE(SUM(amount), 0) FROM refund WHERE order_id = o.id AND state <> 'failed') RETURNING id`)
    .bind(id, order, reason, who, now)

/** Cancels, gives the stock back (by trigger) and pays the rest back. A customer may do it only until the order is prepared. */
export async function cancel(env: Env, pay: PaymentGateway, o: OrderRow, who: string, by: 'customer' | 'team', now: number) {
  const db = env.DB
  // A payment that did not match its order: a person has to look at it in Stripe, a machine must not guess the amount.
  const sure = o.state !== 'needs_owner' || Boolean(o.owner_note?.startsWith('paid after'))
  const refund = crypto.randomUUID()
  const allowed = by === 'customer' ? "state = 'paid'" : "(state IN ('paid', 'needs_owner') OR (state = 'prepared' AND sent_at IS NULL))"
  const done = await step(db, db.prepare(`UPDATE orders SET state = 'cancelled', closed_at = ? WHERE id = ? AND ${allowed} RETURNING id`).bind(now, o.id), [
    ...(sure ? [refundRest(db, refund, o.id, 'cancelled', who, now)] : []),
    act(db, who, 'order-cancelled', o.number, '', now), ...orderMail(db, o, 'cancelled', now, { sure }, `cancelled:${o.id}`),
  ])
  if (!done) return false
  await payBack(env, pay, refund, now)
  return true
}

/** `id` comes from the browser, one for each decision to pay back. After a lost answer the same decision arrives again and changes nothing. */
export async function refund(env: Env, pay: PaymentGateway, o: OrderRow, id: string, amount: number, reason: string, who: string, now: number): Promise<'ok' | 'too-much' | 'moved-on'> {
  const known = async () => {
    const row = await env.DB.prepare('SELECT order_id, amount FROM refund WHERE id = ?').bind(id).first<{ order_id: string; amount: number }>()
    return row && (row.order_id === o.id && row.amount === amount ? 'ok' : 'moved-on')
  }
  const before = await known()
  if (before) return before
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO refund (id, order_id, amount, reason, who, state, created_at) VALUES (?, ?, ?, ?, ?, 'asked', ?)").bind(id, o.id, amount, reason, who, now),
      act(env.DB, who, 'refund', o.number, (amount / 100).toFixed(2), now), ...orderMail(env.DB, o, 'refund', now, { amount }),
    ])
  } catch (error) {
    // The same click twice at the same moment: the other one won.
    const other = await known()
    if (other) return other
    if (/refund too large/.test(messageOf(error))) return 'too-much'
    throw error
  }
  await payBack(env, pay, id, now)
  return 'ok'
}

/** Asks Stripe for one written refund. Without an answer it stays "asked", and the timer asks again with the same number. */
async function payBack(env: Env, pay: PaymentGateway, id: string, now: number) {
  const row = await env.DB.prepare("SELECT r.*, o.payment_id, o.number FROM refund r JOIN orders o ON o.id = r.order_id WHERE r.id = ? AND r.state = 'asked'")
    .bind(id).first<RefundRow & { payment_id: string; number: string }>()
  if (!row) return
  const end = (state: 'done' | 'failed', stripe: string | null) => env.DB.batch([
    env.DB.prepare("UPDATE refund SET state = ?, stripe_id = ?, done_at = ? WHERE id = ? AND state = 'asked'").bind(state, stripe, now, id),
    ...(state === 'failed' ? [env.DB.prepare('INSERT OR IGNORE INTO notice (kind, detail, created_at) VALUES (?, ?, ?)').bind('refund-failed', row.number, now)] : []),
  ])
  try {
    const answer = await pay.refund({ id, payment: row.payment_id, amount: row.amount })
    await end(answer.failed ? 'failed' : 'done', answer.id)
  } catch (error) {
    if (error instanceof PaymentRefused) await end('failed', null)
    log('refund-not-done', { refund: id, reason: error instanceof Error ? error.name : 'unknown' })
  }
}
export async function finishRefunds(env: Env, pay: PaymentGateway, now: number) {
  const { results } = await env.DB.prepare("SELECT id FROM refund WHERE state = 'asked' ORDER BY created_at LIMIT 5").all<{ id: string }>()
  for (const { id } of results) await payBack(env, pay, id, now)
}

/** Until when something may be sent back. Counted from the day it was handed over, and never past the day the order is deleted. */
export const returnUntil = (o: OrderRow, days: number) => (o.state === 'closed' && o.closed_at && days ? Math.min(o.closed_at + days * DAY, o.delete_after) : null)
type ReturnLine = { line: number; qty: number }
/** How many pieces of each line are back already. A return that was refused does not count. */
export function sentBack(returns: ReturnRow[]) {
  const back = new Map<number, number>()
  for (const r of returns) if (r.state === 'received') for (const l of JSON.parse(r.lines) as ReturnLine[]) back.set(l.line, (back.get(l.line) ?? 0) + l.qty)
  return back
}
export async function askReturn(db: D1Database, o: OrderRow, days: number, wanted: ReturnLine[], reason: string, note: string, now: number): Promise<'ok' | 'late' | 'lines' | 'open'> {
  const until = returnUntil(o, days)
  if (!until || now > until) return 'late'
  const [lines, before] = await Promise.all([linesOf(db, o.id), returnsOf(db, o.id)])
  if (before.some((r) => r.state === 'asked' || r.state === 'approved')) return 'open'
  const back = sentBack(before)
  const fits = wanted.length > 0 && new Set(wanted.map((w) => w.line)).size === wanted.length
    && wanted.every((w) => { const l = lines.find((x) => x.line_no === w.line); return l && w.qty >= 1 && w.qty <= l.qty - (back.get(w.line) ?? 0) })
  if (!fits) return 'lines'
  const made = await step(db, db.prepare(`INSERT INTO return_request (id, order_id, state, reason, note, lines, created_at, changed_at) VALUES (?, ?, 'asked', ?, ?, ?, ?, ?)
      ON CONFLICT DO NOTHING RETURNING id`).bind(crypto.randomUUID(), o.id, reason, note, JSON.stringify(wanted), now, now),
  [act(db, 'customer', 'return-asked', o.number, '', now), ...orderMail(db, o, 'returnAsked', now)])
  if (!made) return 'open'
  return 'ok'
}

/** What the chosen pieces cost, with their share of the discounts and of the tax. Delivery is not part of it. */
export function returnValue(o: OrderRow, lines: { line_no: number; qty: number; unit_price: number }[], wanted: ReturnLine[]) {
  const goods = wanted.reduce((sum, w) => sum + w.qty * (lines.find((l) => l.line_no === w.line)?.unit_price ?? 0), 0)
  const paidForGoods = o.subtotal - o.discount
  const taxed = o.subtotal - o.discount + o.delivery
  const part = o.subtotal ? goods * paidForGoods / o.subtotal : 0
  return Math.min(o.total, Math.round(part + (taxed ? part * o.tax / taxed : 0)))
}

export async function answerReturn(db: D1Database, r: ReturnRow, yes: boolean, answer: string, who: string, now: number) {
  const o = await orderById(db, r.order_id)
  if (!o) return false
  return step(db, db.prepare("UPDATE return_request SET state = ?, answer = ?, changed_at = ? WHERE id = ? AND state = 'asked' RETURNING id").bind(yes ? 'approved' : 'refused', answer, now, r.id),
    [act(db, who, yes ? 'return-accepted' : 'return-refused', o.number, '', now), ...orderMail(db, o, 'returnAnswer', now, { yes, text: answer })])
}
/** The parcel is back. The pieces go on the shelf again only if the team says they can be sold. */
export async function receiveReturn(db: D1Database, r: ReturnRow, restock: boolean, who: string, now: number) {
  const o = await orderById(db, r.order_id)
  if (!o) return false
  const { results: parts } = await db.prepare('SELECT line_no, sku_id FROM order_line_part WHERE order_id = ?').bind(o.id).all<{ line_no: number; sku_id: string }>()
  const more = new Map<string, number>()
  for (const w of JSON.parse(r.lines) as ReturnLine[]) for (const p of parts) if (p.line_no === w.line) more.set(p.sku_id, (more.get(p.sku_id) ?? 0) + w.qty)
  return step(db, db.prepare("UPDATE return_request SET state = 'received', changed_at = ? WHERE id = ? AND state = 'approved' RETURNING id").bind(now, r.id), [
    act(db, who, 'return-received', o.number, restock ? 'back in stock' : 'not back in stock', now),
    ...(restock ? [...more].map(([sku, n]) => db.prepare('INSERT INTO stock_change (sku_id, delta, reason, who, created_at) VALUES (?, ?, ?, ?, ?)').bind(sku, n, `return ${o.number}`, who, now)) : []),
  ])
}

/** Tells people who asked, once, when a part is there again, whatever brought it back: a delivery, a cancelled order or a return.
    A few at a time, first come first served, so the emails of one busy product do not fill the day. */
export async function tellWaiting(db: D1Database, now: number) {
  const { results } = await db.prepare('SELECT DISTINCT a.sku_id FROM stock_alert a JOIN stock s ON s.sku_id = a.sku_id WHERE s.available > 0').all<{ sku_id: string }>()
  for (const { sku_id: sku } of results) {
    const product = shownProducts().find((p) => p.choices?.some((x) => x.sku === sku) || (p.builder && sku.startsWith(`${p.id}-`)))
    if (!product) continue
    const some = 'SELECT rowid FROM stock_alert WHERE sku_id = ?1 ORDER BY created_at, rowid LIMIT MAX(0, ?2 - (SELECT COUNT(*) FROM mail WHERE kind = \'back\' AND state = \'waiting\'))'
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO mail (dedupe, kind, address, language, data, state, next_try_at, created_at)
        SELECT 'back:' || lower(hex(randomblob(16))), 'back', email, language, ?3, 'waiting', ?4, ?4 FROM stock_alert WHERE rowid IN (${some})`).bind(sku, shop.emailsPerDayAnyone, JSON.stringify({ sku, product: product.id }), now),
      // The rows just queued: their address stands in a waiting email for this part.
      db.prepare("DELETE FROM stock_alert WHERE sku_id = ?1 AND email IN (SELECT address FROM mail WHERE kind = 'back' AND state = 'waiting' AND json_extract(data, '$.sku') = ?1)").bind(sku),
    ])
  }
}

/** Finds the reviews of a person after their orders are gone, without keeping the address itself. */
export const reviewKey = (env: Env, email: string) => hmac(env.ACCOUNT_SECRET, `review:${email.toLowerCase()}`)

/** Forgets a person: name and address on finished orders, reviews, messages, waiting emails and alerts. Amounts stay until the orders end.
    Not while an order is open: it could not be delivered any more. `email`: null when nobody has proven that the address belongs to this account. */
export async function forget(env: Env, person: { id: string | null; email: string | null }, who: string, now: number) {
  const db = env.DB
  const mine = 'SELECT id FROM orders WHERE email = ?1 OR account_id = ?2'
  const open = await db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE id IN (${mine}) AND state IN ('waiting','paid','prepared','needs_owner')`).bind(person.email, person.id).first<{ n: number }>()
  if (open?.n) return 'open-orders' as const
  const both = [person.email, person.id] as const
  const done = await db.batch([
    db.prepare(`DELETE FROM review WHERE person_key = ?3 OR order_id IN (${mine})`).bind(...both, person.email && await reviewKey(env, person.email)),
    db.prepare(`UPDATE return_request SET note = '', answer = '' WHERE order_id IN (${mine})`).bind(...both),
    db.prepare(`DELETE FROM order_note WHERE order_id IN (${mine})`).bind(...both),
    db.prepare(`DELETE FROM mail WHERE address = ?1 OR account_id = ?2 OR order_id IN (${mine})`).bind(...both),
    db.prepare('DELETE FROM thread WHERE email = ?1 OR account_id = ?2').bind(...both),
    db.prepare('DELETE FROM stock_alert WHERE email = ?').bind(person.email),
    db.prepare(`UPDATE orders SET name = NULL, email = NULL, phone = NULL, street = NULL, unit = NULL, city = NULL, postal = NULL WHERE email = ?1 OR account_id = ?2`).bind(...both),
    db.prepare("DELETE FROM account WHERE id = ? AND role = 'customer'").bind(person.id),
  ])
  if (!done.some((r) => r.meta.changes > 0)) return 'not-found' as const
  await act(db, who, 'customer-erased', 'customer', '', now).run()
  return 'ok' as const
}
