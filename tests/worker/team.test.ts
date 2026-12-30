import { describe, expect, it } from 'vitest'
import { STANDARD_RULES } from '../../shared/live'
import { orderById, settle } from '../../worker/src/orders'
import type { Env } from '../../worker/src/env'
import { runJob } from '../../worker/src/timer'
import { buy, CONTACT, db, env, FakePay, input, left, line, state, stock } from './help'
import { client, letters, person, PROOF } from './people'

const OWNER_PATHS = ['/rules', '/codes', '/people', '/activity', '/reports', '/reports/orders.csv', '/products']
const TEAM_PATHS = ['/today', '/orders', '/returns', '/stock', '/messages', '/reviews', '/customers']

async function paidOrder(pay: FakePay, more: Parameters<typeof input>[1] = {}, lines = [line('brant', ['brant-ink'])]) {
  const { id, token } = await buy(pay, input(lines, more))
  await settle(db, (await orderById(db, id))!, pay.payFor(id), Date.now())
  return { id, token, key: { authorization: `Bearer ${token}` } }
}
const DELIVERY = { mode: 'delivery' as const, postal: 'H2X 1Y4' }

describe('who may do what', () => {
  it('strangers and customers see nothing, staff see their part, owners see all', async () => {
    await stock()
    const [stranger, customer, staff, owner] = [client(), await person('customer'), await person('staff'), await person('owner')]
    for (const p of [...TEAM_PATHS, ...OWNER_PATHS]) {
      expect((await stranger.send(`/api/team${p}`)).status, p).toBe(401)
      expect((await customer.send(`/api/team${p}`)).status, p).toBe(401)
      expect((await staff.send(`/api/team${p}`)).status, p).toBe(OWNER_PATHS.includes(p) ? 403 : 200)
      expect((await owner.send(`/api/team${p}`)).status, p).toBe(200)
    }
    for (const [path, body] of [['/rules', {}], ['/codes', {}], ['/people', {}], [`/people/${owner.id}`, { step: 'off' }], ['/products', {}], ['/photos/x/800', {}], [`/customers/${customer.id}/erase`, {}]] as const) {
      expect((await staff.post(`/api/team${path}`, body)).status, path).toBe(403)
    }
    expect((await staff.get('/api/team/today')).sales).toBeUndefined()
    expect((await owner.get('/api/team/today')).sales.days).toHaveLength(30)
  })
  it('the warning about a missing email service is gone once the service is there', async () => {
    const owner = await person('owner')
    await db.batch([['emails-wait-no-email-service', 'emails'], ['emails-full', '2026-12-31']].map(([k, d]) => db.prepare('INSERT INTO notice (kind, detail, created_at) VALUES (?, ?, 1)').bind(k, d)))
    const kinds = async (c: typeof owner) => ((await c.get('/api/team/today')).notices as { kind: string }[]).map((n) => n.kind).sort()
    expect(await kinds(owner)).toEqual(['emails-full'])
    const without = client(undefined, { RESEND_API_KEY: undefined })
    without.cookie = owner.cookie
    expect(await kinds(without as typeof owner)).toEqual(['emails-full', 'emails-wait-no-email-service'])
  })
  it('the team has its own limit of requests, apart from the visitors, and not a small one', async () => {
    await person('staff')
    const enter = async (more: Partial<Env>) => { const c = client(undefined, more); await c.post('/api/account/sign-in', { email: 'staff@example.com', proof: PROOF }); return c }
    const [full, free] = [{ limit: async () => ({ success: false }) }, { limit: async () => ({ success: true }) }]
    expect((await (await enter({ LIMIT_READ: full, LIMIT_TEAM: free })).send('/api/team/today')).status).toBe(200)
    expect((await (await enter({ LIMIT_READ: free, LIMIT_TEAM: full })).send('/api/team/today')).status).toBe(429)
  })
  it('someone who is switched off is out at once, and the last owner cannot be', async () => {
    const [owner, staff] = [await person('owner'), await person('staff')]
    expect((await owner.post(`/api/team/people/${staff.id}`, { step: 'off' })).status).toBe(200)
    expect((await staff.send('/api/team/today')).status).toBe(401)
    expect((await client().post('/api/account/sign-in', { email: 'staff@example.com', proof: PROOF })).status).toBe(401)
    expect((await owner.post(`/api/team/people/${owner.id}`, { step: 'staff' })).status).toBe(409)
    await expect(db.prepare("UPDATE account SET role = 'staff' WHERE id = ?").bind(owner.id).run()).rejects.toThrow(/last owner/)
    expect((await owner.post('/api/account/delete', { proof: PROOF })).status).toBe(409)
  })
  it('an invited person chooses the password from the email', async () => {
    const owner = await person('owner')
    expect(await (await owner.post('/api/team/people', { email: 'New@example.com', name: 'Nia', role: 'staff' })).json()).toEqual({ ok: true, link: null })
    const [mail] = await letters()
    expect(mail!.to).toEqual(['new@example.com'])
    const nia = client()
    expect((await nia.post('/api/account/new-password', { token: /#([0-9a-f]{64})/.exec(mail!.text)![1], proof: PROOF })).status).toBe(200)
    expect((await nia.send('/api/team/today')).status).toBe(200)
    expect((await owner.post('/api/team/people', { email: 'new@example.com', name: 'X', role: 'owner' })).status).toBe(409)
  })
  it('two steps for the whole team: only after the owner has it, then nobody works without', async () => {
    const [owner, staff] = [await person('owner'), await person('staff')]
    const rules = { ...STANDARD_RULES, twoStepForTeam: true }
    expect((await owner.post('/api/team/rules', { rules, version: 0, what: 'two step' })).status).toBe(409)
    await db.prepare('UPDATE account SET totp_on = 1 WHERE id = ?').bind(owner.id).run()
    expect((await owner.post('/api/team/rules', { rules, version: 0, what: 'two step' })).status).toBe(200)
    expect(await (await staff.send('/api/team/today')).json()).toEqual({ error: 'two-step-needed' })
    expect((await staff.send('/api/account')).status).toBe(200)
  })
})

describe('an order on its way through the shop', () => {
  it('pickup: prepare, tell the customer, hand over', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id } = await paidOrder(pay)
    await letters()
    const step = (name: string, body = {}) => staff.post(`/api/team/orders/${id}/${name}`, body)
    expect((await step('finish')).status).toBe(409)
    expect((await step('prepare')).status).toBe(200)
    expect((await step('prepare')).status).toBe(409)
    expect((await step('send', { carrier: 'UPS', tracking: '1' })).status).toBe(409)
    expect((await letters())[0]!.subject).toMatch(/is ready$/)
    expect((await step('finish')).status).toBe(200)
    expect(await state(id)).toBe('closed')
    expect((await staff.get(`/api/team/orders/${id}`)).history.map((h: { action: string }) => h.action)).toEqual(['order-prepared', 'order-closed'])
  })
  it('delivery: shows the address, sends with a tracking number, and cannot be cancelled afterwards', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id, key } = await paidOrder(pay, DELIVERY)
    expect((await staff.get(`/api/team/orders/${id}`)).order).toMatchObject({ name: 'Ada Test', street: '1 Test Street', postal: 'H2X 1Y4' })
    const step = (name: string, body = {}) => staff.post(`/api/team/orders/${id}/${name}`, body)
    await step('prepare')
    expect((await step('finish')).status).toBe(409)
    expect((await step('send', { carrier: 'Canada Post', tracking: 'CA123' })).status).toBe(200)
    expect(await client(pay).send(`/api/orders/${id}`, { headers: key }).then((r) => r.json())).toMatchObject({ carrier: 'Canada Post', tracking: 'CA123', canCancel: false })
    expect((await step('cancel')).status).toBe(409)
    expect((await letters()).map((m) => m.text).join()).toContain('Canada Post, CA123')
    expect((await step('finish')).status).toBe(200)
  })
  it('the customer cancels until it is prepared: stock and money come back once', async () => {
    await stock({ 'brant-ink': 3 })
    const pay = new FakePay()
    const { id, key } = await paidOrder(pay)
    const go = () => client(pay).post(`/api/orders/${id}/cancel`, {}, key)
    const results = await Promise.all([go(), go(), go()])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])
    expect([...pay.refunds.values()]).toEqual([14832])
    expect(await left('brant-ink')).toBe(3)
    const next = await paidOrder(pay)
    const staff = await person('staff', undefined, pay)
    await staff.post(`/api/team/orders/${next.id}/prepare`, {})
    expect((await client(pay).post(`/api/orders/${next.id}/cancel`, {}, next.key)).status).toBe(409)
  })
  it('never pays back more than was paid, also with many clicks at once', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id } = await paidOrder(pay)
    const give = (amount: number) => staff.post(`/api/team/orders/${id}/refund`, { request: crypto.randomUUID(), amount, reason: 'sorry' })
    expect((await give(14833)).status).toBe(409)
    const results = await Promise.all([give(9000), give(9000), give(9000)])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])
    expect((await staff.get(`/api/team/orders/${id}`)).left).toBe(14832 - 9000)
    await staff.post(`/api/team/orders/${id}/cancel`, {})
    expect([...pay.refunds.values()].reduce((a, b) => a + b, 0)).toBe(14832)
  })
  it('a refund without an answer from Stripe is asked again under the same number', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id } = await paidOrder(pay)
    pay.fail = 'lost-answer'
    expect((await staff.post(`/api/team/orders/${id}/refund`, { request: crypto.randomUUID(), amount: 500, reason: 'x' })).status).toBe(200)
    expect(await db.prepare('SELECT state FROM refund').first('state')).toBe('asked')
    pay.fail = 'none'
    await runJob('settle', env, pay, Date.now())
    expect(await db.prepare('SELECT state FROM refund').first('state')).toBe('done')
    expect(pay.refunds.size).toBe(1)
  })
  it('a refund that Stripe refuses is shown as failed and can be tried again', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id } = await paidOrder(pay)
    pay.fail = 'refused'
    await staff.post(`/api/team/orders/${id}/refund`, { request: crypto.randomUUID(), amount: 14832, reason: 'x' })
    expect((await staff.get('/api/team/today')).notices[0].kind).toBe('refund-failed')
    pay.fail = 'none'
    expect((await staff.post(`/api/team/orders/${id}/refund`, { request: crypto.randomUUID(), amount: 14832, reason: 'x' })).status).toBe(200)
  })
  it('the owner can keep refunds to themself', async () => {
    await stock()
    const pay = new FakePay()
    const [owner, staff] = [await person('owner', undefined, pay), await person('staff', undefined, pay)]
    await owner.post('/api/team/rules', { rules: { ...STANDARD_RULES, staffRefunds: false }, version: 0, what: 'refunds' })
    const { id } = await paidOrder(pay)
    for (const [step, body] of [['refund', { request: crypto.randomUUID(), amount: 1, reason: 'x' }], ['cancel', {}]] as const) expect((await staff.post(`/api/team/orders/${id}/${step}`, body)).status).toBe(403)
    expect((await owner.post(`/api/team/orders/${id}/refund`, { request: crypto.randomUUID(), amount: 1, reason: 'x' })).status).toBe(200)
  })
  it('corrects an address inside the same area only', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id } = await paidOrder(pay, DELIVERY)
    const change = (postal: string) => staff.post(`/api/team/orders/${id}/address`, { ...CONTACT, street: '9 Right Street', postal })
    expect((await change('G1R 4P5')).status).toBe(400)
    expect((await change('H2X 2B2')).status).toBe(200)
    expect((await orderById(db, id))!.street).toBe('9 Right Street')
  })
})

