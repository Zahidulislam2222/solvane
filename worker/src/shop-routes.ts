import { Hono } from 'hono'
import * as z from 'zod'
import { allProducts } from '../../shared/catalogue'
import { live } from '../../shared/live'
import { quote } from '../../shared/pricing'
import { emailReady, shop } from './env'
import { field, limited, PERSON, read, sendSoon, type App, type Ctx } from './http'
import { answer, messagesOf, openThread, threadByKey, TOPICS } from './messages'
import { askReturn, cancel, refundsOf, returnsOf, returnUntil, reviewKey, sentBack } from './order-work'
import { checkout, endSession, orderById, readOrder, settle, shortages, stockOf } from './orders'
import { cleanCode, findCode } from './rules'

/** What the shop's own pages may ask. Everything is checked here again; the browser is never believed. */
export const shopRoutes = new Hono<App>()

const lines = z.array(z.strictObject({
  product: z.string().max(45), skus: z.array(z.string().max(60)).min(1).max(3), qty: z.int().min(1).max(shop.maxPerLine),
})).min(1).max(shop.maxLines)
const mode = z.enum(['pickup', 'delivery'])
const postal = z.string().max(12).nullable()
const code = z.string().max(40).nullable()
const quoteInput = z.strictObject({ lines, mode, postal, code: code.optional(), attempt: z.uuid().nullable().optional() })
const contact = z.strictObject({ ...PERSON, name: field.name, email: field.email })
const checkoutInput = z.strictObject({ attempt: z.uuid(), lines, mode, postal, language: field.language, contact, code, seen: z.int().min(0) })
  .refine((i) => i.mode === 'pickup' || (i.contact.street && i.contact.city))

/** What the page needs to know once: stock, today's prices, and which extras are switched on. Exact counts stay private.
    Never kept by the browser: an owner who looks right after a change must see it. */
shopRoutes.get('/shop', async (c) => {
  const stock = await stockOf(c.env.DB)
  const { rules, own } = live()
  return c.json({
    stock: Object.fromEntries([...stock].map(([sku, n]) => [sku, Math.min(n, shop.maxPerLine)])),
    email: emailReady(c.env), guide: Boolean(c.env.ANTHROPIC_API_KEY), rules, own: own.filter((p) => p.shown),
  })
})

shopRoutes.post('/quote', async (c) => {
  if (await limited(c, c.env.LIMIT_READ, 'quote')) return c.json({ error: 'slow-down' }, 429)
  const input = await read(c, quoteInput)
  if (!input) return c.json({ error: 'line' }, 400)
  const plain = quote(input.lines, input.mode, input.postal)
  const found = input.code && cleanCode(input.code) ? await findCode(c.env.DB, input.code, plain.subtotal - plain.discount, Date.now(), input.attempt ?? null) : null
  const price = found?.code ? quote(input.lines, input.mode, input.postal, found.code) : plain
  return c.json({ ...price, code: found?.code?.code ?? null, codeProblem: found?.problem ?? null, codeMin: found && 'min' in found ? found.min : null, short: await shortages(c.env.DB, price.lines) })
})

shopRoutes.post('/checkout', async (c) => {
  if (await limited(c, c.env.LIMIT_CHECKOUT, 'checkout')) return c.json({ error: 'slow-down' }, 429)
  const input = await read(c, checkoutInput)
  if (!input) return c.json({ error: 'line' }, 400)
  if (!live().rules.open) return c.json({ error: 'paused' }, 409)
  const plain = quote(input.lines, input.mode, input.postal)
  const found = input.code ? await findCode(c.env.DB, input.code, plain.subtotal - plain.discount, Date.now(), input.attempt) : null
  if (found && !found.code) return c.json({ error: 'code' }, 409)
  return c.json(await checkout(c.env.DB, c.get('pay'), c.env.ORDER_TOKEN_SECRET, { ...input, code: found?.code ?? null, account: c.get('me')?.account.id ?? null }))
})

const secret = z.string().regex(/^[0-9a-f]{64}$/)
const keyOf = (c: Ctx) => {
  const id = z.uuid().safeParse(c.req.param('id'))
  const key = secret.safeParse(c.req.header('authorization')?.replace(/^Bearer /, ''))
  return id.success && key.success ? { id: id.data, key: key.data } : null
}
const findOrder = async (c: Ctx) => {
  const link = keyOf(c)
  return link && readOrder(c.env.DB, c.get('pay'), c.env.ORDER_TOKEN_SECRET, link.id, link.key)
}
shopRoutes.use('/orders/*', async (c, next) => (await limited(c, c.env.LIMIT_READ, 'order') ? c.json({ error: 'slow-down' }, 429) : next()))

