import { Hono } from 'hono'
import * as z from 'zod'
import { allProducts, allSkus } from '../../shared/catalogue'
import { live, type OwnProduct } from '../../shared/live'
import { choiceName, productName, skuName } from '../../shared/naming'
import { cleanPostal } from '../../shared/pricing'
import { act, byEmail, byId, dropLinks, newTicket, saltFor, ticketLink, type AccountRow, type Role } from './auth'
import { orderToken } from './crypto'
import { DAY, emailReady, service, shop } from './env'
import { field, limited, read, sendSoon, type App, type Ctx } from './http'
import { mail } from './mail'
import { answer, messagesOf, threadById } from './messages'
import { answerReturn, cancel, finish, forget, prepare, receiveReturn, refund, refundsOf, returnsOf, returnValue, send, tellWaiting, type ReturnRow } from './order-work'
import { linesOf, messageOf, orderById, type OrderRow } from './orders'
import { cleanCode, loadShop, ownProductSchema, rulesSchema, saveRules } from './rules'

/** The team panel. Staff work with orders, stock, returns and messages. Prices, codes, people and money reports are the owner's. */
export const team = new Hono<App>()

const me = (c: Ctx) => c.get('me')!.account
team.use('*', async (c, next) => {
  const who = c.get('me')?.account
  // The same answer for strangers and for customers.
  if (!who || who.role === 'customer') return c.json({ error: 'sign-in' }, 401)
  if (await limited(c, c.env.LIMIT_TEAM, `team:${who.id}`)) return c.json({ error: 'slow-down' }, 429)
  if (c.get('rules').twoStepForTeam && !who.totp_on) return c.json({ error: 'two-step-needed' }, 403)
  return next()
})
const OWNER_ONLY = ['/rules', '/codes', '/people', '/activity', '/reports', '/products', '/photos', '/customers/:id/erase', '/customers/:id/two-step-off', '/forget']
for (const path of OWNER_ONLY) {
  const guard = async (c: Ctx, next: () => Promise<void>) => (me(c).role === 'owner' ? next() : c.json({ error: 'owner-only' }, 403))
  team.use(path, guard)
  team.use(`${path}/*`, guard)
}

/** Names and prices of everything, also of what is hidden now: old orders still show it. */
team.get('/shop', (c) => c.json(live()))

type Count = { n: number }
const montreal = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' })
const SOLD = "state IN ('paid','prepared','closed','needs_owner')"
/** The start screen: what waits for someone, and how the shop is doing. */
team.get('/today', async (c) => {
  const db = c.env.DB
  const now = Date.now()
  const owner = me(c).role === 'owner'
  const [prepare, ship, pickup, urgent, returns, messages, reviews, low, notices, guide] = await db.batch<Count & Record<string, string | number>>([
    db.prepare("SELECT COUNT(*) AS n FROM orders WHERE state = 'paid'"),
    db.prepare("SELECT COUNT(*) AS n FROM orders WHERE state = 'prepared' AND mode = 'delivery' AND sent_at IS NULL"),
    db.prepare("SELECT COUNT(*) AS n FROM orders WHERE state = 'prepared' AND mode = 'pickup'"),
    db.prepare("SELECT COUNT(*) AS n FROM orders WHERE state = 'needs_owner'"),
    db.prepare("SELECT COUNT(*) AS n FROM return_request WHERE state IN ('asked','approved')"),
    db.prepare("SELECT COUNT(*) AS n FROM thread WHERE state = 'open'"),
    db.prepare("SELECT COUNT(*) AS n FROM review WHERE state = 'waiting'"),
    db.prepare('SELECT s.sku_id, s.available, (SELECT COUNT(*) FROM stock_alert a WHERE a.sku_id = s.sku_id) AS n FROM stock s WHERE available <= ? ORDER BY available, sku_id LIMIT 12').bind(c.get('rules').lowStock),
    // Once the email service is connected, the warning that it is missing is no longer true.
    db.prepare("SELECT id AS n, kind, detail, created_at FROM notice WHERE NOT (?1 AND kind = 'emails-wait-no-email-service') ORDER BY created_at DESC LIMIT 20").bind(emailReady(c.env) ? 1 : 0),
    db.prepare('SELECT answers AS n, spent FROM guide_spend WHERE period = ?').bind(new Date(now).toISOString().slice(0, 7)),
  ])
  const n = (r: typeof prepare) => r!.results[0]?.n ?? 0
  return c.json({
    toPrepare: n(prepare), toShip: n(ship), toPickUp: n(pickup), urgent: n(urgent), returns: n(returns), messages: n(messages), reviews: n(reviews),
    low: low!.results.map((r) => ({ sku: r.sku_id, name: skuName('en', r.sku_id as string), left: r.available, waiting: r.n })),
    notices: notices!.results.map(({ n: id, ...rest }) => ({ id, ...rest })),
    ...(owner && { sales: await sales(db, now), guide: guide!.results[0] ? { answers: guide!.results[0].n, spent: guide!.results[0].spent } : null, limit: service.guide.monthLimitMicroUsd }),
    email: emailReady(c.env), open: c.get('rules').open,
  })
})
team.post('/notices/:id/done', async (c) => {
  await c.env.DB.prepare('DELETE FROM notice WHERE id = ?').bind(Number(c.req.param('id'))).run()
  return c.json({ ok: true })
})

