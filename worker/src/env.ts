import shop from '../../config/shop.json'
import service from '../../config/service.json'

/** What Cloudflare hands to the Worker. Settings that are not secret live in config/. */
export interface Env {
  DB: D1Database
  ASSETS?: Fetcher
  LIMIT_CHECKOUT?: RateLimit
  LIMIT_READ?: RateLimit
  LIMIT_GUIDE?: RateLimit
  LIMIT_SIGN_IN?: RateLimit
  /** For each person of the team and connection. A page of the panel needs several requests, and packing a pile of orders goes fast. */
  LIMIT_TEAM?: RateLimit
  SITE_URL: string
  SITE_ENV: 'local' | 'test' | 'live'
  STRIPE_SECRET_KEY: string
  STRIPE_WEBHOOK_SECRET: string
  ORDER_TOKEN_SECRET: string
  ACCOUNT_SECRET: string
  RESEND_API_KEY?: string
  MAIL_FROM?: string
  /** Tests on this computer catch the emails here. Ignored everywhere else. */
  MAIL_ENDPOINT?: string
  /** Tests on this computer pay at a stand-in for Stripe here. Ignored everywhere else. */
  STRIPE_ENDPOINT?: string
  ANTHROPIC_API_KEY?: string
}

export class SetupError extends Error {}

/** The shop refuses to work with a live Stripe key: nobody can ever be charged. */
export function checkSetup(env: Env) {
  if (!/^(sk|rk)_test_\w{8,}$/.test(env.STRIPE_SECRET_KEY ?? '')) throw new SetupError('STRIPE_SECRET_KEY must be a test key')
  if (!/^whsec_\w{8,}$/.test(env.STRIPE_WEBHOOK_SECRET ?? '')) throw new SetupError('STRIPE_WEBHOOK_SECRET is missing')
  if ((env.ORDER_TOKEN_SECRET ?? '').length < 32) throw new SetupError('ORDER_TOKEN_SECRET needs at least 32 characters')
  if ((env.ACCOUNT_SECRET ?? '').length < 32) throw new SetupError('ACCOUNT_SECRET needs at least 32 characters')
  const site = new URL(env.SITE_URL)
  if (site.protocol !== 'https:' && env.SITE_ENV !== 'local') throw new SetupError('SITE_URL must use https')
}

export const emailReady = (env: Env) => Boolean(env.RESEND_API_KEY && env.MAIL_FROM)

export { shop, service }
export const MINUTE = 60_000
export const HOUR = 3_600_000
export const DAY = 86_400_000

/** Log lines never hold an email, a token or a full postal code. */
export function log(event: string, facts: Record<string, string | number | boolean | null | undefined> = {}) {
  console.log(JSON.stringify({ event, ...facts }))
}