describe('sending something back', () => {
  const closed = async (pay: FakePay, lines = [line('brant', ['brant-ink'], 2), line('fulmar', ['fulmar-lens-ember', 'fulmar-frame-chalk', 'fulmar-strap-ink'])]) => {
    const staff = await person('staff', undefined, pay)
    const o = await paidOrder(pay, DELIVERY, lines)
    await staff.post(`/api/team/orders/${o.id}/prepare`, {})
    await staff.post(`/api/team/orders/${o.id}/send`, { carrier: 'UPS', tracking: '' })
    const ask = (lines: object[], more = {}) => client(pay).post(`/api/orders/${o.id}/return`, { lines, reason: 'size', note: 'too wide', ...more }, o.key)
    return { ...o, staff, ask }
  }
  it('from the request to the shelf and the refund', async () => {
    await stock({ 'fulmar-frame-chalk': 5, 'brant-ink': 5 })
    const pay = new FakePay()
    const { id, staff, ask, key } = await closed(pay)
    expect((await ask([{ line: 1, qty: 1 }])).status).toBe(409) // not handed over yet
    await staff.post(`/api/team/orders/${id}/finish`, {})
    expect((await ask([{ line: 1, qty: 3 }])).status).toBe(409)
    expect((await ask([{ line: 7, qty: 1 }])).status).toBe(409)
    expect((await ask([{ line: 1, qty: 1 }, { line: 2, qty: 1 }])).status).toBe(200)
    expect((await ask([{ line: 1, qty: 1 }])).status).toBe(409) // one at a time
    const [r] = (await staff.get('/api/team/returns')).returns
    const answer = (step: string, restock = true) => staff.post(`/api/team/returns/${r.id}`, { step, answer: 'Fine', restock })
    expect((await answer('received')).status).toBe(409)
    expect((await answer('accept')).status).toBe(200)
    const results = await Promise.all([answer('received'), answer('received')])
    expect(results.map((x) => x.status).sort()).toEqual([200, 409])
    expect([await left('brant-ink'), await left('fulmar-frame-chalk')]).toEqual([4, 5])
    // 2 Brant 129.00 are 239.00 with the offer. One of them and the goggle: (129 + 169) x 408 / 427, plus tax 14.975%
    const { returns, left: rest } = await staff.get(`/api/team/orders/${id}`)
    const goods = 29800 * (42700 - 1900) / 42700
    expect(Math.abs(returns[0].value - goods * 1.14975)).toBeLessThan(2)
    expect(rest).toBe((await orderById(db, id))!.total)
    expect((await ask([{ line: 1, qty: 2 }])).status).toBe(409) // only one is left to send back
    const view = async () => ((await (await client(pay).send(`/api/orders/${id}`, { headers: key })).json()) as { lines: { line: number; canReturn: number }[] }).lines.map((l) => [l.line, l.canReturn])
    expect(await view()).toEqual([[1, 1], [2, 0]])
    // A refused return does not count: the piece is still with the customer.
    expect((await ask([{ line: 1, qty: 1 }])).status).toBe(200)
    const second = (await staff.get('/api/team/returns')).returns.find((x: { id: string }) => x.id !== r.id)
    expect((await staff.post(`/api/team/returns/${second.id}`, { step: 'refuse', answer: 'No', restock: false })).status).toBe(200)
    expect(await view()).toEqual([[1, 1], [2, 0]])
  })
  it('ends after the days the owner chose', async () => {
    await stock()
    const pay = new FakePay()
    const { id, staff, ask } = await closed(pay)
    await staff.post(`/api/team/orders/${id}/finish`, {})
    await db.prepare('UPDATE orders SET closed_at = closed_at - ? WHERE id = ?').bind(15 * 86_400_000, id).run()
    expect((await ask([{ line: 1, qty: 1 }])).status).toBe(409)
  })
})