async function showOrder(c: Ctx) {
  const found = await findOrder(c)
  if (!found) return c.json({ error: 'not-found' }, 404)
  const { order: o, lines: rows, email } = found
  const db = c.env.DB
  const [refunds, returns, { results: reviewed }] = await Promise.all([refundsOf(db, o.id), returnsOf(db, o.id),
    db.prepare('SELECT product_id FROM review WHERE order_id = ?').bind(o.id).all<{ product_id: string }>()])
  const until = returnUntil(o, live().rules.returnDays)
  const back = sentBack(returns)
  const me = c.get('me')?.account
  return c.json({
    number: o.number, state: o.state, created: o.created_at, mode: o.mode, area: o.postal_area, language: o.language, email: emailReady(c.env) ? email : null,
    subtotal: o.subtotal, discount: o.discount, code: o.code, codeDiscount: o.code_discount, delivery: o.delivery, taxes: JSON.parse(o.taxes) as unknown, total: o.total, deleted: o.delete_after,
    name: o.name, address: o.street && [[o.street, o.unit].filter(Boolean).join(', '), `${o.city} ${o.postal}`].join(', '), sent: o.sent_at, carrier: o.carrier, tracking: o.tracking,
    refunds: refunds.filter((r) => r.state !== 'failed').map((r) => ({ amount: r.amount, done: r.state === 'done' })),
    returns: returns.map((r) => ({ state: r.state, answer: r.answer, created: r.created_at })),
    canCancel: o.state === 'paid', returnUntil: until && Date.now() <= until ? until : null,
    reviewed: live().rules.reviews && o.state === 'closed' ? reviewed.map((r) => r.product_id) : null,
    account: !me ? 'none' : o.account_id === me.id ? 'mine' : o.account_id ? 'other' : 'free',
    lines: rows.map((l) => ({ line: l.line_no, product: l.product_id, skus: l.choice.split(','), qty: l.qty, unit: l.unit_price, canReturn: l.qty - (back.get(l.line_no) ?? 0) })),
  })
}
shopRoutes.get('/orders/:id', showOrder)

/** The visitor came back without paying and changed the cart: give the held stock back now, not in 45 minutes. */
shopRoutes.post('/orders/:id/release', async (c) => {
  const found = await findOrder(c)
  if (!found) return c.json({ error: 'not-found' }, 404)
  const { order } = found
  if (order.state === 'waiting' && order.stripe_session_id) await settle(c.env.DB, order, await endSession(c.get('pay'), order.stripe_session_id), Date.now())
  // It can turn out that the order was paid after all.
  sendSoon(c)
  return c.json({ state: (await orderById(c.env.DB, order.id))?.state })
})
shopRoutes.post('/orders/:id/cancel', async (c) => {
  const found = await findOrder(c)
  if (!found) return c.json({ error: 'not-found' }, 404)
  if (!(await cancel(c.env, c.get('pay'), found.order, 'customer', 'customer', Date.now()))) return c.json({ error: 'too-late' }, 409)
  sendSoon(c)
  return showOrder(c)
})
shopRoutes.post('/orders/:id/return', async (c) => {
  const input = await read(c, z.strictObject({
    lines: z.array(z.strictObject({ line: z.int().min(1), qty: z.int().min(1).max(shop.maxPerLine) })).min(1).max(shop.maxLines),
    reason: z.enum(['size', 'look', 'damaged', 'wrong', 'other']), note: z.string().trim().max(1000),
  }))
  if (!input) return c.json({ error: 'input' }, 400)
  const found = await findOrder(c)
  if (!found) return c.json({ error: 'not-found' }, 404)
  const result = await askReturn(c.env.DB, found.order, live().rules.returnDays, input.lines, input.reason, input.note, Date.now())
  if (result !== 'ok') return c.json({ error: `return-${result}` }, 409)
  sendSoon(c)
  return showOrder(c)
})
/** Whoever has the secret link and is signed in can put the order into their account. */
shopRoutes.post('/orders/:id/keep', async (c) => {
  const me = c.get('me')
  if (!me) return c.json({ error: 'sign-in' }, 401)
  const found = await findOrder(c)
  if (!found) return c.json({ error: 'not-found' }, 404)
  await c.env.DB.prepare('UPDATE orders SET account_id = ? WHERE id = ? AND account_id IS NULL').bind(me.account.id, found.order.id).run()
  return showOrder(c)
})
shopRoutes.post('/orders/:id/review', async (c) => {
  const input = await read(c, z.strictObject({ product: z.string().max(45), stars: z.int().min(1).max(5), name: z.string().trim().min(1).max(40), text: field.long }))
  if (!input) return c.json({ error: 'input' }, 400)
  const found = await findOrder(c)
  if (!found) return c.json({ error: 'not-found' }, 404)
  const { order, lines: rows } = found
  if (!live().rules.reviews || order.state !== 'closed' || !rows.some((l) => l.product_id === input.product)) return c.json({ error: 'not-yet' }, 409)
  const made = await c.env.DB.prepare(`INSERT INTO review (id, order_id, product_id, name, stars, text, language, state, created_at, person_key) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?)
    ON CONFLICT DO NOTHING RETURNING id`).bind(crypto.randomUUID(), order.id, input.product, input.name, input.stars, input.text, order.language, Date.now(), order.email && await reviewKey(c.env, order.email)).first()
  return made ? showOrder(c) : c.json({ error: 'already' }, 409)
})

