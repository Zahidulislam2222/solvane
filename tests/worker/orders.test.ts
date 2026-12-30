import { describe, expect, it } from 'vitest'
import { AttemptChanged, AttemptEnded, AttemptPaid, checkWithStripe, expire, orderById, readOrder, settle, SoldOut } from '../../worker/src/orders'
import { PaymentRefused, PaymentUnknown } from '../../worker/src/payment'
import { cleanup, runJob } from '../../worker/src/timer'
import { cancel, finish } from '../../worker/src/order-work'
import { BUILD_A, BUILD_B, buy, CONTACT, db, env, FakePay, input, left, line, SECRET, state, stock, totalStock } from './help'

const MINUTE = 60_000
const order = async (id: string) => (await orderById(db, id))!

describe('taking stock', () => {
  it('sells the last piece once with 20 buyers at the same moment', async () => {
    await stock({ 'brant-ink': 1 })
    const pay = new FakePay()
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => buy(pay, input([line('brant', ['brant-ink'])]))))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(SoldOut)
    expect(await left('brant-ink')).toBe(0)
  })

  it('sells the last frame once when two different goggles need it', async () => {
    await stock({ 'fulmar-frame-chalk': 1 })
    const pay = new FakePay()
    const results = await Promise.allSettled([BUILD_A, BUILD_B, BUILD_A, BUILD_B].map((b) => buy(pay, input([line('fulmar', b)]))))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const refused = results.find((r) => r.status === 'rejected')!
    expect((refused.reason as SoldOut).skus).toEqual(['fulmar-frame-chalk'])
    expect(await left('fulmar-frame-chalk')).toBe(0)
    expect(await totalStock()).toBe(22 * 50 - 2) // one lens and one strap went with it
  })

  it('adds up a part that two goggles in one order share', async () => {
    await stock({ 'fulmar-frame-chalk': 2 })
    const pay = new FakePay()
    await expect(buy(pay, input([line('fulmar', BUILD_A, 2), line('fulmar', BUILD_B)]))).rejects.toBeInstanceOf(SoldOut)
    expect(await left('fulmar-lens-ember')).toBe(50)
    const ok = await buy(pay, input([line('fulmar', BUILD_A), line('fulmar', BUILD_B)]))
    expect(await left('fulmar-frame-chalk')).toBe(0)
    await expire(db, ok.id)
    await expire(db, ok.id)
    expect(await left('fulmar-frame-chalk')).toBe(2)
  })

  it('refuses a product without a stock row and leaves nothing behind', async () => {
    await stock()
    await db.prepare("DELETE FROM stock WHERE sku_id = 'wren-gold'").run()
    await expect(buy(new FakePay(), input([line('wren', ['wren-gold']), line('brant', ['brant-ink'])]))).rejects.toBeInstanceOf(SoldOut)
    expect(await left('brant-ink')).toBe(50)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM orders').first('n')).toBe(0)
  })

  it('refuses an order without lines and changes that are not in the table', async () => {
    await stock()
    await db.prepare(`INSERT INTO orders (id, number, attempt_id, request_hash, view_token_hash, state, currency, subtotal, discount, delivery, tax, taxes, total,
      session_expires_at, mode, language, created_at, hold_until, delete_after) VALUES ('x','x','x','x','x','new','cad',0,0,0,0,'[]',0,1,'pickup','en',1,1,1)`).run()
    await expect(db.prepare("UPDATE orders SET state = 'waiting' WHERE id = 'x'").run()).rejects.toThrow(/without lines/)
    await expect(db.prepare("UPDATE orders SET state = 'paid' WHERE id = 'x'").run()).rejects.toThrow(/not allowed/)
    const { id } = await buy(new FakePay(), input([line('brant', ['brant-ink'])]))
    await expect(db.prepare('UPDATE order_line SET qty = 9 WHERE order_id = ?').bind(id).run()).rejects.toThrow(/fixed/)
    await expect(db.prepare("INSERT INTO order_line VALUES (?, 2, 'brant', 'brant-fog', 1, 1)").bind(id).run()).rejects.toThrow(/fixed/)
    await expect(db.prepare("UPDATE stock SET available = -1 WHERE sku_id = 'brant-ink'").run()).rejects.toThrow()
  })
})

