import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { routePath } from 'hono/route'
import type { JWTVerifyGetKey } from 'jose'
import * as z from 'zod'
import { PriceError, quote } from '../../shared/pricing'
import { ADMIN_CSS, adminPage, changeState, ownerOf } from './admin'
import { checkSetup, emailReady, log, service, shop, type Env } from './env'
import { askGuide, type GuideInput } from './guide'
import { AttemptChanged, AttemptEnded, AttemptPaid, checkout, endSession, orderById, readOrder, settle, shortages, SoldOut, stockOf } from './orders'
import { PaymentRefused, PaymentUnknown, stripeGateway, type PaymentGateway } from './payment'
import { notice } from './timer'

type Bindings = { Bindings: Env }
export type Parts = {
  gateway?: (env: Env) => PaymentGateway
  accessKeys?: JWTVerifyGetKey
  guide?: (env: Env, input: GuideInput) => ReturnType<typeof askGuide>
}

const lines = z.array(z.strictObject({
  product: z.string().max(40),
  skus: z.array(z.string().max(60)).min(1).max(3),
  qty: z.int().min(1).max(shop.maxPerLine),
})).min(1).max(shop.maxLines)
const mode = z.enum(['pickup', 'delivery'])
const language = z.enum(['en', 'fr'])
const postal = z.string().max(12).nullable()
const quoteInput = z.strictObject({ lines, mode, postal })
const checkoutInput = z.strictObject({
  attempt: z.uuid(), lines, mode, postal, language, email: z.email().max(200).nullable(),
})
const guideInput = z.strictObject({
  question: z.string().trim().min(2).max(service.guide.questionCharacters),
  earlier: z.array(z.string().max(service.guide.questionCharacters)).max(service.guide.earlierQuestions),
  language,
})
const secret = z.string().regex(/^[0-9a-f]{64}$/)