/** Sales by Montreal day. Orders are kept for 30 days, so that is as far back as a report can look. */
async function sales(db: D1Database, now: number) {
  const { results } = await db.prepare(`SELECT o.id, o.total, o.tax, o.paid_at, o.mode, (SELECT COALESCE(SUM(amount), 0) FROM refund r WHERE r.order_id = o.id AND r.state <> 'failed') AS back
    FROM orders o WHERE ${SOLD} AND paid_at > ? ORDER BY paid_at`).bind(now - 30 * DAY).all<{ id: string; total: number; tax: number; paid_at: number; mode: string; back: number }>()
  const days = Array.from({ length: 30 }, (_, i) => montreal.format(now - (29 - i) * DAY))
  const by = new Map(days.map((d) => [d, { day: d, orders: 0, total: 0 }]))
  for (const o of results) { const d = by.get(montreal.format(o.paid_at)); if (d) { d.orders++; d.total += o.total - o.back } }
  return { days: [...by.values()], orders: results.length, total: results.reduce((s, o) => s + o.total, 0), refunded: results.reduce((s, o) => s + o.back, 0), tax: results.reduce((s, o) => s + o.tax, 0), pickup: results.filter((o) => o.mode === 'pickup').length }
}
team.get('/reports', async (c) => {
  const db = c.env.DB
  const now = Date.now()
  const { results } = await db.prepare(`SELECT l.product_id, l.choice, SUM(l.qty) AS qty, SUM(l.qty * l.unit_price) AS amount FROM order_line l JOIN orders o ON o.id = l.order_id
    WHERE o.${SOLD} AND o.paid_at > ? GROUP BY l.product_id, l.choice ORDER BY qty DESC, amount DESC LIMIT 60`).bind(now - 30 * DAY).all<{ product_id: string; choice: string; qty: number; amount: number }>()
  const codes = await db.prepare(`SELECT code, COUNT(*) AS orders, SUM(code_discount) AS given FROM orders WHERE code IS NOT NULL AND ${SOLD} GROUP BY code ORDER BY orders DESC`).all()
  return c.json({ ...await sales(db, now), products: results.map((r) => ({ ...r, name: productName('en', r.product_id), choiceName: choiceName('en', r.product_id, r.choice.split(',')) })), codes: codes.results })
})
/** A spreadsheet must never run what a customer typed as a formula. */
const cell = (v: unknown) => { const t = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"` }
team.get('/reports/orders.csv', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT * FROM orders WHERE state NOT IN ('new','waiting','expired') ORDER BY created_at DESC LIMIT 5000`).all<OrderRow>()
  const { results: back } = await c.env.DB.prepare("SELECT order_id, SUM(amount) AS n FROM refund WHERE state = 'done' GROUP BY order_id").all<{ order_id: string; n: number }>()
  const refunds = new Map(back.map((r) => [r.order_id, r.n]))
  const dollars = (n: number) => (n / 100).toFixed(2)
  const rows = results.map((o) => {
    const tax = Object.fromEntries((JSON.parse(o.taxes) as { id: string; amount: number }[]).map((t) => [t.id, t.amount]))
    return [o.number, new Date(o.created_at).toISOString(), o.state, o.mode, dollars(o.subtotal), dollars(o.discount), o.code, dollars(o.delivery), dollars(tax.gst ?? 0), dollars(tax.qst ?? 0), dollars(o.total), dollars(refunds.get(o.id) ?? 0), o.payment_id]
  })
  await act(c.env.DB, me(c).name, 'orders-exported', 'orders').run()
  const head = ['order', 'created (UTC)', 'state', 'way', 'products', 'discount', 'code', 'delivery', 'GST', 'QST', 'total', 'refunded', 'payment']
  return c.body(`\ufeff${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`, 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="solvane-orders.csv"' })
})

const LISTS: Record<string, string> = {
  all: "state NOT IN ('new','expired')", prepare: "state = 'paid'", ship: "state = 'prepared' AND mode = 'delivery' AND sent_at IS NULL", pickup: "state = 'prepared' AND mode = 'pickup'",
  sent: "state = 'prepared' AND sent_at IS NOT NULL", closed: "state = 'closed'", cancelled: "state = 'cancelled'", urgent: "state = 'needs_owner'", waiting: "state = 'waiting'",
}
const summary = (o: OrderRow) => ({ id: o.id, number: o.number, state: o.state, mode: o.mode, name: o.name, total: o.total, created: o.created_at, sent: o.sent_at, area: o.postal_area })
const like = (text: string) => `%${text.replace(/[\\%_]/g, (x) => `\\${x}`)}%`
team.get('/orders', async (c) => {
  const list = LISTS[c.req.query('list') ?? 'all'] ?? LISTS.all
  const search = (c.req.query('search') ?? '').trim().slice(0, 80)
  const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER
  const size = 30
  const { results } = await c.env.DB.prepare(`SELECT * FROM orders WHERE ${search ? "state <> 'new'" : list} AND created_at < ?1
      ${search ? "AND (number LIKE ?3 ESCAPE '\\' OR name LIKE ?3 ESCAPE '\\' OR email LIKE ?3 ESCAPE '\\' OR payment_id = ?4)" : ''} ORDER BY created_at DESC LIMIT ?2`)
    .bind(...(search ? [before, size, like(search), search] : [before, size])).all<OrderRow>()
  return c.json({ orders: results.map(summary), more: results.length === size ? results.at(-1)!.created_at : null })
})

async function showOrder(c: Ctx, id: string) {
  const db = c.env.DB
  const o = await orderById(db, id)
  if (!o || o.state === 'new') return c.json({ error: 'not-found' }, 404)
  const [lines, refunds, returns, notes, history, mails, threads] = await Promise.all([
    linesOf(db, id), refundsOf(db, id), returnsOf(db, id),
    db.prepare('SELECT id, who, text, created_at FROM order_note WHERE order_id = ? ORDER BY id').bind(id).all(),
    db.prepare('SELECT at, who, action, detail FROM activity WHERE subject = ? ORDER BY id').bind(o.number).all(),
    db.prepare('SELECT kind, state, created_at, sent_at FROM mail WHERE order_id = ? ORDER BY id').bind(id).all(),
    db.prepare('SELECT id, topic, state, changed_at FROM thread WHERE order_number = ? ORDER BY changed_at DESC').bind(o.number).all(),
  ])
  const back = refunds.filter((r) => r.state !== 'failed').reduce((s, r) => s + r.amount, 0)
  const { request_hash: _1, attempt_id: _2, ...safe } = o
  return c.json({
    order: { ...safe, view_token_hash: undefined, taxes: JSON.parse(o.taxes) as unknown, stripe_session_id: undefined },
    link: `${c.env.SITE_URL}/${o.language}/order#id=${o.id}&key=${await orderToken(c.env.ORDER_TOKEN_SECRET, o.id)}`,
    lines: lines.map((l) => ({ line: l.line_no, product: l.product_id, skus: l.choice.split(','), qty: l.qty, unit: l.unit_price })),
    refunds, notes: notes.results, history: history.results, mails: mails.results, threads: threads.results,
    returns: returns.map((r) => ({ ...r, lines: JSON.parse(r.lines) as unknown, value: Math.min(returnValue(o, lines, JSON.parse(r.lines) as []), o.total - back) })),
    left: o.payment_id && !['waiting', 'expired'].includes(o.state) ? o.total - back : 0, mayRefund: me(c).role === 'owner' || c.get('rules').staffRefunds,
  })
}
team.get('/orders/:id', (c) => showOrder(c, c.req.param('id')))
team.post('/orders/:id/:step', async (c) => {
  const db = c.env.DB
  const id = c.req.param('id')
  const o = await orderById(db, id)
  if (!o) return c.json({ error: 'not-found' }, 404)
  const now = Date.now()
  const who = me(c).name
  const mayRefund = me(c).role === 'owner' || c.get('rules').staffRefunds
  let done: boolean
  switch (c.req.param('step')) {
    case 'prepare': done = await prepare(db, o, who, now); break
    case 'finish': done = await finish(db, o, who, now); break
    case 'cancel':
      if (!mayRefund) return c.json({ error: 'owner-only' }, 403)
      done = await cancel(c.env, c.get('pay'), o, who, 'team', now)
      break
    case 'send': {
      const input = await read(c, z.strictObject({ carrier: field.short.min(1), tracking: z.string().trim().max(60) }))
      if (!input) return c.json({ error: 'input' }, 400)
      done = await send(db, o, input.carrier, input.tracking, who, now)
      break
    }
    case 'refund': {
      if (!mayRefund) return c.json({ error: 'owner-only' }, 403)
      const input = await read(c, z.strictObject({ request: z.uuid(), amount: z.int().min(1), reason: field.short.min(1) }))
      if (!input) return c.json({ error: 'input' }, 400)
      const result = await refund(c.env, c.get('pay'), o, input.request, input.amount, input.reason, who, now)
      if (result === 'too-much') return c.json({ error: result }, 409)
      done = result === 'ok'
      break
    }
    case 'note': {
      const input = await read(c, z.strictObject({ text: field.long }))
      if (!input) return c.json({ error: 'input' }, 400)
      await db.prepare('INSERT INTO order_note (order_id, who, text, created_at) VALUES (?, ?, ?, ?)').bind(id, who, input.text, now).run()
      done = true
      break
    }
    case 'address': {
      const input = await read(c, z.strictObject({ name: field.name, email: field.email, phone: z.string().trim().max(30).nullable(), street: field.short.nullable(), unit: field.short.nullable(), city: field.short.nullable(), postal: z.string().max(12).nullable() }))
      const postal = input?.postal ? cleanPostal(input.postal) : null
      // Another area could cost another fee, which was paid already.
      if (!input || (o.mode === 'delivery' && (!input.street || !input.city || postal?.slice(0, 3) !== o.postal_area))) return c.json({ error: 'address' }, 400)
      const row = await db.prepare("UPDATE orders SET name = ?, email = ?, phone = ?, street = ?, unit = ?, city = ?, postal = ? WHERE id = ? AND state IN ('paid','prepared','needs_owner') AND sent_at IS NULL RETURNING id")
        .bind(input.name, input.email, input.phone, input.street, input.unit, input.city, postal, id).first()
      done = row !== null
      if (done) await act(db, who, 'address-changed', o.number).run()
      break
    }
    default: return c.json({ error: 'not-found' }, 404)
  }
  if (!done) return c.json({ error: 'moved-on' }, 409)
  sendSoon(c)
  return showOrder(c, id)
})

