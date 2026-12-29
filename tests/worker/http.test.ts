import { exportJWK, generateKeyPair, createLocalJWKSet, SignJWT, type JWTVerifyGetKey } from 'jose'
import Stripe from 'stripe'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../worker/src/app'
import { costOf, honest, touchesSafety, askGuide } from '../../worker/src/guide'
import { UNTESTED, UNTESTED_NOTE } from '../../content/guide-facts'
import { sendEmails, writeEmail } from '../../worker/src/email'
import { linesOf, orderById, settle } from '../../worker/src/orders'
import { ORDER_FIELD, SITE_FIELD, stripeGateway } from '../../worker/src/payment'
import type { Env } from '../../worker/src/env'
import { BUILD_A, buy, db, env, FakePay, input, left, line, state, stock } from './help'

const ORIGIN = 'https://shop.test'
const post = (body: unknown, headers: Record<string, string> = {}) =>
  ({ method: 'POST', body: JSON.stringify(body), headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers } })
const cart = (extra: object = {}) => ({ attempt: crypto.randomUUID(), lines: [line('brant', ['brant-ink'])], mode: 'pickup', postal: null, email: null, language: 'en', ...extra })

describe('checkout over HTTP (A9)', () => {
  it('ignores nothing silently: a price or total from the browser is refused', async () => {
    await stock()
    const app = createApp({ gateway: () => new FakePay() })
    for (const bad of [{ total: 1 }, { lines: [{ ...line('brant', ['brant-ink']), unit: 1 }] }, { discount: 9999 }, { lines: [line('brant', ['brant-ink'], -1)] },
      { lines: [line('brant', ['brant-ink'], 0.5)] }, { attempt: 'x' }, { language: 'de' }, { email: 'no' }]) {
      expect((await app.request('/api/checkout', post(cart(bad)), env)).status, JSON.stringify(bad)).toBe(400)
    }
    expect(await db.prepare('SELECT COUNT(*) AS n FROM orders').first('n')).toBe(0)
  })
  it('charges what the server calculated', async () => {
    await stock()
    const pay = new FakePay()
    const app = createApp({ gateway: () => pay })
    const answer = await app.request('/api/checkout', post(cart()), env)
    expect(answer.status).toBe(200)
    const { id } = await answer.json<{ id: string }>()
    expect(pay.sessions.get(`cs_test_${id}`)!.total).toBe(14832)
  })
  it('names what is sold out, what is outside the area, and unknown parts', async () => {
    await stock({ 'plover-sage': 0 })
    const app = createApp({ gateway: () => new FakePay() })
    const ask = async (extra: object) => { const r = await app.request('/api/checkout', post(cart(extra)), env); return [r.status, await r.json()] }
    expect(await ask({ lines: [line('plover', ['plover-sage'])] })).toEqual([409, { error: 'sold-out', skus: ['plover-sage'] }])
    expect(await ask({ mode: 'delivery', postal: 'M5V 2T6' })).toEqual([422, { error: 'outside' }])
    expect(await ask({ lines: [line('fulmar', ['fulmar-lens-ember', 'fulmar-frame-ink', 'x'])] })).toEqual([422, { error: 'line' }])
  })
  it('refuses other sites, very large requests and broken text', async () => {
    const app = createApp()
    expect((await app.request('/api/checkout', post(cart(), { origin: 'https://evil.test' }), env)).status).toBe(403)
    expect((await app.request('/api/checkout', { method: 'POST', body: '{}' }, env)).status).toBe(403)
    expect((await app.request('/api/quote', { ...post({}), body: '{' }, env)).status).toBe(400)
    expect((await app.request('/api/quote', post({ x: 'y'.repeat(70_000) }), env)).status).toBe(413)
  })
  it('stops too many tries', async () => {
    const app = createApp()
    const full = { ...env, LIMIT_CHECKOUT: { limit: async () => ({ success: false }) } } as Env
    expect((await app.request('/api/checkout', post(cart()), full)).status).toBe(429)
  })
  it('quotes the same total as it charges and names shortages', async () => {
    await stock({ 'fulmar-lens-ember': 1 })
    const r = await createApp().request('/api/quote', post({ lines: [line('fulmar', BUILD_A, 2)], mode: 'pickup', postal: null }), env)
    expect(await r.json()).toMatchObject({ subtotal: 33800, short: ['fulmar-lens-ember'] })
  })
  it('gives held stock back when the visitor returns and changes the cart', async () => {
    await stock({ 'tern-gold': 1 })
    const pay = new FakePay()
    const app = createApp({ gateway: () => pay })
    const { id, token } = await buy(pay, input([line('tern', ['tern-gold'])]))
    const release = (key: string) => app.request(`/api/orders/${id}/release`, post({}, { authorization: `Bearer ${key}` }), env)
    expect((await release('0'.repeat(64))).status).toBe(404)
    expect(await left('tern-gold')).toBe(0)
    expect(await (await release(token)).json()).toEqual({ state: 'expired' })
    expect(await left('tern-gold')).toBe(1)
  })
})

