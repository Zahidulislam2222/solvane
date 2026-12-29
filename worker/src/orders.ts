import { cleanPostal, quote, type Code, type Line, type Mode, type Quote } from '../../shared/pricing'
import { orderNumber, orderToken, sha256 } from './crypto'
import { DAY, log, MINUTE, service, shop } from './env'
import { PaymentRefused, type PaymentGateway, type PaymentOrder, type PaymentSession } from './payment'

export type State = 'new' | 'waiting' | 'paid' | 'expired' | 'needs_owner' | 'prepared' | 'closed' | 'cancelled'
export type OrderRow = {
  id: string; number: string; attempt_id: string; request_hash: string; state: State; currency: string
  subtotal: number; discount: number; delivery: number; tax: number; taxes: string; total: number
  session_expires_at: number; mode: Mode; postal_area: string | null; language: 'en' | 'fr'
  stripe_session_id: string | null; payment_id: string | null; owner_note: string | null
  created_at: number; paid_at: number | null; hold_until: number; checked_at: number | null; holds_stock: 0 | 1; delete_after: number
  account_id: string | null; name: string | null; email: string | null; phone: string | null
  street: string | null; unit: string | null; city: string | null; postal: string | null
  code: string | null; code_discount: number
  prepared_at: number | null; sent_at: number | null; carrier: string | null; tracking: string | null; closed_at: number | null
}
export type LineRow = { line_no: number; product_id: string; choice: string; qty: number; unit_price: number }

export class SoldOut extends Error {
  readonly skus: string[]
  constructor(skus: string[]) {
    super('sold-out')
    this.skus = skus
  }
}
/** The price changed while the visitor was reading the page. They have to see the new one first. */
export class PriceChanged extends Error {}
export class CodeUsedUp extends Error {}
export class AttemptEnded extends Error {}
export class AttemptChanged extends Error {}
/** This try was paid already. The answer is the order itself, never a second payment. */
export class AttemptPaid extends Error {
  readonly order: { id: string; key: string }
  constructor(order: { id: string; key: string }) {
    super('attempt-paid')
    this.order = order
  }
}
const PAID: State[] = ['paid', 'prepared', 'closed', 'needs_owner']

export type Contact = { name: string; email: string; phone: string | null; street: string | null; unit: string | null; city: string | null }
export type CheckoutInput = {
  attempt: string; lines: Line[]; mode: Mode; postal: string | null; language: 'en' | 'fr'
  contact: Contact; account: string | null; code: Code | null
  /** The total on the visitor's screen. */
  seen: number
}

const ORDER = 'SELECT * FROM orders WHERE'
export const orderById = (db: D1Database, id: string) => db.prepare(`${ORDER} id = ?`).bind(id).first<OrderRow>()
const orderByAttempt = (db: D1Database, attempt: string) => db.prepare(`${ORDER} attempt_id = ?`).bind(attempt).first<OrderRow>()
export async function linesOf(db: D1Database, id: string) {
  const { results } = await db.prepare('SELECT line_no, product_id, choice, qty, unit_price FROM order_line WHERE order_id = ? ORDER BY line_no').bind(id).all<LineRow>()
  return results
}

export async function stockOf(db: D1Database, skus?: string[]) {
  const query = skus
    ? db.prepare(`SELECT sku_id, available FROM stock WHERE sku_id IN (${skus.map(() => '?').join()})`).bind(...skus)
    : db.prepare('SELECT sku_id, available FROM stock')
  const { results } = await query.all<{ sku_id: string; available: number }>()
  return new Map(results.map((r) => [r.sku_id, r.available]))
}

/** Parts that the cart needs more of than there are. Parts are added up over all lines. */
export async function shortages(db: D1Database, lines: { skus: string[]; qty: number }[]) {
  const need = new Map<string, number>()
  for (const line of lines) for (const sku of line.skus) need.set(sku, (need.get(sku) ?? 0) + line.qty)
  const have = await stockOf(db, [...need.keys()])
  return [...need].filter(([sku, count]) => count > (have.get(sku) ?? 0)).map(([sku]) => sku)
}