team.get('/returns', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT r.*, o.number, o.name, o.total FROM return_request r JOIN orders o ON o.id = r.order_id
    ORDER BY r.state IN ('asked','approved') DESC, r.changed_at DESC LIMIT 100`).all<ReturnRow & { number: string; name: string }>()
  return c.json({ returns: results.map((r) => ({ ...r, lines: JSON.parse(r.lines) as unknown })) })
})
team.post('/returns/:id', async (c) => {
  const input = await read(c, z.strictObject({ step: z.enum(['accept', 'refuse', 'received']), answer: z.string().trim().max(1000), restock: z.boolean() }))
  const r = input && await c.env.DB.prepare('SELECT * FROM return_request WHERE id = ?').bind(c.req.param('id')).first<ReturnRow>()
  if (!r) return c.json({ error: 'not-found' }, 404)
  const now = Date.now()
  const done = input!.step === 'received' ? await receiveReturn(c.env.DB, r, input!.restock, me(c).name, now) : await answerReturn(c.env.DB, r, input!.step === 'accept', input!.answer, me(c).name, now)
  if (!done) return c.json({ error: 'moved-on' }, 409)
  sendSoon(c)
  return showOrder(c, r.order_id)
})

const partNames = () => Object.fromEntries([...allSkus(), ...allProducts().flatMap((p) => p.choices?.map((x) => x.sku) ?? [])].map((s) => [s, skuName('en', s)]))
team.get('/stock', async (c) => {
  const db = c.env.DB
  const [stock, held, alerts, changes] = await db.batch<Record<string, string | number>>([
    db.prepare('SELECT sku_id, available FROM stock'),
    db.prepare("SELECT p.sku_id, SUM(l.qty) AS n FROM order_line_part p JOIN order_line l USING (order_id, line_no) JOIN orders o ON o.id = p.order_id WHERE o.holds_stock = 1 AND o.state IN ('waiting','paid','prepared') AND o.sent_at IS NULL GROUP BY p.sku_id"),
    db.prepare('SELECT sku_id, COUNT(*) AS n FROM stock_alert GROUP BY sku_id'),
    db.prepare('SELECT sku_id, delta, reason, who, created_at FROM stock_change ORDER BY id DESC LIMIT 40'),
  ])
  const map = (r: typeof stock) => new Map(r!.results.map((x) => [x.sku_id as string, x.n as number]))
  const [h, a, names] = [map(held), map(alerts), partNames()]
  return c.json({
    low: c.get('rules').lowStock,
    parts: stock!.results.map((s) => ({ sku: s.sku_id, name: names[s.sku_id as string] ?? s.sku_id, left: s.available, held: h.get(s.sku_id as string) ?? 0, waiting: a.get(s.sku_id as string) ?? 0 })).sort((x, y) => String(x.name).localeCompare(String(y.name))),
    changes: changes!.results.map((x) => ({ ...x, name: names[x.sku_id as string] ?? x.sku_id })),
  })
})
/** The team types the change ("+20 delivered", "-1 broken"), not a new total: a sale in the same minute is then never lost. */
team.post('/stock', async (c) => {
  const input = await read(c, z.strictObject({ request: z.uuid(), sku: z.string().max(60), delta: z.int().min(-10_000).max(10_000).refine((n) => n !== 0), reason: field.short.min(2) }))
  if (!input) return c.json({ error: 'input' }, 400)
  const now = Date.now()
  if (!(await c.env.DB.prepare('SELECT 1 FROM stock WHERE sku_id = ?').bind(input.sku).first())) return c.json({ error: 'not-found' }, 404)
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO stock_change (sku_id, delta, reason, who, created_at, request) VALUES (?, ?, ?, ?, ?, ?)').bind(input.sku, input.delta, input.reason, me(c).name, now, input.request),
      act(c.env.DB, me(c).name, 'stock-changed', input.sku, `${input.delta > 0 ? '+' : ''}${input.delta} ${input.reason}`, now),
    ])
  } catch (error) {
    // The same click arrived before; only its answer was lost.
    if (/UNIQUE constraint failed: stock_change\.request/.test(messageOf(error))) {
      const first = await c.env.DB.prepare('SELECT sku_id, delta FROM stock_change WHERE request = ?').bind(input.request).first<{ sku_id: string; delta: number }>()
      return first?.sku_id === input.sku && first.delta === input.delta ? c.json({ ok: true }) : c.json({ error: 'moved-on' }, 409)
    }
    if (/CHECK constraint/.test(messageOf(error))) return c.json({ error: 'below-zero' }, 409)
    throw error
  }
  if (input.delta > 0) {
    await tellWaiting(c.env.DB, now)
    sendSoon(c)
  }
  return c.json({ ok: true })
})

team.get('/messages', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT t.*, (SELECT substr(text, 1, 140) FROM message WHERE thread_id = t.id ORDER BY id DESC LIMIT 1) AS last FROM thread t
    ORDER BY t.state = 'open' DESC, t.changed_at DESC LIMIT 100`).all()
  return c.json({ threads: results })
})
const showThread = async (c: Ctx, id: string) => {
  const t = await threadById(c.env.DB, id)
  if (!t) return c.json({ error: 'not-found' }, 404)
  const order = t.order_number ? await c.env.DB.prepare('SELECT id FROM orders WHERE number = ?').bind(t.order_number).first<{ id: string }>() : null
  return c.json({ thread: t, messages: await messagesOf(c.env.DB, id), order: order?.id ?? null })
}
team.get('/messages/:id', (c) => showThread(c, c.req.param('id')))
team.post('/messages/:id', async (c) => {
  const input = await read(c, z.union([z.strictObject({ text: field.long }), z.strictObject({ close: z.boolean() })]))
  const t = input && await threadById(c.env.DB, c.req.param('id'))
  if (!t) return c.json({ error: 'not-found' }, 404)
  if ('text' in input!) { await answer(c.env.DB, t, input.text, { team: true, who: me(c).name }, Date.now()); sendSoon(c) }
  else await c.env.DB.prepare('UPDATE thread SET state = ?, changed_at = ? WHERE id = ?').bind(input!.close ? 'closed' : 'open', Date.now(), t.id).run()
  return showThread(c, t.id)
})

