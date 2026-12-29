import { describe, expect, it } from 'vitest'
import { newTicket, openSession, visitorOf, type AccountRow } from '../../worker/src/auth'
import { totpCode } from '../../worker/src/crypto'
import { mail, sendMail } from '../../worker/src/mail'
import { returnUntil, tellWaiting } from '../../worker/src/order-work'
import { orderById, settle, type OrderRow } from '../../worker/src/orders'
import { cleanup } from '../../worker/src/timer'
import { buy, db, env, FakePay, input, left, line, stock } from './help'
import { client, letters, OTHER_PROOF, person, PROOF } from './people'
import type { Env } from '../../worker/src/env'

/** Each test repeats what an independent reviewer did, in two rounds, on 30 Dec 2026 to break the accounts and the panel. */
const DAY = 86_400_000
const count = (table: string, where = '1') => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).first<number>('n')
const linkIn = (text: string) => /#([0-9a-f]{64})/.exec(text)![1]!
const uuid = () => crypto.randomUUID()
async function paid(pay: FakePay, lines = [line('brant', ['brant-ink'])]) {
  const { id, token } = await buy(pay, input(lines))
  await settle(db, (await orderById(db, id))!, pay.payFor(id), Date.now())
  return { id, key: { authorization: `Bearer ${token}` } }
}