export const messageOf = (error: unknown) => {
  let text = ''
  for (let e = error; e instanceof Error; e = e.cause) text += ` ${e.message}`
  return text
}
const isStockError = (error: unknown) => /out of stock|FOREIGN KEY|CHECK constraint failed: .*available/i.test(messageOf(error))
const isCodeError = (error: unknown) => /code used up/i.test(messageOf(error))
const isRepeat = (error: unknown) => /UNIQUE constraint failed: orders\.attempt_id/i.test(messageOf(error))

export function paymentOrder(order: OrderRow, token: string): PaymentOrder {
  return {
    id: order.id, number: order.number, subtotal: order.subtotal, discount: order.discount, delivery: order.delivery,
    taxes: JSON.parse(order.taxes) as PaymentOrder['taxes'], language: order.language, session_expires_at: order.session_expires_at, token,
  }
}

/** The first three characters decide about the fee and stay visible on the order page. The full code is part of the address. */
const areaOf = (input: CheckoutInput) => (input.mode === 'delivery' ? cleanPostal(input.postal!)!.slice(0, 3) : null)

/** Makes the order, takes the stock and opens the payment page. The same attempt always gives the same order. */
export async function checkout(db: D1Database, pay: PaymentGateway, secret: string, input: CheckoutInput, now = Date.now()) {
  const price = quote(input.lines, input.mode, input.postal, input.code)
  // Only the stored part of the postal code goes in: a full one could be found again by trying all of them.
  const requestHash = await sha256(JSON.stringify([price.lines.map((l) => [l.product, l.skus, l.qty]), input.mode, areaOf(input), input.language, input.code?.code ?? null]))
  let order = await orderByAttempt(db, input.attempt)
  if (!order) {
    if (price.total !== input.seen) throw new PriceChanged()
    try {
      order = await insertOrder(db, secret, input, price, requestHash, now)
    } catch (error) {
      if (isStockError(error)) {
        const skus = await shortages(db, price.lines)
        throw new SoldOut(skus.length ? skus : price.lines.flatMap((l) => l.skus))
      }
      if (isCodeError(error)) throw new CodeUsedUp()
      if (!isRepeat(error)) throw error
      order = await orderByAttempt(db, input.attempt)
    }
  }
  if (!order) throw new Error('order vanished')
  const token = await orderToken(secret, order.id)
  if (PAID.includes(order.state)) throw new AttemptPaid({ id: order.id, key: token })
  // An order keeps its price. When the shop's price moved in the meantime, a new try starts and shows the new one.
  if (order.request_hash !== requestHash || order.total !== input.seen) throw new AttemptChanged()
  if (order.state !== 'waiting') throw new AttemptEnded()
  if (order.session_expires_at <= now) {
    // Its time is over, but it may have been paid in the last minute. Ask before anyone pays a second time.
    if (order.stripe_session_id) await settle(db, order, await endSession(pay, order.stripe_session_id), now)
    const { state } = (await orderById(db, order.id))!
    throw PAID.includes(state) ? new AttemptPaid({ id: order.id, key: token }) : new AttemptEnded()
  }
  await setContact(db, order, input)
  let session: PaymentSession
  try {
    session = order.stripe_session_id ? await pay.read(order.stripe_session_id) : await pay.create(paymentOrder(order, token))
  } catch (error) {
    // A clear no gives the stock back. No answer means "unknown": the order waits, and the timer finds out.
    if (error instanceof PaymentRefused && !order.stripe_session_id) await expire(db, order.id)
    throw error
  }
  if (!order.stripe_session_id) await saveSession(db, order.id, session.id)
  if (session.status !== 'open' || !session.url) {
    await settle(db, order, session, now)
    const { state } = (await orderById(db, order.id))!
    throw PAID.includes(state) ? new AttemptPaid({ id: order.id, key: token }) : new AttemptEnded()
  }
  return { id: order.id, token, url: session.url }
}