team.get('/reviews', async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM review ORDER BY state = 'waiting' DESC, created_at DESC LIMIT 100").all<{ product_id: string }>()
  return c.json({ reviews: results.map((r) => ({ ...r, product: productName('en', r.product_id) })) })
})
team.post('/reviews/:id', async (c) => {
  const input = await read(c, z.strictObject({ state: z.enum(['shown', 'hidden']), answer: z.string().trim().max(1000) }))
  const row = input && await c.env.DB.prepare('UPDATE review SET state = ?, answer = ? WHERE id = ? RETURNING product_id').bind(input.state, input.answer, c.req.param('id')).first<{ product_id: string }>()
  if (!row) return c.json({ error: 'not-found' }, 404)
  await act(c.env.DB, me(c).name, `review-${input!.state}`, c.req.param('id'), productName('en', row.product_id)).run()
  return c.json({ ok: true })
})

/** The writer asked for it, or it must not stay at all. Hiding keeps the text; this does not. */
team.post('/reviews/:id/delete', async (c) => {
  const row = await c.env.DB.prepare('DELETE FROM review WHERE id = ? RETURNING product_id').bind(c.req.param('id')).first<{ product_id: string }>()
  if (!row) return c.json({ error: 'not-found' }, 404)
  await act(c.env.DB, me(c).name, 'review-deleted', c.req.param('id'), productName('en', row.product_id)).run()
  return c.json({ ok: true })
})

