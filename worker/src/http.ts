import type { Context } from 'hono'
import * as z from 'zod'
import type { Rules } from '../../shared/live'
import type { Me } from './auth'
import type { Env } from './env'
import type { PaymentGateway } from './payment'

export type App = { Bindings: Env; Variables: { me: Me | null; rules: Rules; rulesVersion: number; pay: PaymentGateway; postman: (env: Env, now: number) => Promise<void> } }
export type Ctx = Context<App>

/** Each kind of request has its own count for each visitor address. */
export async function limited(c: Ctx, limit: RateLimit | undefined, name: string) {
  if (!limit) return false
  const { success } = await limit.limit({ key: `${name}:${ipOf(c)}` })
  return !success
}
/** The address of the visitor. Cloudflare sets it; nobody can choose it. */
export const ipOf = (c: Ctx) => c.req.header('cf-connecting-ip') ?? 'local'
export async function read<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.infer<T> | null> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))
  return parsed.success ? parsed.data : null
}
/** Goes on after the answer was sent. The timer repeats whatever fails here. */
export function later(c: Ctx, work: Promise<unknown>) {
  const quiet = work.catch(() => null)
  try { c.executionCtx.waitUntil(quiet) } catch { /* tests have no execution context */ }
}
export const sendSoon = (c: Ctx) => later(c, c.get('postman')(c.env, Date.now()))

export const field = {
  email: z.email().max(200).transform((e) => e.trim().toLowerCase()),
  name: z.string().trim().min(1).max(80),
  proof: z.string().regex(/^[0-9a-f]{64}$/),
  token: z.string().regex(/^[0-9a-f]{64}$/),
  language: z.enum(['en', 'fr']),
  short: z.string().trim().max(120),
  long: z.string().trim().min(2).max(2000),
}
export const PERSON = {
  name: z.string().trim().max(80), phone: z.string().trim().max(30).nullable(), street: z.string().trim().max(120).nullable(),
  unit: z.string().trim().max(30).nullable(), city: z.string().trim().max(60).nullable(),
}