shopRoutes.get('/reviews/:product', async (c) => {
  const id = c.req.param('product')
  if (!live().rules.reviews || !allProducts().some((p) => p.id === id)) return c.json({ count: 0, average: 0, reviews: [] })
  const [sum, list] = await c.env.DB.batch<Record<string, number | string>>([
    c.env.DB.prepare("SELECT COUNT(*) AS count, COALESCE(AVG(stars), 0) AS average FROM review WHERE product_id = ? AND state = 'shown'").bind(id),
    c.env.DB.prepare("SELECT name, stars, text, language, answer, created_at FROM review WHERE product_id = ? AND state = 'shown' ORDER BY created_at DESC LIMIT 30").bind(id),
  ])
  return c.json({ ...sum!.results[0], reviews: list!.results })
})

shopRoutes.post('/alerts', async (c) => {
  if (await limited(c, c.env.LIMIT_CHECKOUT, 'alert')) return c.json({ error: 'slow-down' }, 429)
  const input = await read(c, z.strictObject({ sku: z.string().max(60), email: field.email, language: field.language }))
  if (!input || !emailReady(c.env)) return c.json({ error: 'input' }, 400)
  await c.env.DB.prepare(`INSERT OR IGNORE INTO stock_alert (sku_id, email, language, created_at) SELECT ?1, ?2, ?3, ?4
    WHERE (SELECT available FROM stock WHERE sku_id = ?1) = 0 AND (SELECT COUNT(*) FROM stock_alert WHERE email = ?2) < 20`).bind(input.sku, input.email, input.language, Date.now()).run()
  return c.json({ ok: true })
})

shopRoutes.post('/messages', async (c) => {
  if (await limited(c, c.env.LIMIT_CHECKOUT, 'message')) return c.json({ error: 'slow-down' }, 429)
  const input = await read(c, z.strictObject({
    name: field.name, email: field.email, topic: z.enum(TOPICS), order: z.string().trim().max(20).nullable(), text: field.long, language: field.language,
    /** Not visible on the page. Only a program fills it in. */
    website: z.string().max(200),
  }))
  if (!input) return c.json({ error: 'input' }, 400)
  if (input.website) return c.json({ id: crypto.randomUUID(), key: '0'.repeat(64) })
  const made = await openThread(c.env, { ...input, account: c.get('me')?.account.id ?? null }, Date.now())
  sendSoon(c)
  return c.json(made)
})
const showThread = async (c: Ctx) => {
  const link = keyOf(c)
  const t = link && await threadByKey(c.env, link.id, link.key)
  if (!t) return c.json({ error: 'not-found' }, 404)
  return c.json({ topic: t.topic, order: t.order_number, state: t.state, messages: (await messagesOf(c.env.DB, t.id)).map((m) => ({ team: m.from_team === 1, text: m.text, at: m.created_at })) })
}
shopRoutes.get('/messages/:id', async (c) => (await limited(c, c.env.LIMIT_READ, 'thread') ? c.json({ error: 'slow-down' }, 429) : showThread(c)))
shopRoutes.post('/messages/:id', async (c) => {
  if (await limited(c, c.env.LIMIT_CHECKOUT, 'message')) return c.json({ error: 'slow-down' }, 429)
  const input = await read(c, z.strictObject({ text: field.long }))
  const link = keyOf(c)
  const t = input && link && await threadByKey(c.env, link.id, link.key)
  if (!t) return c.json({ error: 'not-found' }, 404)
  await answer(c.env.DB, t, input!.text, { team: false, who: t.name }, Date.now())
  return showThread(c)
})

/** Photos of products that the owner added. The address changes with every photo, so it can be kept for ever. */
shopRoutes.get('/photo/:id/:width', async (c) => {
  const { results: parts } = await c.env.DB.prepare('SELECT type, bytes FROM photo WHERE id = ? AND width = ? ORDER BY part').bind(c.req.param('id'), Number(c.req.param('width'))).all<{ type: string; bytes: ArrayBuffer }>()
  if (!parts.length) return c.json({ error: 'not-found' }, 404)
  const whole = new Uint8Array(await new Blob(parts.map((p) => new Uint8Array(p.bytes))).arrayBuffer())
  return c.body(whole, 200, { 'content-type': parts[0]!.type, 'cache-control': 'public, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'" })
})

