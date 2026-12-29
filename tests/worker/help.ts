import { env as rawEnv } from 'cloudflare:workers'
import { allSkus } from '../../shared/catalogue'
import { quote, type Line, type Mode } from '../../shared/pricing'
import type { Env } from '../../worker/src/env'
import { checkout, orderById, type CheckoutInput } from '../../worker/src/orders'
import { PaymentRefused, PaymentUnknown, type PaymentGateway, type PaymentOrder, type PaymentSession } from '../../worker/src/payment'

export const env = rawEnv as unknown as Env
export const db = env.DB
export const SECRET = env.ORDER_TOKEN_SECRET

/** Stands in for Stripe: remembers sessions, repeats them for the same order, and can fail on request. */
export class FakePay implements PaymentGateway {
  sessions = new Map<string, PaymentSession>()
  created = 0
  fail: 'none' | 'refused' | 'unknown' | 'lost-answer' = 'none'
  async create(order: PaymentOrder) {
    if (this.fail === 'refused') throw new PaymentRefused('refused')
    if (this.fail === 'unknown') throw new PaymentUnknown('timeout')
    const id = `cs_test_${order.id}`
    if (!this.sessions.has(id)) {
      this.created++
      const total = order.subtotal - order.discount + order.delivery + order.taxes.reduce((s, t) => s + t.amount, 0)
      this.sessions.set(id, { id, url: `https://pay.test/${id}`, status: 'open', paid: false, total, currency: 'cad', live: false, orderId: order.id, paymentId: null })
    }
    if (this.fail === 'lost-answer') throw new PaymentUnknown('timeout')
    return this.sessions.get(id)!
  }
  async read(id: string) {
    if (this.fail === 'unknown') throw new PaymentUnknown('timeout')
    return this.sessions.get(id)!
  }
  async end(id: string) {
    const s = this.sessions.get(id)!
    if (s.status !== 'open') throw new PaymentRefused('not open')
    s.status = 'expired'
    return s
  }
  refunds = new Map<string, number>()
  async refund({ id, amount }: { id: string; payment: string; amount: number }) {
    if (this.fail === 'refused') throw new PaymentRefused('refused')
    if (this.fail === 'unknown') throw new PaymentUnknown('timeout')
    this.refunds.set(id, amount)
    if (this.fail === 'lost-answer') throw new PaymentUnknown('timeout')
    return { id: `re_${id}`, failed: false }
  }
  async verify(): Promise<never> { throw new Error('not used') }
  payFor(orderId: string, change: Partial<PaymentSession> = {}) {
    const s = this.sessions.get(`cs_test_${orderId}`)!
    Object.assign(s, { status: 'complete', paid: true, paymentId: 'pi_1', ...change })
    return s
  }
}

export async function stock(levels: Record<string, number> = {}, others = 50) {
  const all = { ...Object.fromEntries(allSkus().map((s) => [s, others])), ...levels }
  await db.batch(Object.entries(all).map(([sku, n]) => db.prepare('INSERT INTO stock VALUES (?, ?)').bind(sku, n)))
}
export const left = async (sku: string) => (await db.prepare('SELECT available FROM stock WHERE sku_id = ?').bind(sku).first<{ available: number }>())?.available
export const totalStock = async () => (await db.prepare('SELECT SUM(available) AS n FROM stock').first<{ n: number }>())!.n
export const state = async (id: string) => (await orderById(db, id))?.state
export const BUILD_A = ['fulmar-lens-ember', 'fulmar-frame-chalk', 'fulmar-strap-ink']
export const BUILD_B = ['fulmar-lens-moss', 'fulmar-frame-chalk', 'fulmar-strap-brick']
export const line = (product: string, skus: string[], qty = 1): Line => ({ product, skus, qty })
export const CONTACT = { name: 'Ada Test', email: 'ada@example.com', phone: null, street: '1 Test Street', unit: null, city: 'Montréal' }
export function input(lines: Line[], more: Partial<CheckoutInput> = {}): CheckoutInput {
  const data = { attempt: crypto.randomUUID(), lines, mode: 'pickup' as Mode, postal: null, language: 'en' as const, contact: CONTACT, account: null, code: null, ...more }
  let seen = more.seen ?? 0
  try { seen = more.seen ?? quote(data.lines, data.mode, data.postal, data.code).total } catch { /* a cart that the shop refuses */ }
  return { ...data, seen }
}
export const buy = (pay: PaymentGateway, data: CheckoutInput, now?: number) => checkout(db, pay, SECRET, data, now)