team.get('/customers', async (c) => {
  const search = (c.req.query('search') ?? '').trim().slice(0, 80)
  const { results } = await c.env.DB.prepare(`SELECT a.id, a.name, a.email, a.city, a.active, a.created_at, a.seen_at,
      (SELECT COUNT(*) FROM orders o WHERE o.account_id = a.id AND o.${SOLD}) AS orders, (SELECT COALESCE(SUM(total), 0) FROM orders o WHERE o.account_id = a.id AND o.${SOLD}) AS spent
    FROM account a WHERE a.role = 'customer' ${search ? "AND (a.name LIKE ?1 ESCAPE '\\' OR a.email LIKE ?1 ESCAPE '\\')" : ''} ORDER BY a.seen_at DESC LIMIT 100`).bind(...(search ? [like(search)] : [])).all()
  return c.json({ customers: results })
})
team.get('/customers/:id', async (c) => {
  const a = await byId(c.env.DB, c.req.param('id'))
  if (!a || a.role !== 'customer') return c.json({ error: 'not-found' }, 404)
  const { results: orders } = await c.env.DB.prepare("SELECT * FROM orders WHERE account_id = ? AND state NOT IN ('new','expired') ORDER BY created_at DESC LIMIT 50").bind(a.id).all<OrderRow>()
  const { results: threads } = await c.env.DB.prepare('SELECT id, topic, state, changed_at FROM thread WHERE account_id = ? ORDER BY changed_at DESC LIMIT 20').bind(a.id).all()
  return c.json({ customer: { id: a.id, name: a.name, email: a.email, confirmed: a.email_confirmed_at !== null, phone: a.phone, street: a.street, unit: a.unit, city: a.city, postal: a.postal, language: a.language, active: a.active, twoStep: a.totp_on, created_at: a.created_at, seen_at: a.seen_at }, orders: orders.map(summary), threads })
})
/** For a customer who cannot get in. With email the link goes to the customer only; without it, the team reads it out after checking who asks. */
async function passwordLink(c: Ctx, a: AccountRow, kind: 'reset' | 'invite') {
  const now = Date.now()
  await act(c.env.DB, me(c).name, 'password-link', a.role === 'customer' ? 'customer' : a.name, '', now).run()
  if (emailReady(c.env)) {
    await mail(c.env.DB, { kind, to: a.email, language: a.language, account: a.id, data: { who: me(c).name } }, now).run()
    sendSoon(c)
    return c.json({ ok: true, link: null })
  }
  return c.json({ ok: true, link: ticketLink(c.env, a, kind, await newTicket(c.env, a.id, kind, now)) })
}
team.post('/customers/:id/password-link', async (c) => {
  const a = await byId(c.env.DB, c.req.param('id'))
  if (!a || a.role !== 'customer') return c.json({ error: 'not-found' }, 404)
  // Such a link opens a stranger's account. Without email only the owner may hold it.
  if (!emailReady(c.env) && me(c).role !== 'owner') return c.json({ error: 'owner-only' }, 403)
  return passwordLink(c, a, 'reset')
})
team.post('/customers/:id/active', async (c) => {
  const input = await read(c, z.strictObject({ active: z.boolean() }))
  if (!input) return c.json({ error: 'input' }, 400)
  const id = c.req.param('id')
  const [row] = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE account SET active = ? WHERE id = ? AND role = 'customer' RETURNING id").bind(input.active ? 1 : 0, id),
    c.env.DB.prepare("DELETE FROM session WHERE account_id = ? AND (SELECT active FROM account WHERE id = ? AND role = 'customer') = 0").bind(id, id),
    act(c.env.DB, me(c).name, input.active ? 'customer-unlocked' : 'customer-locked', 'customer'),
  ])
  return row!.results.length ? c.json({ ok: true }) : c.json({ error: 'not-found' }, 404)
})
/** For a customer who lost the phone and the recovery codes. The owner has to be sure who asks; the customer is told by email. */
team.post('/customers/:id/two-step-off', async (c) => {
  const a = await byId(c.env.DB, c.req.param('id'))
  if (!a || a.role !== 'customer') return c.json({ error: 'not-found' }, 404)
  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE account SET totp_on = 0, totp_secret = NULL WHERE id = ? AND role = 'customer'").bind(a.id),
    c.env.DB.prepare('DELETE FROM recovery_code WHERE account_id = ?').bind(a.id),
    c.env.DB.prepare('DELETE FROM session WHERE account_id = ?').bind(a.id),
    act(c.env.DB, me(c).name, 'customer-two-step-off', 'customer', '', now),
    mail(c.env.DB, { kind: 'changed', to: a.email, language: a.language, data: { what: 'twoStep' } }, now),
  ])
  sendSoon(c)
  return c.json({ ok: true })
})
team.post('/customers/:id/erase', async (c) => {
  const a = await byId(c.env.DB, c.req.param('id'))
  if (!a || a.role !== 'customer') return c.json({ error: 'not-found' }, 404)
  // Someone may have signed up with a stranger's address. What was bought or written without this account stays, unless the address is proven.
  const result = await forget(c.env, { id: a.id, email: a.email_confirmed_at === null ? null : a.email }, me(c).name, Date.now())
  return result === 'open-orders' ? c.json({ error: result }, 409) : c.json({ ok: true })
})
/** The same for someone who bought or wrote without an account. */
team.post('/forget', async (c) => {
  const input = await read(c, z.strictObject({ email: field.email }))
  if (!input) return c.json({ error: 'input' }, 400)
  const a = await byEmail(c.env.DB, input.email)
  const result = await forget(c.env, { id: a?.role === 'customer' ? a.id : null, email: input.email }, me(c).name, Date.now())
  return result === 'ok' ? c.json({ ok: true }) : c.json({ error: result }, result === 'not-found' ? 404 : 409)
})