describe('nobody gets into an account through a side door', () => {
  it('a link whose email still waited is called off by a new password', async () => {
    const thief = await person('customer', 'v@example.com')
    // The thief knows the password and asks for another address. The email does not go out yet.
    expect((await thief.post('/api/account/email', { proof: PROOF, email: 'thief@example.com' })).status).toBe(200)
    await client().post('/api/account/forgot', { email: 'v@example.com', language: 'en' })
    await db.prepare("UPDATE mail SET next_try_at = next_try_at + 9999999 WHERE kind = 'email'").run()
    const token = linkIn((await letters())[0]!.text)
    expect((await client().post('/api/account/new-password', { token, proof: OTHER_PROOF })).status).toBe(200)
    expect((await letters(Date.now() + DAY)).map((m) => m.to[0])).toEqual(['v@example.com'])
    expect(await count('ticket')).toBe(0)
  })
  it('a waiting reset link does not reach the old mailbox after a change of address', async () => {
    const a = await person('customer', 'old@example.com')
    await db.prepare("INSERT INTO mail (dedupe, kind, address, language, account_id, state, next_try_at, created_at) VALUES ('r', 'reset', 'old@example.com', 'en', ?, 'waiting', 0, ?)").bind(a.id, Date.now()).run()
    await db.prepare("UPDATE account SET email = 'new@example.com' WHERE id = ?").bind(a.id).run()
    expect(await letters()).toEqual([])
    expect(await count('ticket')).toBe(0)
  })
  it('two steps need a proven address, so a stranger cannot shut the real person out', async () => {
    const stranger = client()
    await stranger.post('/api/account/sign-up', { email: 'real@example.com', name: 'Eve', proof: PROOF, language: 'en' })
    expect(await (await stranger.post('/api/account/two-step/start', { proof: PROOF })).json()).toEqual({ error: 'confirm-first' })
    await letters()
    await client().post('/api/account/forgot', { email: 'real@example.com', language: 'en' })
    const real = client()
    expect((await real.post('/api/account/new-password', { token: linkIn((await letters())[0]!.text), proof: OTHER_PROOF })).status).toBe(200)
    expect((await real.get('/api/account')).me).toMatchObject({ confirmed: true })
    expect((await stranger.get('/api/account')).me).toBeNull()
  })
  it('the owner, and only the owner, can turn off the second step of a customer who lost everything', async () => {
    const [owner, staff, a] = [await person('owner'), await person('staff'), await person('customer', 't@example.com')]
    const { secret } = await (await a.post('/api/account/two-step/start', { proof: PROOF })).json<{ secret: string }>()
    await a.post('/api/account/two-step/on', { code: await totpCode(secret, Math.floor(Date.now() / 30_000)) })
    await letters()
    expect((await staff.post(`/api/team/customers/${a.id}/two-step-off`, {})).status).toBe(403)
    expect((await owner.post(`/api/team/customers/${owner.id}/two-step-off`, {})).status).toBe(404)
    expect((await owner.post(`/api/team/customers/${a.id}/two-step-off`, {})).status).toBe(200)
    expect((await a.get('/api/account')).me).toBeNull()
    expect((await letters())[0]).toMatchObject({ to: ['t@example.com'], subject: 'Two-step sign-in was turned off' })
    expect((await client().post('/api/account/sign-in', { email: 't@example.com', proof: PROOF })).status).toBe(200)
  })
  it('a request that overlaps with a new password does nothing', async () => {
    // The thief's request was checked against the old password; the new one is saved before it writes.
    const now = Date.now()
    const old = await person('customer', 'v@example.com')
    const row = (await db.prepare('SELECT * FROM account WHERE id = ?').bind(old.id).first<AccountRow>())!
    await client().post('/api/account/forgot', { email: 'v@example.com', language: 'en' })
    await client().post('/api/account/new-password', { token: linkIn((await letters())[0]!.text), proof: OTHER_PROOF })
    await letters()
    expect(await openSession(env, row, 'x', now)).toBeNull()
    expect((await mail(db, { kind: 'email', to: 'thief@example.com', language: 'en', account: row.id, ifPassword: row.password_hash }, now).run()).meta.changes).toBe(0)
    expect(await count('session')).toBe(1)
  })
  it('the same, many times at once: the address never goes to the thief', async () => {
    for (let i = 0; i < 25; i++) {
      const email = `v${i}@example.com`
      const thief = await person('customer', email)
      const token = await newTicket(env, thief.id, 'reset', Date.now())
      const from = { 'cf-connecting-ip': `203.0.113.${i}` }
      const [reset] = await Promise.all([client().post('/api/account/new-password', { token, proof: OTHER_PROOF }, from), thief.post('/api/account/email', { proof: PROOF, email: `thief${i}@example.com` }, from),
        client().post('/api/account/sign-in', { email, proof: PROOF }, from), thief.post('/api/account/password', { proof: PROOF, next: 'c3'.repeat(32) }, from)])
      // Either the real person won and nothing of the thief is left, or the thief changed the password first and the link was already dead.
      if (reset.status === 200) {
        expect(await count('mail', `kind = 'email' AND account_id = '${thief.id}'`)).toBe(0)
        expect(await count('session', `account_id = '${thief.id}'`)).toBe(1)
        expect((await client().post('/api/account/sign-in', { email, proof: OTHER_PROOF }, from)).status).toBe(200)
      }
    }
  })
  it('an address that changes while a new password is being chosen: the link opens nothing', async () => {
    const a = await person('customer', 'v@example.com')
    const [reset, move] = [await newTicket(env, a.id, 'reset', Date.now()), await newTicket(env, a.id, 'email', Date.now(), 'thief@example.com')]
    const [one, two] = await Promise.all([client().post('/api/account/new-password', { token: reset, proof: OTHER_PROOF }), client().post('/api/account/confirm', { token: move })])
    // Never both: a new password on an account that now belongs to another mailbox.
    expect([one.status, two.status].filter((s) => s === 200).length).toBeLessThan(2)
  })
  it('one visitor can ask for few new passwords a day, so the emails last for the others', async () => {
    const codes = []
    for (let i = 0; i < 7; i++) codes.push((await client().post('/api/account/forgot', { email: `f${i}@example.com`, language: 'en' })).status)
    expect(codes).toEqual([200, 200, 200, 200, 200, 429, 429])
  })
  it('a new password also lifts the lock of the codes', async () => {
    const a = await person('customer', 't@example.com')
    const { secret } = await (await a.post('/api/account/two-step/start', { proof: PROOF })).json<{ secret: string }>()
    const slot = Math.floor(Date.now() / 30_000)
    await a.post('/api/account/two-step/on', { code: await totpCode(secret, slot) })
    const enter = (proof: string, code: string) => client().post('/api/account/sign-in', { email: 't@example.com', proof, code }).then((r) => r.status)
    for (let i = 0; i < 10; i++) await client().post('/api/account/sign-in', { email: 't@example.com', proof: PROOF, code: '000000' }, { 'cf-connecting-ip': `203.0.113.${i}` })
    expect(await enter(PROOF, await totpCode(secret, slot + 1))).toBe(429)
    await client().post('/api/account/new-password', { token: await newTicket(env, a.id, 'reset', Date.now()), proof: OTHER_PROOF })
    expect(await enter(OTHER_PROOF, await totpCode(secret, slot + 1))).toBe(200)
  })
  it('new passwords have their share of the day; an order confirmation still goes out', async () => {
    await stock()
    const now = Date.now()
    await db.batch(Array.from({ length: 25 }, (_, i) => db.prepare("INSERT INTO mail (dedupe, kind, language, state, next_try_at, sent_at, created_at) VALUES (?, 'reset', 'en', 'sent', 0, ?, ?)").bind(`r${i}`, now, now)))
    await person('customer', 'other@example.com')
    await client().post('/api/account/forgot', { email: 'other@example.com', language: 'en' })
    await paid(new FakePay())
    expect((await letters()).map((m) => m.subject)).toEqual([expect.stringMatching(/^Your Solvane test order/)])
  })
  it('codes of the second step: ten tries for an account, from however many computers', async () => {
    const a = await person('customer', 't@example.com')
    const { secret } = await (await a.post('/api/account/two-step/start', { proof: PROOF })).json<{ secret: string }>()
    await a.post('/api/account/two-step/on', { code: await totpCode(secret, Math.floor(Date.now() / 30_000)) })
    const codes = []
    for (let i = 0; i < 12; i++) codes.push((await client().post('/api/account/sign-in', { email: 't@example.com', proof: PROOF, code: '000000' }, { 'cf-connecting-ip': `203.0.113.${i}` })).status)
    expect(codes).toEqual([...Array(10).fill(401), 429, 429])
  })
  it('wrong tries lock the visitor who made them, not the real person somewhere else', async () => {
    await person('owner')
    const from = (ip: string, proof: string) => client().post('/api/account/sign-in', { email: 'owner@example.com', proof }, { 'cf-connecting-ip': ip })
    for (let i = 0; i < 12; i++) await from('203.0.113.9', OTHER_PROOF)
    expect((await from('203.0.113.9', PROOF)).status).toBe(429)
    expect((await from('198.51.100.7', PROOF)).status).toBe(200)
  })
  it('many computers together are stopped too', async () => {
    await person('owner')
    const from = (ip: string, proof: string) => client().post('/api/account/sign-in', { email: 'owner@example.com', proof }, { 'cf-connecting-ip': ip })
    for (let ip = 1; ip <= 10; ip++) await Promise.all(Array.from({ length: 10 }, () => from(`203.0.113.${ip}`, OTHER_PROOF)))
    expect((await from('198.51.100.7', OTHER_PROOF)).status).toBe(429)
  })
  it('two hundred guesses at the same moment are still ten tries', async () => {
    await person('customer', 'g@example.com')
    const c = client()
    const all = await Promise.all(Array.from({ length: 200 }, () => c.post('/api/account/sign-in', { email: 'g@example.com', proof: OTHER_PROOF }).then((r) => r.status)))
    expect(all.filter((s) => s === 401)).toHaveLength(10)
  })
  it('one home counts as one visitor, however its address is written', () => {
    expect(visitorOf('203.0.113.9')).toBe('203.0.113.9')
    for (const ip of ['2001:db8:1:2:3:4:5:6', '2001:0db8:0001:0009::9', '2001:DB8:1::']) expect(visitorOf(ip)).toBe('2001:db8:1')
    expect(visitorOf('2001:db8::1')).toBe('2001:db8:0')
    expect(visitorOf('2001:db8:2::1')).not.toBe(visitorOf('2001:db8:1::1'))
  })
})