describe('the same checkout twice', () => {
  it('makes one order and one payment page', async () => {
    await stock({ 'tern-gold': 5 })
    const pay = new FakePay()
    const data = input([line('tern', ['tern-gold'])])
    const results = await Promise.all([buy(pay, data), buy(pay, data), buy(pay, data)])
    expect(new Set(results.map((r) => r.id + r.token + r.url)).size).toBe(1)
    expect(pay.created).toBe(1)
    expect(await left('tern-gold')).toBe(4)
  })
  it('refuses the same attempt with another cart', async () => {
    await stock()
    const pay = new FakePay()
    const data = input([line('tern', ['tern-gold'])])
    await buy(pay, data)
    await expect(buy(pay, { ...data, lines: [line('tern', ['tern-gold'], 2)] })).rejects.toBeInstanceOf(AttemptChanged)
  })
  it('says that an ended attempt has ended', async () => {
    await stock()
    const pay = new FakePay()
    const data = input([line('tern', ['tern-gold'])])
    const { id } = await buy(pay, data)
    await expire(db, id)
    await expect(buy(pay, data)).rejects.toBeInstanceOf(AttemptEnded)
  })
})

describe('Stripe says no, or says nothing', () => {
  it('gives the stock back after a clear no', async () => {
    await stock({ 'wren-gold': 3 })
    const pay = new FakePay()
    pay.fail = 'refused'
    await expect(buy(pay, input([line('wren', ['wren-gold'])]))).rejects.toBeInstanceOf(PaymentRefused)
    expect(await left('wren-gold')).toBe(3)
  })
  it('keeps the order waiting when there is no answer, and "try again" finds the same session', async () => {
    await stock({ 'wren-gold': 3 })
    const pay = new FakePay()
    const data = input([line('wren', ['wren-gold'])])
    pay.fail = 'lost-answer'
    await expect(buy(pay, data)).rejects.toBeInstanceOf(PaymentUnknown)
    expect(await left('wren-gold')).toBe(2)
    pay.fail = 'none'
    await buy(pay, data)
    expect(pay.created).toBe(1)
    expect(await left('wren-gold')).toBe(2)
  })
  it('the timer finds a payment whose session was never saved', async () => {
    await stock({ 'wren-gold': 3 })
    const pay = new FakePay()
    pay.fail = 'lost-answer'
    const now = Date.now()
    await expect(buy(pay, input([line('wren', ['wren-gold'])]), now)).rejects.toBeInstanceOf(PaymentUnknown)
    const { id } = (await db.prepare('SELECT id FROM orders').first<{ id: string }>())!
    pay.fail = 'none'
    pay.payFor(id)
    await runJob('settle', env, pay, now + 46 * MINUTE)
    expect(await state(id)).toBe('paid')
  })
})