// ---- The owner's part ----

team.get('/rules', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT version, who, created_at FROM shop_rules ORDER BY version DESC LIMIT 10').all()
  return c.json({ rules: c.get('rules'), version: c.get('rulesVersion'), history: results })
})
team.post('/rules', async (c) => {
  const input = await read(c, z.strictObject({ rules: rulesSchema, version: z.int().min(0), what: field.short }))
  if (!input) return c.json({ error: 'input' }, 400)
  // The owner would lock themself out too.
  if (input.rules.twoStepForTeam && !me(c).totp_on) return c.json({ error: 'own-two-step-first' }, 409)
  const version = await saveRules(c.env.DB, input.rules, input.version, me(c).name, Date.now())
  if (!version) return c.json({ error: 'changed-by-other' }, 409)
  await act(c.env.DB, me(c).name, 'settings-changed', 'shop', input.what).run()
  return c.json({ rules: input.rules, version })
})

team.get('/codes', async (c) => c.json({ codes: (await c.env.DB.prepare('SELECT * FROM code ORDER BY active DESC, created_at DESC').all()).results }))
team.post('/codes', async (c) => {
  const input = await read(c, z.strictObject({
    code: z.string().transform(cleanCode).pipe(z.string().regex(/^[A-Z0-9-]{3,20}$/)), kind: z.enum(['percent', 'amount']), value: z.int().min(1).max(100_000),
    min: z.int().min(0).max(10_000_000), ends_at: z.int().nullable(), max_uses: z.int().min(1).max(1_000_000).nullable(),
  }).refine((x) => x.kind === 'amount' || x.value <= 90))
  if (!input) return c.json({ error: 'input' }, 400)
  const now = Date.now()
  const made = await c.env.DB.prepare('INSERT INTO code (code, kind, value, min, starts_at, ends_at, max_uses, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING code')
    .bind(input.code, input.kind, input.value, input.min, now, input.ends_at, input.max_uses, now).first()
  if (!made) return c.json({ error: 'taken' }, 409)
  await act(c.env.DB, me(c).name, 'code-made', input.code).run()
  return c.json({ ok: true })
})
team.post('/codes/:code', async (c) => {
  const input = await read(c, z.strictObject({ active: z.boolean() }))
  const row = input && await c.env.DB.prepare('UPDATE code SET active = ? WHERE code = ? RETURNING code').bind(input.active ? 1 : 0, c.req.param('code')).first()
  if (!row) return c.json({ error: 'not-found' }, 404)
  await act(c.env.DB, me(c).name, input!.active ? 'code-on' : 'code-off', c.req.param('code')).run()
  return c.json({ ok: true })
})