describe('strangers cannot use up the emails', () => {
  it('sign-ups are limited for each visitor and day', async () => {
    const codes = []
    for (let i = 0; i < 17; i++) codes.push((await client().post('/api/account/sign-up', { email: `s${i}@example.com`, name: 'S', proof: PROOF, language: 'en' })).status)
    expect(codes).toEqual([...Array(15).fill(200), 429, 429])
  })
  it('emails that anyone can cause have their own share; orders and new passwords still go out', async () => {
    const now = Date.now()
    await db.batch(Array.from({ length: 30 }, (_, i) => db.prepare("INSERT INTO mail (dedupe, kind, language, state, next_try_at, sent_at, created_at) VALUES (?, 'confirm', 'en', 'sent', 0, ?, ?)").bind(`c${i}`, now, now)))
    const c = client()
    await c.post('/api/account/sign-up', { email: 'late@example.com', name: 'L', proof: PROOF, language: 'en' })
    await c.post('/api/account/forgot', { email: 'late@example.com', language: 'en' })
    expect((await letters()).map((m) => m.subject)).toEqual(['Choose a new password'])
    expect(await count('notice', "kind = 'emails-full'")).toBe(1)
  })
  it('changing the password over and over does not use up the emails of the others', async () => {
    const a = await person('customer', 'loop@example.com')
    let status = 200
    let changes = 0
    for (let i = 0; status === 200; i++) {
      status = (await a.post('/api/account/password', i % 2 ? { proof: OTHER_PROOF, next: PROOF } : { proof: PROOF, next: OTHER_PROOF })).status
      if (status === 200) changes++
    }
    expect([status, changes]).toEqual([429, 15])
    const now = Date.now()
    await db.batch(Array.from({ length: 20 }, (_, i) => db.prepare("INSERT INTO mail (dedupe, kind, language, state, next_try_at, sent_at, created_at) VALUES (?, 'changed', 'en', 'sent', 0, ?, ?)").bind(`x${i}`, now, now)))
    expect(await letters()).toEqual([])
    await person('customer', 'other@example.com')
    await client().post('/api/account/forgot', { email: 'other@example.com', language: 'en' })
    expect((await letters()).map((m) => m.to[0])).toEqual(['other@example.com'])
  })
  it('after a new password, another link can be asked for at once', async () => {
    await person('customer', 'f@example.com')
    const ask = () => client().post('/api/account/forgot', { email: 'f@example.com', language: 'en' })
    await ask(); await ask()
    const first = await letters()
    expect(first).toHaveLength(1)
    await client().post('/api/account/new-password', { token: linkIn(first[0]!.text), proof: OTHER_PROOF })
    await ask()
    expect((await letters()).map((m) => m.subject).sort()).toEqual(['Choose a new password', 'Your password was changed'])
  })
})

