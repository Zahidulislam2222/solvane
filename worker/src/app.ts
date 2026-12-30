import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { routePath } from 'hono/route'
import * as z from 'zod'
import { productById } from '../../shared/catalogue'
import { PriceError } from '../../shared/pricing'
import { account } from './account'
import { whoIs } from './auth'
import { checkSetup, log, service, shop, type Env } from './env'
import { askGuide, type GuideInput } from './guide'
import { limited, read, sendSoon, type App } from './http'
import { AttemptChanged, AttemptEnded, AttemptPaid, CodeUsedUp, orderById, PriceChanged, settle, SoldOut } from './orders'
import { PaymentRefused, PaymentUnknown, stripeGateway, type PaymentGateway } from './payment'
import { sendMail } from './mail'
import { loadShop } from './rules'
import { shopRoutes } from './shop-routes'
import { team } from './team'
import { notice } from './timer'

export type Parts = {
  gateway?: (env: Env) => PaymentGateway
  postman?: (env: Env, now: number) => Promise<void>
  guide?: (env: Env, input: GuideInput) => ReturnType<typeof askGuide>
}

const language = z.enum(['en', 'fr'])
const guideInput = z.strictObject({
  question: z.string().trim().min(2).max(service.guide.questionCharacters),
  earlier: z.array(z.string().max(service.guide.questionCharacters)).max(service.guide.earlierQuestions),
  language,
})

export function createApp(parts: Parts = {}) {
  const gateway = parts.gateway ?? stripeGateway
  const app = new Hono<App>()

  app.use('*', async (c, next) => {
    checkSetup(c.env)
    await next()
    c.header('cache-control', c.res.headers.get('cache-control') ?? 'no-store')
    c.header('x-content-type-options', 'nosniff')
    c.header('referrer-policy', 'no-referrer')
    c.header('x-frame-options', 'DENY')
    if (c.env.SITE_ENV !== 'live') c.header('x-robots-tag', 'noindex')
  })
  const tooLarge = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ error: 'too-large' }, 413) })
  const [small, photo] = [tooLarge(64 * 1024), tooLarge(shop.ownPhotoBytes)]
  app.use('/api/*', (c, next) => (c.req.path.startsWith('/api/team/photos/') ? photo : small)(c, next))

  // The browser may only write from the shop's own pages. Stripe has its signature instead.
  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.path !== '/api/stripe') {
      const origin = c.req.header('origin')
      if (origin !== new URL(c.env.SITE_URL).origin) return c.json({ error: 'origin' }, 403)
    }
    return next()
  })
  // Who asks, and what the owner has set. Health checks and Stripe's messages need neither.
  app.use('*', async (c, next) => {
    if (c.req.path !== '/api/health' && c.req.path !== '/api/stripe') {
      const [me, shopNow] = await Promise.all([whoIs(c.env, c.req.raw, Date.now()), loadShop(c.env.DB)])
      c.set('me', me)
      c.set('rules', shopNow.rules)
      c.set('rulesVersion', shopNow.version)
    }
    c.set('pay', gateway(c.env))
    c.set('postman', parts.postman ?? sendMail)
    return next()
  })

  app.get('/api/health', async (c) => {
    const row = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM stock').first<{ n: number }>()
    return row?.n ? c.json({ ok: true }) : c.json({ ok: false }, 503)
  })

  app.get('/admin', (c) => c.redirect('/staff', 302))

  app.post('/api/stripe', async (c) => {
    const signature = c.req.header('stripe-signature')
    if (!signature) return c.json({ error: 'signature' }, 400)
    const db = c.env.DB
    const now = Date.now()
    let event: Awaited<ReturnType<PaymentGateway['verify']>>
    try {
      event = await c.get('pay').verify(await c.req.text(), signature)
    } catch {
      return c.json({ error: 'signature' }, 400)
    }
    // Something else may use the same Stripe account. Its messages are answered and forgotten.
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
    // The confirmation goes out now. Waiting for the timer could take a quarter of an hour.
    if (result === 'paid') sendSoon(c)
    return c.json({ ok: true, result })
  })

  app.post('/api/guide', async (c) => {
    if (await limited(c, c.env.LIMIT_GUIDE, 'guide')) return c.json({ error: 'slow-down' }, 429)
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
    if (await limited(c, c.env.LIMIT_READ, 'count')) return c.json({ error: 'slow-down' }, 429)
    await c.env.DB.prepare('INSERT INTO counter (day, name, value) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET value = value + 1')
      .bind(new Date().toISOString().slice(0, 10), `3d-${reason}`).run()
    return c.body(null, 204)
  })

  app.route('/api/account', account)
  app.route('/api/team', team)
  app.route('/api', shopRoutes)

  /** Products added in the panel have no page of their own in the build. They share one, which reads the address. */
  app.get('/:lang{en|fr}/products/:id{x-[a-z0-9-]+}', async (c) => {
    if (!c.env.ASSETS) return c.notFound()
    const page = await c.env.ASSETS.fetch(new URL(`/${c.req.param('lang')}/products/own`, c.env.SITE_URL))
    const found = productById(c.req.param('id'))
    return new Response(page.body, { status: found ? page.status : 404, headers: page.headers })
  })

  app.notFound((c) => c.json({ error: 'not-found' }, 404))
  app.onError((error, c) => {
    if (error instanceof PriceError) return c.json({ error: error.code }, 422)
    if (error instanceof SoldOut) return c.json({ error: 'sold-out', skus: error.skus }, 409)
    if (error instanceof PriceChanged) return c.json({ error: 'price-changed' }, 409)
    if (error instanceof CodeUsedUp) return c.json({ error: 'code' }, 409)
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