team.get('/people', async (c) => c.json({
  people: (await c.env.DB.prepare("SELECT id, name, email, role, active, totp_on, password_hash IS NOT NULL AS ready, seen_at FROM account WHERE role <> 'customer' ORDER BY active DESC, role, name").all()).results, me: me(c).id,
}))
team.post('/people', async (c) => {
  const input = await read(c, z.strictObject({ email: field.email, name: field.name, role: z.enum(['staff', 'owner']) }))
  if (!input) return c.json({ error: 'input' }, 400)
  const now = Date.now()
  const known = await byEmail(c.env.DB, input.email)
  if (known) return c.json({ error: known.role === 'customer' ? 'is-customer' : 'taken' }, 409)
  const id = crypto.randomUUID()
  const [made] = await c.env.DB.batch<AccountRow>([
    c.env.DB.prepare("INSERT INTO account (id, email, name, role, language, salt, created_at, seen_at) VALUES (?, ?, ?, ?, 'en', ?, ?, ?) RETURNING *").bind(id, input.email, input.name, input.role, await saltFor(c.env, input.email), now, now),
    act(c.env.DB, me(c).name, 'person-invited', input.name, input.role, now),
  ])
  return passwordLink(c, made!.results[0]!, 'invite')
})
team.post('/people/:id', async (c) => {
  const input = await read(c, z.strictObject({ step: z.enum(['staff', 'owner', 'off', 'on', 'link', 'two-step-off']) }))
  const a = input && await byId(c.env.DB, c.req.param('id'))
  if (!a || a.role === 'customer') return c.json({ error: 'not-found' }, 404)
  if (a.id === me(c).id) return c.json({ error: 'not-yourself' }, 409)
  if (input!.step === 'link') return passwordLink(c, a, a.password_hash ? 'reset' : 'invite')
  const change: Record<string, [string, (string | number)[]]> = {
    staff: ['role = ?', ['staff' satisfies Role]], owner: ['role = ?', ['owner' satisfies Role]], off: ['active = ?', [0]], on: ['active = ?', [1]], 'two-step-off': ['totp_on = 0, totp_secret = NULL', []],
  }
  const [set, values] = change[input!.step]!
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE account SET ${set} WHERE id = ?`).bind(...values, a.id),
      // The old browser windows of this person end at once.
      c.env.DB.prepare('DELETE FROM session WHERE account_id = ?').bind(a.id),
      ...(input!.step === 'off' ? dropLinks(c.env.DB, a.id) : []),
      ...(input!.step === 'two-step-off' ? [c.env.DB.prepare('DELETE FROM recovery_code WHERE account_id = ?').bind(a.id)] : []),
      act(c.env.DB, me(c).name, 'person-changed', a.name, input!.step),
    ])
  } catch (error) {
    if (/last owner/.test(messageOf(error))) return c.json({ error: 'last-owner' }, 409)
    throw error
  }
  return c.json({ ok: true })
})

team.get('/activity', async (c) => {
  const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER
  const { results } = await c.env.DB.prepare('SELECT id, at, who, action, subject, detail FROM activity WHERE id < ? ORDER BY id DESC LIMIT 100').bind(before).all<{ id: number }>()
  return c.json({ activity: results, more: results.length === 100 ? results.at(-1)!.id : null })
})

team.get('/products', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT value FROM own_product ORDER BY created_at').all<{ value: string }>()
  return c.json({ own: results.map((r) => JSON.parse(r.value) as OwnProduct), rules: c.get('rules'), version: c.get('rulesVersion') })
})
team.post('/products', async (c) => {
  const input = await read(c, z.strictObject({ product: ownProductSchema, isNew: z.boolean(), stock: z.record(z.string(), z.int().min(0).max(10_000)) }))
  if (!input) return c.json({ error: 'input' }, 400)
  const { product: p } = input
  const db = c.env.DB
  const now = Date.now()
  const before = await db.prepare('SELECT value FROM own_product WHERE id = ?').bind(p.id).first<{ value: string }>()
  if (input.isNew === Boolean(before)) return c.json({ error: input.isNew ? 'taken' : 'not-found' }, 409)
  const old = before ? (JSON.parse(before.value) as OwnProduct).choices.map((x) => x.sku) : []
  // Old orders still name a colour. It can be sold out, but not vanish.
  if (old.some((s) => !p.choices.some((x) => x.sku === s))) return c.json({ error: 'colour-gone' }, 409)
  const photos = [...new Set(p.choices.flatMap((x) => x.photos))]
  const found = await db.prepare(`SELECT COUNT(DISTINCT id) AS n FROM photo WHERE id IN (${photos.map(() => '?').join()})`).bind(...photos).first<Count>()
  if (found!.n !== photos.length) return c.json({ error: 'photo' }, 400)
  await db.batch([
    db.prepare('INSERT INTO own_product (id, value, created_at, changed_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT (id) DO UPDATE SET value = excluded.value, changed_at = excluded.changed_at').bind(p.id, JSON.stringify(p), now),
    ...p.choices.filter((x) => !old.includes(x.sku)).flatMap((x) => {
      const count = input.stock[x.sku] ?? 0
      return [db.prepare('INSERT INTO stock (sku_id, available) VALUES (?, 0)').bind(x.sku),
        ...(count ? [db.prepare("INSERT INTO stock_change (sku_id, delta, reason, who, created_at) VALUES (?, ?, 'first stock', ?, ?)").bind(x.sku, count, me(c).name, now)] : [])]
    }),
    act(db, me(c).name, input.isNew ? 'product-added' : 'product-changed', p.names.en.name, '', now),
  ])
  await loadShop(db)
  return c.json({ ok: true })
})
team.post('/products/:id/delete', async (c) => {
  const id = c.req.param('id')
  const row = await c.env.DB.prepare('SELECT value FROM own_product WHERE id = ?').bind(id).first<{ value: string }>()
  if (!row) return c.json({ error: 'not-found' }, 404)
  const p = JSON.parse(row.value) as OwnProduct
  const used = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM order_line WHERE product_id = ?').bind(id).first<Count>()
  if (used?.n) return c.json({ error: 'has-orders' }, 409)
  const photos = [...new Set(p.choices.flatMap((x) => x.photos))]
  await c.env.DB.batch([
    ...p.choices.flatMap((x) => [c.env.DB.prepare('DELETE FROM stock_change WHERE sku_id = ?').bind(x.sku), c.env.DB.prepare('DELETE FROM stock_alert WHERE sku_id = ?').bind(x.sku), c.env.DB.prepare('DELETE FROM stock WHERE sku_id = ?').bind(x.sku)]),
    ...photos.map((x) => c.env.DB.prepare('DELETE FROM photo WHERE id = ?').bind(x)),
    c.env.DB.prepare('DELETE FROM review WHERE product_id = ?').bind(id), c.env.DB.prepare('DELETE FROM saved_product WHERE product_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM own_product WHERE id = ?').bind(id),
    act(c.env.DB, me(c).name, 'product-deleted', p.names.en.name),
  ])
  return c.json({ ok: true })
})
/** The browser makes both sizes before it sends them. Only real WebP or JPEG pictures get in, never a page or a script. */
team.post('/photos/:id/:width', async (c) => {
  const id = z.uuid().safeParse(c.req.param('id'))
  const width = Number(c.req.param('width'))
  const bytes = new Uint8Array(await c.req.arrayBuffer())
  const webp = String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (!id.success || !shop.ownPhotoWidths.includes(width) || !(webp || jpeg)) return c.json({ error: 'photo' }, 400)
  const { n } = (await c.env.DB.prepare('SELECT COUNT(*) AS n FROM photo WHERE part = 0').first<Count>())!
  if (n >= shop.ownPhotosMost) return c.json({ error: 'full' }, 409)
  const parts = Array.from({ length: Math.ceil(bytes.length / shop.ownPhotoPartBytes) }, (_, i) => bytes.slice(i * shop.ownPhotoPartBytes, (i + 1) * shop.ownPhotoPartBytes))
  await c.env.DB.batch(parts.map((part, i) => c.env.DB.prepare('INSERT INTO photo (id, width, part, type, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(id.data, width, i, webp ? 'image/webp' : 'image/jpeg', part, Date.now())))
  return c.json({ ok: true })
})