describe('a Stripe key that could take real money', () => {
  it.each([['live', ['sk', 'live', 'abcdefghijkl'].join('_')], ['empty', '']])('stops the whole Worker: %s', async (_, key) => {
    const r = await createApp().request('/api/shop', {}, { ...env, STRIPE_SECRET_KEY: key })
    expect([r.status, await r.json()]).toEqual([503, { error: 'closed' }])
  })
})

describe('messages from Stripe (A10)', () => {
  const stripe = new Stripe(env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() })
  const send = async (pay: FakePay, event: object, secret = env.STRIPE_WEBHOOK_SECRET) => {
    const body = JSON.stringify(event)
    const signature = await stripe.webhooks.generateTestHeaderStringAsync({ payload: body, secret, cryptoProvider: Stripe.createSubtleCryptoProvider() })
    const gateway = Object.assign(pay, { verify: stripeGateway(env).verify })
    return createApp({ gateway: () => gateway }).request('/api/stripe', { method: 'POST', body, headers: { 'stripe-signature': signature } }, env)
  }
  const event = (orderId: string | null, id: string, type = 'checkout.session.completed', more: object = {}) => ({
    id, object: 'event', type, livemode: false,
    data: { object: { id: `cs_test_${orderId}`, object: 'checkout.session', status: 'complete', payment_status: 'paid', amount_total: 14832, currency: 'cad',
      livemode: false, payment_intent: 'pi_9', metadata: orderId ? { [ORDER_FIELD]: orderId, [SITE_FIELD]: ORIGIN } : { order_id: '7' }, ...more } },
  })
  it('marks the order paid once, however often and in whatever order messages come', async () => {
    await stock({ 'brant-ink': 3 })
    const pay = new FakePay()
    const { id } = await buy(pay, input([line('brant', ['brant-ink'])]))
    expect(await (await send(pay, event(id, 'evt_1'))).json()).toEqual({ ok: true, result: 'paid' })
    expect(await (await send(pay, event(id, 'evt_1'))).json()).toEqual({ ok: true, repeated: true })
    expect(await (await send(pay, event(id, 'evt_2'))).json()).toEqual({ ok: true, result: 'nothing' })
    await send(pay, event(id, 'evt_3', 'checkout.session.expired', { status: 'expired', payment_status: 'unpaid' }))
    expect(await state(id)).toBe('paid')
    expect(await left('brant-ink')).toBe(2)
  })
  it('refuses a wrong signature and leaves messages of other projects alone', async () => {
    const pay = new FakePay()
    expect((await send(pay, event('x', 'evt_4'), ['whsec', 'wrongwrongwrong'].join('_'))).status).toBe(400)
    expect((await createApp().request('/api/stripe', { method: 'POST', body: '{}' }, env)).status).toBe(400)
    expect(await (await send(pay, event(null, 'evt_5'))).json()).toEqual({ ok: true, ignored: true })
    expect(await db.prepare('SELECT COUNT(*) AS n FROM stripe_event').first('n')).toBe(0)
  })
  it('leaves messages of another copy of this shop alone', async () => {
    const pay = new FakePay()
    const other = event('x', 'evt_7', undefined, { metadata: { [ORDER_FIELD]: 'x', [SITE_FIELD]: 'http://localhost:8787' } })
    expect(await (await send(pay, other)).json()).toEqual({ ok: true, ignored: true })
  })
  it('tells the owner about a payment without an order', async () => {
    await send(new FakePay(), event(crypto.randomUUID(), 'evt_8'))
    expect(await db.prepare('SELECT kind, detail FROM notice').first()).toEqual({ kind: 'payment-without-order', detail: 'pi_9' })
  })
  it('a payment with a changed amount goes to the owner', async () => {
    await stock()
    const pay = new FakePay()
    const { id } = await buy(pay, input([line('brant', ['brant-ink'])]))
    await send(pay, event(id, 'evt_6', undefined, { amount_total: 100 }))
    expect(await state(id)).toBe('needs_owner')
  })
})