export function createApp(parts: Parts = {}) {
  const gateway = parts.gateway ?? stripeGateway
  const app = new Hono<Bindings>()

  app.use('*', async (c, next) => {
    checkSetup(c.env)
    await next()
    c.header('cache-control', c.res.headers.get('cache-control') ?? 'no-store')
    c.header('x-content-type-options', 'nosniff')
    // Browsers send "Origin: null" from pages without any referrer, and then the owner's buttons would be refused.
    c.header('referrer-policy', c.req.path.startsWith('/admin') ? 'same-origin' : 'no-referrer')
    c.header('x-frame-options', 'DENY')
    if (c.env.SITE_ENV !== 'live') c.header('x-robots-tag', 'noindex')
  })
  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: 'too-large' }, 413) }))

  // The browser may only write from the shop's own pages. Stripe has its signature instead.
  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.path !== '/api/stripe') {
      const origin = c.req.header('origin')
      if (origin !== new URL(c.env.SITE_URL).origin) return c.json({ error: 'origin' }, 403)
    }
    return next()
  })

  const limited = async (c: Context<Bindings>, limit: RateLimit | undefined) => {
    if (!limit) return false
    const { success } = await limit.limit({ key: c.req.header('cf-connecting-ip') ?? 'local' })
    return !success
  }
  const read = async <T extends z.ZodType>(c: Context<Bindings>, schema: T): Promise<z.infer<T> | null> => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null))
    return parsed.success ? parsed.data : null
  }

  app.get('/api/health', async (c) => {
    const row = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM stock').first<{ n: number }>()
    return row?.n ? c.json({ ok: true }) : c.json({ ok: false }, 503)
  })

  /** What the page needs to know once: stock, and which extras are switched on. Exact counts stay private. */
  app.get('/api/shop', async (c) => {
    const stock = await stockOf(c.env.DB)
    c.header('cache-control', 'public, max-age=20')
    return c.json({
      stock: Object.fromEntries([...stock].map(([sku, n]) => [sku, Math.min(n, shop.maxPerLine)])),
      email: emailReady(c.env),
      guide: Boolean(c.env.ANTHROPIC_API_KEY),
    })
  })

  app.post('/api/quote', async (c) => {
    if (await limited(c, c.env.LIMIT_READ)) return c.json({ error: 'slow-down' }, 429)
    const input = await read(c, quoteInput)
    if (!input) return c.json({ error: 'line' }, 400)
    const price = quote(input.lines, input.mode, input.postal)
    return c.json({ ...price, short: await shortages(c.env.DB, price.lines) })
  })

  app.post('/api/checkout', async (c) => {
    if (await limited(c, c.env.LIMIT_CHECKOUT)) return c.json({ error: 'slow-down' }, 429)
    const input = await read(c, checkoutInput)
    if (!input) return c.json({ error: 'line' }, 400)
    const order = await checkout(c.env.DB, gateway(c.env), c.env.ORDER_TOKEN_SECRET, { ...input, email: emailReady(c.env) ? input.email : null })
    return c.json(order)
  })

  const keyOf = (c: Context<Bindings>) => {
    const id = z.uuid().safeParse(c.req.param('id'))
    const key = secret.safeParse(c.req.header('authorization')?.replace(/^Bearer /, ''))
    return id.success && key.success ? { id: id.data, key: key.data } : null
  }

  app.get('/api/orders/:id', async (c) => {
    if (await limited(c, c.env.LIMIT_READ)) return c.json({ error: 'slow-down' }, 429)
    const link = keyOf(c)
    const found = link && await readOrder(c.env.DB, gateway(c.env), c.env.ORDER_TOKEN_SECRET, link.id, link.key)
    if (!found) return c.json({ error: 'not-found' }, 404)
    const { order: o, lines: rows, email } = found
    return c.json({
      number: o.number, state: o.state, created: o.created_at, mode: o.mode, area: o.postal_area, language: o.language, email,
      subtotal: o.subtotal, discount: o.discount, delivery: o.delivery, taxes: JSON.parse(o.taxes) as unknown, total: o.total, deleted: o.delete_after,
      lines: rows.map((l) => ({ product: l.product_id, skus: l.choice.split(','), qty: l.qty, unit: l.unit_price })),
    })
  })

  /** The visitor came back without paying and changed the cart: give the held stock back now, not in 45 minutes. */
  app.post('/api/orders/:id/release', async (c) => {
    if (await limited(c, c.env.LIMIT_READ)) return c.json({ error: 'slow-down' }, 429)
    const link = keyOf(c)
    const pay = gateway(c.env)
    const found = link && await readOrder(c.env.DB, pay, c.env.ORDER_TOKEN_SECRET, link.id, link.key)
    if (!found) return c.json({ error: 'not-found' }, 404)
    const { order } = found
    if (order.state === 'waiting' && order.stripe_session_id) {
      await settle(c.env.DB, order, await endSession(pay, order.stripe_session_id), Date.now())
    }
    return c.json({ state: (await orderById(c.env.DB, order.id))?.state })
  })

  app.post('/api/stripe', async (c) => {
    const signature = c.req.header('stripe-signature')
    if (!signature) return c.json({ error: 'signature' }, 400)
    const db = c.env.DB
    const now = Date.now()
    let event: Awaited<ReturnType<PaymentGateway['verify']>>
    try {
      event = await gateway(c.env).verify(await c.req.text(), signature)
    } catch {
      return c.json({ error: 'signature' }, 400)
    }
    // Other projects use the same test account. Their messages are answered and forgotten.
    const orderId = event.session?.orderId
    if (!orderId) return c.json({ ok: true, ignored: true })
    await db.prepare('INSERT OR IGNORE INTO stripe_event (event_id, type, received_at) VALUES (?, ?, ?)').bind(event.id, event.type, now).run()
    const seen = await db.prepare('SELECT handled_at FROM stripe_event WHERE event_id = ?').bind(event.id).first<{ handled_at: number | null }>()
    if (seen?.handled_at) return c.json({ ok: true, repeated: true })
    const order = await orderById(db, orderId)
    const done = (result: string) => db.prepare('UPDATE stripe_event SET handled_at = ?, result = ? WHERE event_id = ?').bind(now, result, event.id)
    if (!order) {
      // Paid, but nobody knows the order: possible after a restore. The owner has to look.
      const { paid, paymentId, id } = event.session!
      await db.batch([done('unknown order'), ...(paid ? [notice(db, 'payment-without-order', paymentId ?? id, now)] : [])])
      return c.json({ ok: true })
    }
    const result = await settle(db, order, event.session!, now, [done('applied')])
    return c.json({ ok: true, result })
  })

  app.post('/api/guide', async (c) => {
    if (await limited(c, c.env.LIMIT_GUIDE)) return c.json({ error: 'slow-down' }, 429)
    const input = await read(c, guideInput)
    if (!input) return c.json({ error: 'question' }, 400)
    const work = (parts.guide ?? askGuide)(c.env, input)
    // When the visitor presses "Stop", the cost must still be booked.
    try { c.executionCtx.waitUntil(work.catch(() => null)) } catch { /* tests have no execution context */ }
    const answer = await work
    return answer ? c.json(answer) : c.json({ error: 'guide-off' }, 503)
  })

  /** Counts why 3D did not work. No visitor data at all. */
  app.post('/api/count/:reason', async (c) => {
    const reason = c.req.param('reason')
    if (!service.failureReasons.includes(reason)) return c.json({ error: 'not-found' }, 404)
    if (await limited(c, c.env.LIMIT_READ)) return c.json({ error: 'slow-down' }, 429)
    await c.env.DB.prepare('INSERT INTO counter (day, name, value) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET value = value + 1')
      .bind(new Date().toISOString().slice(0, 10), `3d-${reason}`).run()
    return c.body(null, 204)
  })

  // The owner's order list. Without Cloudflare Access it does not exist.
  app.use('/admin/*', async (c, next) => {
    if (!(await ownerOf(c.env, c.req.raw, parts.accessKeys))) return c.text('Not found', 404)
    c.header('content-security-policy', "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
    return next()
  })
  app.get('/admin', async (c) => {
    const before = Number(c.req.query('before'))
    return c.html(adminPage(c.env, '', Number.isSafeInteger(before) && before > 0 ? before : undefined))
  })
  app.get('/admin/style.css', (c) => c.body(ADMIN_CSS, 200, { 'content-type': 'text/css' }))
  app.post('/admin/orders/:id', async (c) => {
    const form = await c.req.formData()
    const ok = await changeState(c.env.DB, c.req.param('id'), String(form.get('from')), String(form.get('to')))
    return c.html(adminPage(c.env, ok ? 'Saved.' : 'Nothing was changed: the order had already moved on. This is its current state.'), ok ? 200 : 409)
  })

  app.notFound((c) => c.json({ error: 'not-found' }, 404))
  app.onError((error, c) => {
    if (error instanceof PriceError) return c.json({ error: error.code }, 422)
    if (error instanceof SoldOut) return c.json({ error: 'sold-out', skus: error.skus }, 409)
    if (error instanceof AttemptPaid) return c.json({ error: 'attempt-paid', order: error.order }, 409)
    if (error instanceof AttemptEnded) return c.json({ error: 'attempt-ended' }, 409)
    if (error instanceof AttemptChanged) return c.json({ error: 'attempt-changed' }, 409)
    if (error instanceof PaymentRefused) return c.json({ error: 'payment-refused' }, 502)
    if (error instanceof PaymentUnknown) return c.json({ error: 'payment-unknown' }, 504)
    log('error', { path: routePath(c), name: error.name, message: error.message.slice(0, 200) })
    return c.json({ error: 'closed' }, 503)
  })
  return app
}