describe('the same click counts once', () => {
  it('a refund whose answer got lost is not paid a second time', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id } = await paid(pay)
    const request = uuid()
    const give = (amount: number, r = request) => staff.post(`/api/team/orders/${id}/refund`, { request: r, amount, reason: 'sorry' }).then((x) => x.status)
    expect(await Promise.all([give(2500), give(2500)])).toEqual([200, 200])
    expect(await give(2500)).toBe(200)
    expect(await give(9000)).toBe(409)
    expect([...pay.refunds.values()]).toEqual([2500])
    expect(await count('mail', "kind = 'refund'")).toBe(1)
    // The whole rest was paid back and the answer got lost: the repeat is no "too much".
    const last = uuid()
    expect([await give(14832 - 2500, last), await give(14832 - 2500, last)]).toEqual([200, 200])
    expect(await give(1, uuid())).toBe(409)
  })
  it('a delivery is not booked twice', async () => {
    await stock({ 'brant-ink': 5 })
    const staff = await person('staff')
    const body = { request: uuid(), sku: 'brant-ink', delta: 20, reason: 'Delivery arrived' }
    for (let i = 0; i < 3; i++) expect((await staff.post('/api/team/stock', body)).status).toBe(200)
    expect(await left('brant-ink')).toBe(25)
    // Corrected before it was sent again: that is another change, and the team must hear that the first one counted.
    expect((await staff.post('/api/team/stock', { ...body, delta: 30 })).status).toBe(409)
    expect(await left('brant-ink')).toBe(25)
    expect(await count('activity', "action = 'stock-changed'")).toBe(1)
  })
})