describe('timer and payment meet', () => {
  const start = async (pieces: number) => {
    await stock({ 'plover-ink': pieces })
    const pay = new FakePay()
    const { id } = await buy(pay, input([line('plover', ['plover-ink'])]))
    return { pay, id }
  }
  it('payment first, then the timer: stock stays taken', async () => {
    const { pay, id } = await start(1)
    expect(await settle(db, await order(id), pay.payFor(id), 1)).toBe('paid')
    expect(await expire(db, id)).toBe(false)
    expect(await left('plover-ink')).toBe(0)
  })
  it('timer first, then the payment: stock is taken again', async () => {
    const { pay, id } = await start(1)
    await expire(db, id)
    expect(await left('plover-ink')).toBe(1)
    expect(await settle(db, await order(id), pay.payFor(id), 1)).toBe('paid')
    expect(await left('plover-ink')).toBe(0)
  })
  it('timer first, piece sold to someone else, then the payment: the owner is told', async () => {
    const { pay, id } = await start(1)
    await expire(db, id)
    await buy(pay, input([line('plover', ['plover-ink'])]))
    expect(await settle(db, await order(id), pay.payFor(id), 1)).toBe('needs_owner')
    expect(await left('plover-ink')).toBe(0)
    expect((await order(id)).payment_id).toBe('pi_1')
  })
  it('both at the same moment, many times', async () => {
    const { pay, id } = await start(1)
    const o = await order(id)
    const paid = { ...pay.payFor(id) }
    await Promise.all([settle(db, o, paid, 1), expire(db, id), settle(db, o, paid, 1), expire(db, id), settle(db, o, paid, 1)])
    expect(await state(id)).toBe('paid')
    expect(await left('plover-ink')).toBe(0)
  })
  it('a late "ended" message after payment changes nothing', async () => {
    const { pay, id } = await start(1)
    const s = pay.payFor(id)
    await settle(db, await order(id), s, 1)
    expect(await settle(db, await order(id), { ...s, status: 'expired', paid: false }, 2)).toBe('nothing')
    expect(await state(id)).toBe('paid')
  })
  it.each([['amount', { total: 1 }], ['currency', { currency: 'usd' }], ['live money', { live: true }], ['other order', { orderId: 'z' }]])(
    'a payment with the wrong %s goes to the owner', async (_, change) => {
      const { pay, id } = await start(1)
      expect(await settle(db, await order(id), pay.payFor(id, change), 1)).toBe('needs_owner')
    })
  it('ends a session that is still open after its time', async () => {
    const { pay, id } = await start(1)
    const later = Date.now() + 46 * MINUTE
    await runJob('settle', env, pay, later)
    await runJob('settle', env, pay, later + 11 * MINUTE)
    expect(await state(id)).toBe('expired')
    expect(await left('plover-ink')).toBe(1)
  })
  it('leaves the order alone when Stripe does not answer', async () => {
    const { pay, id } = await start(1)
    pay.fail = 'unknown'
    await runJob('settle', env, pay, Date.now() + 46 * MINUTE)
    expect(await state(id)).toBe('waiting')
    await expect(checkWithStripe(db, pay, SECRET, await order(id), 1)).rejects.toBeInstanceOf(PaymentUnknown)
  })
})

describe('the owner changes an order', () => {
  it('cancels once and gives the stock back once', async () => {
    await stock({ 'tern-gold': 5 })
    const pay = new FakePay()
    const { id } = await buy(pay, input([line('tern', ['tern-gold'], 2)]))
    await settle(db, await order(id), pay.payFor(id), 1)
    const o = await order(id)
    const results = await Promise.all([cancel(env, pay, o, 'Test', 'team', 2), cancel(env, pay, o, 'Test', 'team', 2)])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await left('tern-gold')).toBe(5)
    expect([...pay.refunds.values()]).toEqual([o.total])
  })
})

