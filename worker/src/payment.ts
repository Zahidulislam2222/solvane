import Stripe from 'stripe'
import { EMAIL_TEXT } from '../../content/email'
import { service, shop, type Env } from './env'

export type PaymentOrder = {
  id: string
  number: string
  subtotal: number
  discount: number
  delivery: number
  taxes: { id: 'gst' | 'qst'; amount: number }[]
  language: 'en' | 'fr'
  session_expires_at: number
  token: string
}
export type PaymentSession = {
  id: string
  url: string | null
  status: 'open' | 'complete' | 'expired'
  paid: boolean
  total: number
  currency: string
  live: boolean
  orderId: string | null
  paymentId: string | null
}

/** Stripe answered and said no. Trying the same request again cannot help. */
export class PaymentRefused extends Error {}
/** Nobody knows whether Stripe did it. The order must stay as it is. */
export class PaymentUnknown extends Error {}

export interface PaymentGateway {
  create(order: PaymentOrder): Promise<PaymentSession>
  read(sessionId: string): Promise<PaymentSession>
  end(sessionId: string): Promise<PaymentSession>
  /** Repeating the same refund id never pays back twice. */
  refund(refund: { id: string; payment: string; amount: number }): Promise<{ id: string; failed: boolean }>
  verify(body: string, signature: string): Promise<{ id: string; type: string; session: PaymentSession | null }>
}

/** An own field name, so nothing else on the same Stripe account reads it by accident. */
export const ORDER_FIELD = 'solvane_order'
/** The local shop, the test shop and the live shop can share one Stripe account. Each listens to its own messages only. */
export const SITE_FIELD = 'solvane_site'

const tidy = (s: Stripe.Checkout.Session, site: string): PaymentSession => ({
  id: s.id,
  url: s.url,
  status: s.status === 'complete' ? 'complete' : s.status === 'expired' ? 'expired' : 'open',
  paid: s.payment_status === 'paid',
  total: s.amount_total ?? -1,
  currency: s.currency ?? '',
  live: s.livemode,
  orderId: s.metadata?.[SITE_FIELD] === site ? s.metadata[ORDER_FIELD] ?? null : null,
  paymentId: typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null,
})

export function stripeGateway(env: Env): PaymentGateway {
  const near = env.SITE_ENV === 'local' && env.STRIPE_ENDPOINT ? new URL(env.STRIPE_ENDPOINT) : null
  const stripe = new Stripe(env.STRIPE_SECRET_KEY, {
    ...(near && { protocol: 'http' as const, host: near.hostname, port: near.port }),
    httpClient: Stripe.createFetchHttpClient(),
    timeout: service.stripe.timeoutMs,
    maxNetworkRetries: service.stripe.retries,
    telemetry: false,
  })
  const cryptoProvider = Stripe.createSubtleCryptoProvider()

  async function ask<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call()
    } catch (error) {
      if (error instanceof Stripe.errors.StripeInvalidRequestError || error instanceof Stripe.errors.StripeAuthenticationError
        || error instanceof Stripe.errors.StripePermissionError) {
        throw new PaymentRefused(error.code ?? error.type, { cause: error })
      }
      throw new PaymentUnknown(error instanceof Error ? error.name : 'unknown', { cause: error })
    }
  }

  return {
    create: (order) => ask(async () => {
      const words = EMAIL_TEXT[order.language]
      const item = (name: string, amount: number) => ({ quantity: 1, price_data: { currency: shop.currency, unit_amount: amount, product_data: { name } } })
      const page = `${env.SITE_URL}/${order.language}`
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        allowed_payment_method_types: ['card'],
        // The offer is already taken off here: Stripe cannot calculate "two for a fixed price".
        line_items: [
          item(words.stripeOrder(order.number), order.subtotal - order.discount),
          ...(order.delivery ? [item(words.delivery, order.delivery)] : []),
          ...order.taxes.filter((t) => t.amount > 0).map((t) => item(words.tax[t.id], t.amount)),
        ],
        // The visitor pays exactly the Canadian total that the shop showed. Stripe would offer other currencies otherwise.
        adaptive_pricing: { enabled: false },
        branding_settings: { display_name: 'Solvane' },
        // No saved-details service: it would ask for a phone number and email for a payment that is not real.
        wallet_options: { link: { display: 'never' } },
        expires_at: Math.floor(order.session_expires_at / 1000),
        locale: order.language === 'fr' ? 'fr-CA' : 'en',
        metadata: { [ORDER_FIELD]: order.id, [SITE_FIELD]: env.SITE_URL },
        payment_intent_data: { metadata: { app: 'solvane' }, description: words.stripeOrder(order.number) },
        success_url: `${page}/order#id=${order.id}&key=${order.token}`,
        cancel_url: `${page}/checkout#back`,
      }, { idempotencyKey: `solvane-${order.id}` })
      return tidy(session, env.SITE_URL)
    }),
    read: (id) => ask(async () => tidy(await stripe.checkout.sessions.retrieve(id), env.SITE_URL)),
    end: (id) => ask(async () => tidy(await stripe.checkout.sessions.expire(id), env.SITE_URL)),
    refund: ({ id, payment, amount }) => ask(async () => {
      const refund = await stripe.refunds.create({ payment_intent: payment, amount, metadata: { app: 'solvane' } }, { idempotencyKey: `solvane-refund-${id}` })
      return { id: refund.id, failed: refund.status === 'failed' || refund.status === 'canceled' }
    }),
    async verify(body, signature) {
      const event = await stripe.webhooks.constructEventAsync(body, signature, env.STRIPE_WEBHOOK_SECRET, undefined, cryptoProvider)
      const session = event.type.startsWith('checkout.session.') ? tidy(event.data.object as Stripe.Checkout.Session, env.SITE_URL) : null
      return { id: event.id, type: event.type, session }
    },
  }
}