describe('customers are treated fairly', () => {
  it('whoever comes back from the payment page keeps the last use of a code', async () => {
    await stock()
    const pay = new FakePay()
    const owner = await person('owner', undefined, pay)
    await owner.post('/api/team/codes', { code: 'HALF', kind: 'percent', value: 50, min: 0, ends_at: null, max_uses: 1 })
    const lines = [line('brant', ['brant-ink'])]
    const c = client(pay)
    const quote = async (attempt: string | null) => (await c.post('/api/quote', { lines, mode: 'pickup', postal: null, code: 'HALF', attempt })).json<{ total: number; codeProblem: string | null }>()
    const attempt = uuid()
    const { total } = await quote(null)
    const body = { attempt, lines, mode: 'pickup', postal: null, language: 'en', code: 'HALF', seen: total, contact: { name: 'A', email: 'a@example.com', phone: null, street: null, unit: null, city: null } }
    const first = await (await c.post('/api/checkout', body)).json<{ id: string }>()
    expect(await quote(attempt)).toMatchObject({ total, codeProblem: null })
    expect(await (await c.post('/api/checkout', body)).json()).toMatchObject({ id: first.id })
    // For everyone else it is used up.
    expect(await quote(uuid())).toMatchObject({ codeProblem: 'used-up' })
    expect((await c.post('/api/checkout', { ...body, attempt: uuid() })).status).toBe(409)
  })
  it('"tell me when it is back" also works when a cancelled order brings the last one back', async () => {
    await stock({ 'brant-ink': 1 })
    const pay = new FakePay()
    const { id, key } = await paid(pay)
    await client().post('/api/alerts', { sku: 'brant-ink', email: 'w@example.com', language: 'en' })
    await tellWaiting(db, Date.now())
    expect(await count('stock_alert')).toBe(1)
    await client(pay).post(`/api/orders/${id}/cancel`, {}, key)
    await tellWaiting(db, Date.now())
    await tellWaiting(db, Date.now())
    expect((await letters()).filter((m) => m.to[0] === 'w@example.com')).toHaveLength(1)
    expect(await count('stock_alert')).toBe(0)
  })
  it('many who wait are told in turns; nobody is forgotten', async () => {
    await stock({ 'brant-ink': 3 })
    await db.batch(Array.from({ length: 70 }, (_, i) => db.prepare("INSERT INTO stock_alert VALUES ('brant-ink', ?, 'en', ?)").bind(`w${i}@example.com`, i)))
    const told = new Set<string>()
    for (let day = 0; day < 3; day++) {
      const now = Date.now() + day * DAY
      for (let i = 0; i < 12; i++) { await tellWaiting(db, now); for (const m of await letters(now + i)) told.add(m.to[0]!) }
    }
    expect(told.size).toBe(70)
  })
  it('the last day for a return is never after the order is deleted', () => {
    const order = { state: 'closed', closed_at: 20 * DAY, delete_after: 30 * DAY } as OrderRow
    expect(returnUntil(order, 14)).toBe(30 * DAY)
    expect(returnUntil({ ...order, closed_at: 2 * DAY }, 14)).toBe(16 * DAY)
  })
  it('a cancelled order whose payment did not match promises no money by itself', async () => {
    await stock()
    const pay = new FakePay()
    const staff = await person('staff', undefined, pay)
    const { id } = await buy(pay, input([line('brant', ['brant-ink'])]))
    await db.prepare("UPDATE orders SET email = 'a@example.com' WHERE id = ?").bind(id).run()
    await settle(db, (await orderById(db, id))!, pay.payFor(id, { total: 1 }), Date.now())
    expect((await staff.post(`/api/team/orders/${id}/cancel`, {})).status).toBe(200)
    const text = (await letters()).map((m) => m.text).join()
    expect(text).toContain('A person looks at the payment')
    expect(text).not.toContain('goes back to it')
    expect(pay.refunds.size).toBe(0)
  })
})