describe('stock by hand', () => {
  it('counts changes, never below zero, and writes down who and why', async () => {
    await stock({ 'tern-gold': 2 })
    const staff = await person('staff')
    const change = (delta: number) => staff.post('/api/team/stock', { request: crypto.randomUUID(), sku: 'tern-gold', delta, reason: 'delivery' })
    expect((await change(-3)).status).toBe(409)
    await Promise.all([change(5), change(-1), change(10)])
    expect(await left('tern-gold')).toBe(16)
    expect((await staff.get('/api/team/stock')).changes).toHaveLength(3)
    expect((await staff.post('/api/team/stock', { request: crypto.randomUUID(), sku: 'nothing', delta: 1, reason: 'delivery' })).status).toBe(404)
  })
  it('tells people who waited, once', async () => {
    await stock({ 'plover-sage': 0 })
    const ask = (sku: string) => client().post('/api/alerts', { sku, email: 'w@example.com', language: 'en' })
    await ask('plover-sage'); await ask('plover-sage'); await ask('brant-ink')
    const staff = await person('staff')
    expect((await staff.get('/api/team/stock')).parts.find((p: { sku: string }) => p.sku === 'plover-sage').waiting).toBe(1)
    await staff.post('/api/team/stock', { request: crypto.randomUUID(), sku: 'plover-sage', delta: 4, reason: 'delivery' })
    expect(await letters()).toMatchObject([{ to: ['w@example.com'], subject: 'Plover (Sage, brown fade) is back' }])
    expect(await letters()).toEqual([])
  })
})

