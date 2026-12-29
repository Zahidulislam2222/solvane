import shop from '../../config/shop.json'
import service from '../../config/service.json'

/** What Cloudflare hands to the Worker. Settings that are not secret live in config/. */
export interface Env {
  DB: D1Database
  ASSETS?: Fetcher
  LIMIT_CHECKOUT?: RateLimit
  LIMIT_READ?: RateLimit
  LIMIT_GUIDE?: RateLimit
  SITE_URL: string
  SITE_ENV: 'local' | 'test' | 'live'
  STRIPE_SECRET_KEY: string
  STRIPE_WEBHOOK_SECRET: string
  ORDER_TOKEN_SECRET: string
  RESEND_API_KEY?: string
  MAIL_FROM?: string
  ANTHROPIC_API_KEY?: string
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUDIENCE?: string
  ACCESS_EMAILS?: string
}

export class SetupError extends Error {}

/** The shop refuses to work with a live Stripe key: nobody can ever be charged. */
export function checkSetup(env: Env) {
  if (!/^(sk|rk)_test_\w{8,}$/.test(env.STRIPE_SECRET_KEY ?? '')) throw new SetupError('STRIPE_SECRET_KEY must be a test key')
  if (!/^whsec_\w{8,}$/.test(env.STRIPE_WEBHOOK_SECRET ?? '')) throw new SetupError('STRIPE_WEBHOOK_SECRET is missing')
  if ((env.ORDER_TOKEN_SECRET ?? '').length < 32) throw new SetupError('ORDER_TOKEN_SECRET needs at least 32 characters')
  const site = new URL(env.SITE_URL)
  if (site.protocol !== 'https:' && env.SITE_ENV !== 'local') throw new SetupError('SITE_URL must use https')
}

export const emailReady = (env: Env) => Boolean(env.RESEND_API_KEY && env.MAIL_FROM)
export const adminReady = (env: Env) => Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUDIENCE && env.ACCESS_EMAILS)

export { shop, service }
export const MINUTE = 60_000
export const DAY = 86_400_000

/** Log lines never hold an email, a token or a full postal code. */
export function log(event: string, facts: Record<string, string | number | boolean | null | undefined> = {}) {
  console.log(JSON.stringify({ event, ...facts }))
}