describe('deleting personal data', () => {
  it('takes the names of the team out of the lists that stay, after 180 days', async () => {
    const at = Date.now()
    const ago = (days: number) => at - days * 86_400_000
    await stock({ 'brant-ink': 5 })
    await db.batch([
      db.prepare("INSERT INTO stock_change (sku_id, delta, reason, who, created_at) VALUES ('brant-ink', 1, 'counted', 'Old Name', ?)").bind(ago(181)),
      db.prepare("INSERT INTO stock_change (sku_id, delta, reason, who, created_at) VALUES ('brant-ink', 2, 'counted', 'New Name', ?)").bind(ago(179)),
      db.prepare("INSERT INTO shop_rules (version, value, who, created_at) VALUES (1, '{}', 'Old Name', ?), (2, '{}', 'New Name', ?)").bind(ago(181), ago(179)),
    ])
    await cleanup(db, at)
    const names = async (table: string) => (await db.prepare(`SELECT who FROM ${table} ORDER BY created_at`).all<{ who: string }>()).results.map((r) => r.who)
    expect(await names('stock_change')).toEqual(['team', 'New Name'])
    expect(await names('shop_rules')).toEqual(['team', 'New Name'])
    expect(await left('brant-ink')).toBe(8)
  })
  it('deletes emails and orders after 30 days, and never an order that still holds stock', async () => {
    await stock({ 'tern-gold': 5 })
    const pay = new FakePay()
    const now = Date.now()
    const done = await buy(pay, input([line('tern', ['tern-gold'])], { mode: 'delivery', postal: 'H2X 1Y4' }), now)
    const open = await buy(pay, input([line('tern', ['tern-gold'])]), now)
    await settle(db, await order(done.id), pay.payFor(done.id), now)
    expect((await order(done.id)).postal_area).toBe('H2X')
    await cleanup(db, now + 29 * 86_400_000)
    expect(await state(done.id)).toBe('paid')
    await cleanup(db, now + 31 * 86_400_000)
    expect(await state(done.id)).toBeUndefined()
    expect(await db.prepare('SELECT COUNT(*) AS n FROM mail').first('n')).toBe(0)
    // An order that nobody finished is deleted too, after its stock went back.
    expect(await db.prepare('SELECT COUNT(*) AS n FROM order_line').first('n')).toBe(0)
    expect(await state(open.id)).toBeUndefined()
    expect(await left('tern-gold')).toBe(4)
  })
})

describe('reading an order', () => {
  it('needs the secret of exactly this order', async () => {
    await stock()
    const pay = new FakePay()
    const a = await buy(pay, input([line('tern', ['tern-gold'])]))
    const b = await buy(pay, input([line('tern', ['tern-gold'])]))
    expect((await readOrder(db, pay, SECRET, a.id, a.token))?.order.id).toBe(a.id)
    expect(await readOrder(db, pay, SECRET, a.id, b.token)).toBeNull()
  })
  it('asks Stripe itself, so a lost message does not matter', async () => {
    await stock()
    const pay = new FakePay()
    const a = await buy(pay, input([line('tern', ['tern-gold'])]))
    pay.payFor(a.id)
    const seen = await readOrder(db, pay, SECRET, a.id, a.token)
    expect(seen?.order.state).toBe('paid')
    expect(seen?.email).toBe('waiting')
  })
})

describe('coming back to the same try', () => {
  const contact = () => db.prepare('SELECT name, email, street, postal FROM orders').first()
  it('takes the corrected name and address, until the payment', async () => {
    await stock()
    const pay = new FakePay()
    const data = input([line('brant', ['brant-ink'])], { mode: 'delivery', postal: 'H2X 1Y4' })
    const first = await buy(pay, data)
    expect((await buy(pay, { ...data, postal: 'H2X 9Z9', contact: { ...CONTACT, email: 'right@example.com', street: '2 New Street' } })).id).toBe(first.id)
    expect(await contact()).toEqual({ name: 'Ada Test', email: 'right@example.com', street: '2 New Street', postal: 'H2X 9Z9' })
    await settle(db, await order(first.id), pay.payFor(first.id), Date.now())
    expect(await db.prepare('SELECT kind, address, state FROM mail').first()).toEqual({ kind: 'paid', address: 'right@example.com', state: 'waiting' })
    await expect(buy(pay, { ...data, contact: { ...CONTACT, email: 'after@example.com' } })).rejects.toBeInstanceOf(AttemptPaid)
    expect((await contact())!.email).toBe('right@example.com')
  })
  it('keeps no address for a pickup', async () => {
    await stock()
    await buy(new FakePay(), input([line('brant', ['brant-ink'])]))
    expect(await contact()).toEqual({ name: 'Ada Test', email: 'ada@example.com', street: null, postal: null })
  })
  it('never makes a second order from a try that was paid, also when the message is still missing', async () => {
    await stock({ 'brant-ink': 5 })
    const pay = new FakePay()
    const data = input([line('brant', ['brant-ink'])])
    const { id, token } = await buy(pay, data)
    pay.payFor(id)
    for (let i = 0; i < 2; i++) await expect(buy(pay, data)).rejects.toMatchObject({ order: { id, key: token } })
    await expect(buy(pay, { ...data, lines: [line('brant', ['brant-ink'], 2)] })).rejects.toBeInstanceOf(AttemptPaid)
    expect(await state(id)).toBe('paid')
    expect(await db.prepare('SELECT COUNT(*) AS n FROM orders').first('n')).toBe(1)
    expect(await left('brant-ink')).toBe(4)
  })
})