describe('order list (A12)', () => {
  const access = { ...env, ACCESS_TEAM_DOMAIN: 'team.test', ACCESS_AUDIENCE: 'aud-1', ACCESS_EMAILS: 'owner@example.com' } as Env
  let keys: JWTVerifyGetKey
  let sign: (claims?: object, audience?: string, issuer?: string) => Promise<string>
  let foreign: string
  beforeAll(async () => {
    const pair = await generateKeyPair('RS256')
    const other = await generateKeyPair('RS256')
    keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), alg: 'RS256' }] })
    const make = (key: CryptoKey) => (claims: object = { email: 'owner@example.com' }, audience = 'aud-1', issuer = 'https://team.test') =>
      new SignJWT({ ...claims }).setProtectedHeader({ alg: 'RS256' }).setAudience(audience).setIssuer(issuer).setExpirationTime('5m').sign(key)
    sign = make(pair.privateKey as CryptoKey)
    foreign = await make(other.privateKey as CryptoKey)()
  })
  const open = (pass: string | null, e = access, path = '/admin') => createApp({ accessKeys: keys }).request(path, pass ? { headers: { 'cf-access-jwt-assertion': pass } } : {}, e)

  it('does not exist without a valid pass', async () => {
    const passes = [null, 'rubbish', foreign, await sign({ email: 'someone@example.com' }), await sign({}), await sign(undefined, 'aud-2'), await sign(undefined, 'aud-1', 'https://evil.test')]
    for (const pass of passes) for (const path of ['/admin', '/admin/', '/admin/style.css']) expect((await open(pass, access, path)).status).toBe(404)
    expect((await open(await sign(), env)).status).toBe(404)
    // With "no-referrer" browsers would send the owner's own buttons without an origin, and they would be refused.
    expect((await open(await sign())).headers.get('referrer-policy')).toBe('same-origin')
  })
  it('shows every part of a goggle, and changes an order only from the state on screen', async () => {
    await stock()
    const pay = new FakePay()
    const { id } = await buy(pay, input([line('fulmar', BUILD_A)]))
    await settle(db, (await orderById(db, id))!, pay.payFor(id), Date.now())
    const page = await (await open(await sign())).text()
    expect(page).toContain('Lens: Ember, Frame: Chalk, Strap: Ink')
    const pass = await sign()
    const change = (from: string, to: string, origin = ORIGIN) => createApp({ accessKeys: keys }).request(`/admin/orders/${id}`, {
      method: 'POST', body: new URLSearchParams({ from, to }), headers: { origin, 'cf-access-jwt-assertion': pass },
    }, access)
    expect((await change('paid', 'prepared', 'https://evil.test')).status).toBe(403)
    expect((await change('paid', 'prepared')).status).toBe(200)
    expect((await change('paid', 'cancelled')).status).toBe(409)
    expect(await state(id)).toBe('prepared')
  })
})