describe('the owner changes the shop', () => {
  const save = (c: Awaited<ReturnType<typeof person>>, rules: object, version = 0) => c.post('/api/team/rules', { rules: { ...STANDARD_RULES, ...rules }, version, what: 'test' })
  const ask = async (c: ReturnType<typeof client>, extra = {}) => (await c.post('/api/quote', { lines: [line('brant', ['brant-ink'])], mode: 'pickup', postal: null, ...extra })).json<Record<string, unknown>>()
  it('a new price counts everywhere at once, and an old screen is not charged silently', async () => {
    await stock()
    const pay = new FakePay()
    const owner = await person('owner', undefined, pay)
    expect((await save(owner, { prices: { brant: 9900 } })).status).toBe(200)
    expect((await ask(client())).subtotal).toBe(9900)
    expect((await client().get('/api/shop')).rules.prices).toEqual({ brant: 9900 })
    const body = { attempt: crypto.randomUUID(), lines: [line('brant', ['brant-ink'])], mode: 'pickup', postal: null, contact: CONTACT, code: null, language: 'en' }
    expect((await client(pay).post('/api/checkout', { ...body, seen: 14832 })).status).toBe(409)
    expect((await client(pay).post('/api/checkout', { ...body, seen: 11383 })).status).toBe(200)
    // Private settings stay inside.
    expect((await client().get('/api/shop')).rules.staffRefunds).toBeUndefined()
  })
  it('two owners cannot undo each other without noticing', async () => {
    const owner = await person('owner')
    expect((await save(owner, { returnDays: 10 })).status).toBe(200)
    expect((await save(owner, { returnDays: 20 }, 0)).status).toBe(409)
    expect((await save(owner, { returnDays: 20 }, 1)).status).toBe(200)
  })
  it('refuses nonsense: a price of zero, an unknown product, a missing area', async () => {
    const owner = await person('owner')
    for (const bad of [{ prices: { brant: 0 } }, { prices: { raven: 5000 } }, { delivery: { fees: { montreal: 1 }, freeFrom: 0 } }, { surprise: true }, { offer: { on: true, price: 1.5 } }]) expect((await save(owner, bad)).status, JSON.stringify(bad)).toBe(400)
  })
  it('a hidden product cannot be bought, but old orders still name it; a pause stops orders', async () => {
    await stock()
    const pay = new FakePay()
    const owner = await person('owner', undefined, pay)
    const { id } = await paidOrder(pay)
    await save(owner, { hidden: ['brant'] })
    expect(await ask(client())).toEqual({ error: 'line' })
    expect((await owner.get(`/api/team/orders/${id}`)).lines[0].product).toBe('brant')
    await save(owner, { open: false }, 1)
    const r = await client(pay).post('/api/checkout', { attempt: crypto.randomUUID(), lines: [line('wren', ['wren-gold'])], mode: 'pickup', postal: null, contact: CONTACT, code: null, language: 'en', seen: 1 })
    expect(await r.json()).toEqual({ error: 'paused' })
  })
  it('codes: percent and amount, minimum, end, last use sold once, given back when the order ends', async () => {
    await stock()
    const pay = new FakePay()
    const owner = await person('owner', undefined, pay)
    const make = (code: object) => owner.post('/api/team/codes', { code: 'snow10', kind: 'percent', value: 10, min: 0, ends_at: null, max_uses: null, ...code })
    expect((await make({ value: 91 })).status).toBe(400)
    expect((await make({ max_uses: 1 })).status).toBe(200)
    expect((await make({})).status).toBe(409)
    await make({ code: 'BIG', kind: 'amount', value: 50000 })
    await make({ code: 'MIN', min: 20000 })
    await make({ code: 'OLD', ends_at: 1 })
    expect(await ask(client(), { code: ' snow 10' })).toMatchObject({ code: 'SNOW10', codeDiscount: 1290, total: 13349 })
    expect(await ask(client(), { code: 'BIG' })).toMatchObject({ codeDiscount: 12800, total: 115 })
    expect(await ask(client(), { code: 'MIN' })).toMatchObject({ code: null, codeProblem: 'minimum', codeMin: 20000, discount: 0 })
    expect(await ask(client(), { code: 'OLD' })).toMatchObject({ codeProblem: 'over' })
    expect(await ask(client(), { code: 'NOPE' })).toMatchObject({ codeProblem: 'unknown' })
    const order = () => client(pay).post('/api/checkout', { attempt: crypto.randomUUID(), lines: [line('brant', ['brant-ink'])], mode: 'pickup', postal: null, contact: CONTACT, code: 'SNOW10', language: 'en', seen: 13349 })
    const results = await Promise.all([order(), order(), order()])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])
    const { id } = await results.find((r) => r.status === 200)!.json<{ id: string }>()
    expect(await ask(client(), { code: 'SNOW10' })).toMatchObject({ codeProblem: 'used-up' })
    await settle(db, (await orderById(db, id))!, { ...pay.sessions.get(`cs_test_${id}`)!, status: 'expired', paid: false }, Date.now())
    expect(await ask(client(), { code: 'SNOW10' })).toMatchObject({ code: 'SNOW10' })
  })
  it('adds an own product with photos, sells it, and keeps it while orders name it', async () => {
    await stock()
    const pay = new FakePay()
    const owner = await person('owner', undefined, pay)
    const photo = crypto.randomUUID()
    const put = (bytes: number[], width = 800) => owner.send(`/api/team/photos/${photo}/${width}`, { method: 'POST', body: new Uint8Array(bytes) })
    expect((await put([...new TextEncoder().encode('<script>alert(1)</script>')])).status).toBe(400)
    const webp = [...new TextEncoder().encode('RIFF0000WEBPxxxx')]
    expect((await put(webp)).status).toBe(200)
    expect((await put(webp, 1400)).status).toBe(200)
    const words = { name: 'Heron', kind: 'Snow goggles', line: 'Light.', about: 'A light goggle.' }
    const product = { id: 'x-heron', type: 'goggles', shown: true, price: 11000, overGlasses: true, uses: ['snow'], names: { en: words, fr: words }, size: { frameWidth: 165, lensWidth: 150, lensHeight: 80, bridge: 0, temple: 0 },
      choices: [{ sku: 'x-heron-red', name: { en: 'Red', fr: 'Rouge' }, lens: 'ember', colour: '#aa2200', photos: [photo] }] }
    const send = (p: object, isNew = true) => owner.post('/api/team/products', { product: p, isNew, stock: { 'x-heron-red': 2 } })
    expect((await send({ ...product, choices: [{ ...product.choices[0], photos: [crypto.randomUUID()] }] })).status).toBe(400)
    expect((await send(product)).status).toBe(200)
    expect((await send(product)).status).toBe(409)
    const shop = await client().get('/api/shop')
    expect(shop.own[0].id).toBe('x-heron')
    expect(shop.stock['x-heron-red']).toBe(2)
    const picture = await client().send(`/api/photo/${photo}/800`)
    expect(picture.headers.get('content-type')).toBe('image/webp')
    const { id } = await paidOrder(pay, {}, [line('x-heron', ['x-heron-red'])])
    expect((await orderById(db, id))!.subtotal).toBe(11000)
    expect((await letters())[0]!.text).toContain('1 × Heron (Red)')
    expect((await owner.post('/api/team/products/x-heron/delete', {})).status).toBe(409)
    expect((await send({ ...product, shown: false }, false)).status).toBe(200)
    expect((await client().get('/api/shop')).own).toEqual([])
  })
  it('exports orders without letting a customer run a formula in the spreadsheet', async () => {
    await stock()
    const pay = new FakePay()
    const owner = await person('owner', undefined, pay)
    const { id } = await paidOrder(pay)
    await db.prepare("UPDATE orders SET payment_id = '=HYPERLINK(1)' WHERE id = ?").bind(id).run()
    const text = await (await owner.send('/api/team/reports/orders.csv')).text()
    expect(text).toContain('"\'=HYPERLINK(1)"')
    expect(text).toContain('"148.32"')
    expect(text).not.toContain('ada@example.com')
  })
})