describe('a try whose time is over', () => {
  const late = (n = 36) => Date.now() + n * MINUTE
  it('that was paid in the last minute leads to its order, not to a second payment', async () => {
    await stock({ 'brant-ink': 5 })
    const pay = new FakePay()
    const data = input([line('brant', ['brant-ink'])])
    const { id } = await buy(pay, data)
    pay.payFor(id)
    await expect(buy(pay, data, late())).rejects.toMatchObject({ order: { id } })
    expect([await state(id), await left('brant-ink')]).toEqual(['paid', 4])
  })
  it('that was not paid gives its last piece back at once, so the visitor can try again', async () => {
    await stock({ 'brant-ink': 1 })
    const pay = new FakePay()
    const data = input([line('brant', ['brant-ink'])])
    await buy(pay, data)
    await expect(buy(pay, data, late())).rejects.toBeInstanceOf(AttemptEnded)
    expect(await left('brant-ink')).toBe(1)
    await buy(pay, { ...data, attempt: crypto.randomUUID() }, late())
    expect(await left('brant-ink')).toBe(0)
  })
  it('stays as it is while Stripe does not answer', async () => {
    await stock({ 'brant-ink': 1 })
    const pay = new FakePay()
    const data = input([line('brant', ['brant-ink'])])
    const { id } = await buy(pay, data)
    pay.fail = 'unknown'
    await expect(buy(pay, data, late())).rejects.toBeInstanceOf(PaymentUnknown)
    expect([await state(id), await left('brant-ink')]).toEqual(['waiting', 0])
  })
})

describe('orders that the owner has to decide', () => {
  const undecided = async (soldAgain: boolean) => {
    await stock({ 'plover-ink': 1 })
    const pay = new FakePay()
    const { id } = await buy(pay, input([line('plover', ['plover-ink'])]))
    if (soldAgain) { await expire(db, id); await buy(pay, input([line('plover', ['plover-ink'])])) }
    await settle(db, await order(id), pay.payFor(id, soldAgain ? {} : { total: 5 }), 1)
    expect(await state(id)).toBe('needs_owner')
    return id
  }
  it('return stock once, and only when they hold it', async () => {
    const id = await undecided(false)
    expect(await left('plover-ink')).toBe(0)
    expect(await cancel(env, new FakePay(), await order(id), 'Test', 'team', 2)).toBe(true)
    expect(await cancel(env, new FakePay(), await order(id), 'Test', 'team', 2)).toBe(false)
    expect(await left('plover-ink')).toBe(1)
  })
  it('return nothing when the stock had gone back before', async () => {
    const id = await undecided(true)
    expect(await cancel(env, new FakePay(), await order(id), 'Test', 'team', 2)).toBe(true)
    expect(await left('plover-ink')).toBe(0)
  })
  it('can be closed with the stock taken', async () => {
    const id = await undecided(false)
    expect(await finish(db, await order(id), 'Test', 2)).toBe(true)
    expect(await left('plover-ink')).toBe(0)
  })
  it('are deleted in time with a notice, and their stock comes back', async () => {
    const id = await undecided(false)
    await cleanup(db, Date.now() + 31 * 86_400_000)
    expect(await state(id)).toBeUndefined()
    expect(await left('plover-ink')).toBe(1)
    expect(await db.prepare("SELECT COUNT(*) AS n FROM notice WHERE kind = 'order-deleted-undecided'").first('n')).toBe(1)
  })
})