describe('email (A16, A21)', () => {
  const ready = { ...env, RESEND_API_KEY: 'fake', MAIL_FROM: 'orders@example.com' } as Env
  const paid = async (language: 'en' | 'fr' = 'en') => {
    await stock()
    const pay = new FakePay()
    const { id } = await buy(pay, input([line('fulmar', BUILD_A)], { email: 'visitor@example.com', language }))
    await settle(db, (await orderById(db, id))!, pay.payFor(id), Date.now())
    return id
  }
  it('sends one email after payment, then forgets the address', async () => {
    const id = await paid()
    const send = vi.fn<(url: unknown, init?: RequestInit) => Promise<Response>>(async () => new Response('{}'))
    await sendEmails(ready, Date.now() + 1000, send as unknown as typeof fetch)
    await sendEmails(ready, Date.now() + 2000, send as unknown as typeof fetch)
    expect(send).toHaveBeenCalledTimes(1)
    const body = JSON.parse(String(send.mock.calls[0]![1]!.body)) as { to: string[]; text: string }
    expect(body.to).toEqual(['visitor@example.com'])
    expect(body.text).toContain('Lens: Ember, Frame: Chalk, Strap: Ink')
    expect(body.text).toContain('nothing is shipped')
    expect(await db.prepare('SELECT state, address FROM email_job WHERE order_id = ?').bind(id).first()).toEqual({ state: 'sent', address: null })
  })
  it('sends nothing before payment', async () => {
    await stock()
    await buy(new FakePay(), input([line('brant', ['brant-ink'])], { email: 'visitor@example.com' }))
    const send = vi.fn()
    await sendEmails(ready, Date.now() + 1000, send as unknown as typeof fetch)
    expect(send).not.toHaveBeenCalled()
  })
  it('gives up after five tries and removes the address', async () => {
    const id = await paid()
    let now = Date.now() + 1000
    for (let i = 0; i < 6; i++, now += 13 * 3_600_000) await sendEmails(ready, now, (async () => new Response('', { status: 500 })) as typeof fetch)
    expect(await db.prepare('SELECT state, address, tries FROM email_job WHERE order_id = ?').bind(id).first()).toEqual({ state: 'failed', address: null, tries: 5 })
  })
  it('stops at the daily limit', async () => {
    await paid()
    await db.batch(Array.from({ length: 50 }, (_, i) => db.prepare(`INSERT INTO orders SELECT ?1, ?1, ?1, 'x', ?1, 'new', currency, subtotal, discount, delivery, tax, taxes, total,
      session_expires_at, mode, postal_area, language, NULL, NULL, NULL, created_at, NULL, hold_until, NULL, 0, delete_after FROM orders LIMIT 1`).bind(`m${i}`)))
    await db.batch(Array.from({ length: 50 }, (_, i) => db.prepare("INSERT INTO email_job VALUES (?, NULL, 'en', 'sent', 1, 0, ?, 9e15)".replace('9e15', '9000000000000')).bind(`m${i}`, Date.now())))
    const send = vi.fn()
    await sendEmails(ready, Date.now() + 1000, send as unknown as typeof fetch)
    expect(send).not.toHaveBeenCalled()
  })
  it('is written in French with every part', async () => {
    const id = await paid('fr')
    const mail = writeEmail((await orderById(db, id))!, await linesOf(db, id), 'https://shop.test/x?a=1&b="2"')
    expect(mail.text).toContain('Écran : Braise, Monture : Craie, Sangle : Encre')
    expect(mail.html).toContain('a=1&#38;b=&#34;2&#34;')
  })
})