/** Closes a payment page and returns its final state. A page that was paid in the same moment cannot be closed. */
export async function endSession(pay: PaymentGateway, id: string): Promise<PaymentSession> {
  const session = await pay.read(id)
  if (session.status !== 'open') return session
  return pay.end(id).catch((error: unknown) => {
    if (error instanceof PaymentRefused) return pay.read(id)
    throw error
  })
}

/** The visitor may come back and correct the name or address. Only until the payment. */
function setContact(db: D1Database, order: OrderRow, { contact: c, mode, postal, account }: CheckoutInput) {
  const home = mode === 'delivery'
  return db.prepare(`UPDATE orders SET name = ?, email = ?, phone = ?, street = ?, unit = ?, city = ?, postal = ?, account_id = COALESCE(?, account_id)
      WHERE id = ? AND state = 'waiting'`)
    .bind(c.name, c.email, c.phone, home ? c.street : null, home ? c.unit : null, home ? c.city : null, home ? cleanPostal(postal!) : null, account, order.id).run()
}

export const saveSession = (db: D1Database, id: string, session: string) =>
  db.prepare('UPDATE orders SET stripe_session_id = ? WHERE id = ? AND stripe_session_id IS NULL').bind(session, id).run()

async function insertOrder(db: D1Database, secret: string, input: CheckoutInput, price: Quote, requestHash: string, now: number) {
  const id = crypto.randomUUID()
  const tokenHash = await sha256(await orderToken(secret, id))
  const deleteAfter = now + shop.personalDataDays * DAY
  const area = areaOf(input)
  const statements = [
    db.prepare(`INSERT INTO orders (id, number, attempt_id, request_hash, view_token_hash, state, currency, subtotal, discount, delivery, tax, taxes, total,
        session_expires_at, mode, postal_area, language, created_at, hold_until, delete_after, code, code_discount)
      VALUES (?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, orderNumber(), input.attempt, requestHash, tokenHash, shop.currency, price.subtotal, price.discount, price.delivery, price.tax,
        JSON.stringify(price.taxes), price.total, now + shop.session.holdMinutes * MINUTE, input.mode, area, input.language, now,
        now + shop.session.checkAfterMinutes * MINUTE, deleteAfter, price.codeDiscount ? input.code!.code : null, price.codeDiscount),
    ...price.lines.flatMap((line, i) => [
      db.prepare('INSERT INTO order_line (order_id, line_no, product_id, choice, qty, unit_price) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, i + 1, line.product, line.skus.join(), line.qty, line.unit),
      ...line.skus.map((sku) => db.prepare('INSERT INTO order_line_part (order_id, line_no, sku_id) VALUES (?, ?, ?)').bind(id, i + 1, sku)),
    ]),
    db.prepare("UPDATE orders SET state = 'waiting' WHERE id = ? AND state = 'new'").bind(id),
  ]
  await db.batch(statements)
  return orderById(db, id)
}

/** The end of a waiting order without payment. The trigger gives the stock back once. */
export async function expire(db: D1Database, id: string, extra: D1PreparedStatement[] = []) {
  const [changed] = await db.batch<{ id: string }>([
    db.prepare("UPDATE orders SET state = 'expired' WHERE id = ? AND state = 'waiting' RETURNING id").bind(id),
    ...extra,
  ])
  return changed!.results.length > 0
}

/** Brings an order in line with what Stripe says. Safe to repeat and safe in any order of arrival. */
export async function settle(db: D1Database, order: OrderRow, session: PaymentSession, now: number, done: D1PreparedStatement[] = []): Promise<string> {
  if (session.status === 'expired' && !session.paid) {
    return (await expire(db, order.id, done)) ? 'expired' : 'nothing'
  }
  if (!session.paid) {
    if (done.length) await db.batch(done)
    return 'nothing'
  }
  const problem = session.live ? 'live payment' : session.orderId !== order.id ? 'wrong order'
    : session.currency !== shop.currency ? `currency ${session.currency}`
      : session.total !== order.total ? `amount ${session.total} instead of ${order.total}` : null
  if (problem) return needsOwner(db, order.id, problem, session.paymentId, done)
  const pay = () => db.batch<{ id: string }>([
    db.prepare("UPDATE orders SET state = 'paid', paid_at = ?, payment_id = ? WHERE id = ? AND state IN ('waiting', 'expired') RETURNING id")
      .bind(now, session.paymentId, order.id),
    // Written together with the payment, so no paid order is without its confirmation.
    db.prepare(`INSERT OR IGNORE INTO mail (dedupe, kind, address, language, order_id, state, next_try_at, created_at)
      SELECT 'paid:' || id, 'paid', email, language, id, 'waiting', ?1, ?1 FROM orders WHERE id = ?2 AND state = 'paid' AND email IS NOT NULL`).bind(now, order.id),
    ...done,
  ])
  try {
    const [changed] = await pay()
    if (!changed!.results.length) return 'nothing'
    log('order-paid', { order: order.id })
    return 'paid'
  } catch (error) {
    if (!isStockError(error)) throw error
    return needsOwner(db, order.id, 'paid after the stock was given back, and it is sold out', session.paymentId, done)
  }
}

async function needsOwner(db: D1Database, id: string, note: string, payment: string | null, done: D1PreparedStatement[]) {
  const [changed] = await db.batch<{ id: string }>([
    db.prepare("UPDATE orders SET state = 'needs_owner', owner_note = ?, payment_id = COALESCE(payment_id, ?) WHERE id = ? AND state IN ('waiting', 'expired') RETURNING id")
      .bind(note, payment, id),
    ...done,
  ])
  if (!changed!.results.length) return 'nothing'
  log('order-needs-owner', { order: id, note })
  return 'needs_owner'
}

/** Asks Stripe about one waiting order and applies the answer. */
export async function checkWithStripe(db: D1Database, pay: PaymentGateway, secret: string, order: OrderRow, now: number) {
  await db.prepare('UPDATE orders SET checked_at = ? WHERE id = ?').bind(now, order.id).run()
  if (order.stripe_session_id) return settle(db, order, await pay.read(order.stripe_session_id), now)
  try {
    // The first request never got an answer. Same key, same content: Stripe either repeats its answer or refuses.
    const session = await pay.create(paymentOrder(order, await orderToken(secret, order.id)))
    await saveSession(db, order.id, session.id)
    return settle(db, order, session, now)
  } catch (error) {
    if (!(error instanceof PaymentRefused)) throw error
    return (await expire(db, order.id)) ? 'expired' : 'nothing'
  }
}

export async function readOrder(db: D1Database, pay: PaymentGateway, secret: string, id: string, token: string, now = Date.now()) {
  const row = await db.prepare(`${ORDER} id = ? AND view_token_hash = ?`).bind(id, await sha256(token)).first<OrderRow>()
  if (!row) return null
  if ((row.state === 'waiting' && row.stripe_session_id) && now - (row.checked_at ?? 0) > service.orderPageRecheckSeconds * 1000) {
    try {
      await checkWithStripe(db, pay, secret, row, now)
    } catch (error) {
      log('order-check-failed', { order: id, reason: error instanceof Error ? error.name : 'unknown' })
    }
  }
  const [order, lines, email] = await Promise.all([
    orderById(db, id), linesOf(db, id),
    db.prepare('SELECT state FROM mail WHERE dedupe = ?').bind(`paid:${id}`).first<{ state: string }>(),
  ])
  if (!order) return null
  return { order, lines, email: email?.state ?? null }
}