describe('messages, reviews, customers', () => {
  it('a guest writes, the team answers, the guest reads it with the secret link', async () => {
    const guest = client()
    const write = (more = {}) => guest.post('/api/messages', { name: 'Gil', email: 'gil@example.com', topic: 'product', order: null, text: 'Is Brant wide?', language: 'en', website: '', ...more })
    const { id, key } = await (await write()).json<{ id: string; key: string }>()
    await write({ website: 'http://spam' })
    const staff = await person('staff')
    expect((await staff.get('/api/team/messages')).threads).toHaveLength(1)
    await letters()
    await staff.post(`/api/team/messages/${id}`, { text: 'It is 144 mm wide.' })
    expect((await letters())[0]!.text).toContain(`messages#id=${id}&key=${key}`)
    expect((await guest.send(`/api/messages/${id}`, { headers: { authorization: `Bearer ${'0'.repeat(64)}` } })).status).toBe(404)
    const seen = await (await guest.send(`/api/messages/${id}`, { headers: { authorization: `Bearer ${key}` } })).json<{ messages: { team: boolean; text: string }[] }>()
    expect(seen.messages.map((m) => m.text)).toEqual(['Is Brant wide?', 'It is 144 mm wide.'])
    expect(JSON.stringify(seen)).not.toContain('Sam')
    await guest.post(`/api/messages/${id}`, { text: 'Thanks!' }, { authorization: `Bearer ${key}` })
    expect((await staff.get('/api/team/today')).messages).toBe(1)
  })
  it('a review needs a finished order with that product, once, and waits for the team', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id, key } = await paidOrder(pay)
    const write = (product = 'brant') => client(pay).post(`/api/orders/${id}/review`, { product, stars: 5, name: 'Ada', text: 'Nice frame' }, key)
    expect((await write()).status).toBe(409)
    await staff.post(`/api/team/orders/${id}/prepare`, {})
    await staff.post(`/api/team/orders/${id}/finish`, {})
    expect((await write('wren')).status).toBe(409)
    expect((await write()).status).toBe(200)
    expect((await write()).status).toBe(409)
    expect((await client().get('/api/reviews/brant')).count).toBe(0)
    const [r] = (await staff.get('/api/team/reviews')).reviews
    await staff.post(`/api/team/reviews/${r.id}`, { state: 'shown', answer: 'Thank you' })
    expect(await client().get('/api/reviews/brant')).toMatchObject({ count: 1, average: 5, reviews: [{ name: 'Ada', answer: 'Thank you' }] })
  })
  it('the owner erases a customer, but not while an order is open', async () => {
    await stock()
    const pay = new FakePay()
    const [owner, customer] = [await person('owner', undefined, pay), await person('customer', undefined, pay)]
    const { id } = await paidOrder(pay, { account: customer.id })
    const erase = () => owner.post(`/api/team/customers/${customer.id}/erase`, {})
    expect((await erase()).status).toBe(409)
    await owner.post(`/api/team/orders/${id}/prepare`, {})
    await owner.post(`/api/team/orders/${id}/finish`, {})
    expect((await erase()).status).toBe(200)
    expect(await orderById(db, id)).toMatchObject({ name: null, email: null, account_id: null, state: 'closed' })
    expect((await customer.get('/api/account')).me).toBeNull()
  })
  it('staff cannot open a customer account with a password link, and cannot touch the team through the customer pages', async () => {
    const [owner, staff, customer] = [await person('owner'), await person('staff'), await person('customer')]
    expect(await (await staff.post(`/api/team/customers/${customer.id}/password-link`, {})).json()).toEqual({ ok: true, link: null })
    expect((await staff.post(`/api/team/customers/${owner.id}/password-link`, {})).status).toBe(404)
    expect((await staff.post(`/api/team/customers/${owner.id}/active`, { active: false })).status).toBe(404)
    expect((await owner.send('/api/team/today')).status).toBe(200)
  })
})