describe('what the privacy page promises', () => {
  it('a guest is forgotten on request, but not while an order is open', async () => {
    await stock()
    const pay = new FakePay()
    const [owner, staff] = [await person('owner', undefined, pay), await person('staff', undefined, pay)]
    const { id, key } = await paid(pay)
    const email = (await orderById(db, id))!.email!
    await client().post('/api/messages', { name: 'Guest', email, topic: 'other', order: null, text: 'Hello there', language: 'en', website: '' })
    expect((await staff.post('/api/team/forget', { email })).status).toBe(403)
    expect(await (await owner.post('/api/team/forget', { email })).json()).toEqual({ error: 'open-orders' })
    await staff.post(`/api/team/orders/${id}/prepare`, {})
    await staff.post(`/api/team/orders/${id}/finish`, {})
    await client(pay).post(`/api/orders/${id}/review`, { product: 'brant', stars: 5, name: 'Guest', text: 'Very good' }, key)
    expect(await count('review')).toBe(1)
    expect((await owner.post('/api/team/forget', { email })).status).toBe(200)
    for (const table of ['review', 'thread', 'message', 'stock_alert']) expect(await count(table), table).toBe(0)
    const everything = JSON.stringify((await db.batch(['orders', 'mail', 'activity', 'refund', 'return_request', 'order_note'].map((t) => db.prepare(`SELECT * FROM ${t}`)))).map((r) => r.results))
    expect(everything).not.toContain(email)
    expect((await owner.post('/api/team/forget', { email })).status).toBe(404)
    expect((await owner.get('/api/account')).me).not.toBeNull()
  })
  it('a review is found again after its order is gone', async () => {
    await stock()
    const pay = new FakePay()
    await person('owner', undefined, pay)
    const staff = await person('staff', undefined, pay)
    const { id, key } = await paid(pay)
    const email = (await orderById(db, id))!.email!
    await staff.post(`/api/team/orders/${id}/prepare`, {})
    await staff.post(`/api/team/orders/${id}/finish`, {})
    await client(pay).post(`/api/orders/${id}/review`, { product: 'brant', stars: 5, name: 'Guest', text: 'Very good' }, key)
    await cleanup(db, Date.now() + 31 * DAY)
    expect([await count('orders'), await count('review')]).toEqual([0, 1])
    expect(JSON.stringify(await db.prepare('SELECT * FROM review').all())).not.toContain(email)
    // A month later everyone signs in again.
    const later = client()
    await later.post('/api/account/sign-in', { email: 'owner@example.com', proof: PROOF })
    expect((await later.post('/api/team/forget', { email })).status).toBe(200)
    expect(await count('review')).toBe(0)
  })
  it('an account with an unproven address neither sees nor deletes what the real person bought and wrote', async () => {
    await stock()
    const pay = new FakePay()
    const owner = await person('owner', undefined, pay)
    const { id } = await paid(pay)
    const email = (await orderById(db, id))!.email!
    await client().post('/api/messages', { name: 'Guest', email, topic: 'other', order: null, text: 'Hello there', language: 'en', website: '' })
    const stranger = client(pay)
    await stranger.post('/api/account/sign-up', { email, name: 'Eve', proof: PROOF, language: 'en' })
    expect(await stranger.get('/api/account/export')).toMatchObject({ orders: [], messages: [] })
    const eve = await db.prepare('SELECT id FROM account WHERE email = ?').bind(email).first<string>('id')
    expect((await owner.post(`/api/team/customers/${eve}/erase`, {})).status).toBe(200)
    expect(await count('thread')).toBe(1)
    expect((await orderById(db, id))!.name).not.toBeNull()
    // Once the address is proven, the copy holds everything that was bought and written with it.
    expect(await (await person('customer', email, pay)).get('/api/account/export')).toMatchObject({ orders: [{ id }], messages: [{ messages: [{ text: 'Hello there' }] }] })
  })
  it('a review can really be deleted, not only hidden', async () => {
    const staff = await person('staff')
    await db.prepare("INSERT INTO review (id, product_id, name, stars, text, language, state, created_at) VALUES ('r1', 'brant', 'N', 5, 'T', 'en', 'shown', 1)").run()
    expect((await staff.post('/api/team/reviews/r1/delete', {})).status).toBe(200)
    expect(await count('review')).toBe(0)
    expect((await staff.post('/api/team/reviews/r1/delete', {})).status).toBe(404)
  })
  it('the copy of the data has orders, refunds, returns, reviews, alerts, devices and emails, and no secrets', async () => {
    await stock({ 'tern-ink': 0 })
    const pay = new FakePay()
    const [staff, a] = [await person('staff', undefined, pay), await person('customer', 'e@example.com', pay)]
    const { id, key } = await paid(pay)
    await a.post(`/api/orders/${id}/keep`, {}, key)
    await staff.post(`/api/team/orders/${id}/prepare`, {})
    await staff.post(`/api/team/orders/${id}/finish`, {})
    await staff.post(`/api/team/orders/${id}/refund`, { request: uuid(), amount: 777, reason: 'only for the team' })
    await a.post(`/api/orders/${id}/return`, { lines: [{ line: 1, qty: 1 }], reason: 'size', note: 'my return note' }, key)
    await a.post(`/api/orders/${id}/review`, { product: 'brant', stars: 4, name: 'E', text: 'my review text' }, key)
    await db.prepare("INSERT INTO stock_alert VALUES ('tern-ink', 'e@example.com', 'en', 1)").run()
    const data = await a.get('/api/account/export')
    expect(data).toMatchObject({ refunds: [{ amount: 777 }], returns: [{ note: 'my return note' }], reviews: [{ text: 'my review text' }], backInStock: [{ sku_id: 'tern-ink' }], orders: [{ id, lines: [{ product_id: 'brant' }] }] })
    expect(data.devices).toHaveLength(1)
    expect(data.emails.length).toBeGreaterThan(0)
    for (const secret of ['id_hash', 'view_token_hash', 'password', 'only for the team']) expect(JSON.stringify(data)).not.toContain(secret)
  })
})

it('a photo is kept in parts small enough for a copy of the database, and comes back whole', async () => {
  const owner = await person('owner')
  const id = uuid()
  const bytes = new Uint8Array(200_000).map((_, i) => i * 7)
  bytes.set([0xff, 0xd8, 0xff])
  for (let i = 0; i < 2; i++) expect((await owner.send(`/api/team/photos/${id}/800`, { method: 'POST', body: bytes })).status).toBe(200)
  expect(await db.prepare('SELECT MAX(length(hex(bytes))) AS n FROM photo').first('n')).toBeLessThan(95_000)
  expect(new Uint8Array(await (await client().send(`/api/photo/${id}/800`)).arrayBuffer())).toEqual(bytes)
  await cleanup(db, Date.now() + 2 * DAY)
  expect(await count('photo')).toBe(0)
})
it('without an email service nothing is sent and no day is reported as full', async () => {
  await sendMail({ ...env } as Env, Date.now())
  expect(await count('notice')).toBe(0)
})