describe('AI guide (A24)', () => {
  const ready = { ...env, ANTHROPIC_API_KEY: 'fake' } as Env
  const question = { question: 'Which goggles fit over glasses?', earlier: [], language: 'en' as const }
  const client = (answer: object | string, stop = 'end_turn') => (() => ({ messages: { create: async () => ({
    stop_reason: stop, usage: { input_tokens: 1000, output_tokens: 200 },
    content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }],
  }) } })) as unknown as NonNullable<Parameters<typeof askGuide>[3]>
  const good = { answer: 'Fulmar has room for most glasses.', products: ['fulmar'], person: false }

  it('answers and books the real cost', async () => {
    expect(await askGuide(ready, question, 0, client(good))).toEqual(good)
    expect(await db.prepare('SELECT reserved, spent, answers FROM guide_spend').first()).toEqual({ reserved: 0, spent: 8000, answers: 1 })
    expect(costOf({ input_tokens: 1000, output_tokens: 200 })).toBe(8000)
  })
  it('asks nothing when the month is used up, also with many at once', async () => {
    await db.prepare("INSERT INTO guide_spend VALUES ('1970-01', 0, 4900000, 0)").run()
    const create = vi.fn(client(good))
    const all = await Promise.all(Array.from({ length: 10 }, () => askGuide(ready, question, 0, create)))
    expect(all.filter(Boolean).length).toBeGreaterThan(0)
    const { spent } = (await db.prepare("SELECT spent FROM guide_spend WHERE period = '1970-01'").first<{ spent: number }>())!
    expect(spent).toBeLessThanOrEqual(5_000_000)
    await db.prepare("UPDATE guide_spend SET spent = 4990000 WHERE period = '1970-01'").run()
    create.mockClear()
    expect(await askGuide(ready, question, 0, create)).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })
  it('stops for the day before one visitor can use up the month', async () => {
    await db.prepare("INSERT INTO guide_spend VALUES ('1970-01-01', 0, 450000, 0)").run()
    expect(await askGuide(ready, question, 0, client(good))).toBeNull()
    expect(await db.prepare("SELECT reserved FROM guide_spend WHERE period = '1970-01'").first('reserved')).toBe(0)
    expect(await askGuide(ready, question, 86_400_000, client(good))).toEqual(good)
  })
  it.each([
    ['an unknown product', { ...good, products: ['raven'] }, 'end_turn'],
    ['a refusal', good, 'refusal'],
    ['a cut answer', '{"answer": "Ful', 'max_tokens'],
    ['text that is no JSON', 'hello', 'end_turn'],
  ])('never shows %s', async (_, answer, stop) => {
    expect(await askGuide(ready, question, 0, client(answer, stop))).toBeNull()
    expect(await db.prepare('SELECT spent FROM guide_spend').first('spent')).toBe(8000)
  })
  it('is off without a key', async () => {
    const r = await createApp().request('/api/guide', post(question), env)
    expect([r.status, await r.json()]).toEqual([503, { error: 'guide-off' }])
  })
  it('replaces every answer about UV, safety or standards by one honest text', async () => {
    for (const said of ['No worries, these lenses block all UV.', 'These lenses protect your eyes from the sun.', 'The Fulmar meets ANSI Z87.1.', 'Vos yeux sont protégés contre les UV.',
      'It offers full UV protection.', 'Ces lunettes sont certifiées.', 'Rien à craindre : elles bloquent les UV.', 'They are safe for driving.', 'Elles sont sûres au volant.', 'UV400 lenses.',
      'Yes, all our lenses were lab tested.', 'Oui, nos verres ont été testés en laboratoire.', 'The Dawn lens helps prevent snow blindness.', 'It prevents eye damage.',
      'Legal and approved for driving.', 'Conforme et approuvé pour la conduite.', 'It is shatterproof and impact resistant.', 'Elle réduit la fatigue des yeux.', 'It meets the Canadian standard.',
      'They keep harmful rays out.', 'Conforme à la norme EN 1836.', 'La sécurité est garantie.', 'It has the CE mark.']) {
      expect(touchesSafety(said), said).toBe(true)
      expect((await askGuide(ready, { ...question, question: 'Do these block UV?', language: 'fr' }, 0, client({ ...good, answer: said })))!.answer, said).toBe(UNTESTED.fr)
    }
  })
  it('takes only the side remark out of an answer about something else', () => {
    const help = 'For bright sun, choose Fulmar with the Ember lens, category 3, from $169.00 before tax. Merlin in Ink is narrower, at 158 mm.'
    const asked = 'I ski in bright sun, what do you have?'
    expect(honest(asked, `${help} It blocks all UV.`, 'en')).toBe(`${help} ${UNTESTED_NOTE.en}`)
    expect(honest(asked, `They protect your eyes. ${help}`, 'en')).toBe(`${help} ${UNTESTED_NOTE.en}`)
    expect(honest(asked, help, 'en')).toBe(help)
    // Too little is left, or the question was about safety: only the fixed text.
    expect(honest(asked, 'Yes, sure. They block all UV.', 'en')).toBe(UNTESTED.en)
    expect(honest('Are they safe?', `${help} They are safe.`, 'en')).toBe(UNTESTED.en)
  })
  it('leaves other answers as they are', () => {
    for (const said of ['Brant existe en 145 mm de large.', 'Un énorme choix de sangles.', 'La sangle ocre s’harmonise avec le cadre.', 'Our standard price is $169.', 'Vos données sont protégées.',
      'It is a test payment: use the test card, no money is taken.', 'C’est un paiement d’essai.', 'Fulmar has room for most glasses.', 'I am not sure, but a person can help you.', 'Bien sûr, la livraison coûte 7 $ sur l’île de Montréal.', 'The Dawn lens suits flat light.',
      'For your data, see data protection on the privacy page.', 'Pour vos données, voyez la page sur la protection des renseignements personnels.', 'Regardez aussi Merlin, à 145 $.'])
      expect(touchesSafety(said), said).toBe(false)
  })
})

it('counts 3D failures by known reasons only', async () => {
  const app = createApp()
  expect((await app.request('/api/count/no-webgl', post({}), env)).status).toBe(204)
  expect((await app.request('/api/count/anything', post({}), env)).status).toBe(404)
  expect(await db.prepare("SELECT value FROM counter WHERE name = '3d-no-webgl'").first('value')).toBe(1)
})
