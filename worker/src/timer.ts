import { DAY, emailReady, log, MINUTE, service, type Env } from './env'
import { sendEmails } from './email'
import { checkWithStripe, type OrderRow } from './orders'
import type { PaymentGateway } from './payment'

export type Job = 'settle' | 'emails' | 'compare' | 'cleanup'

/** One small job for each run, in turn, so a run stays inside the free plan's processor time. */
export const jobFor = (time: number) => service.timer.turns[Math.floor(time / (5 * MINUTE)) % service.timer.turns.length] as Job

export async function runJob(job: Job, env: Env, pay: PaymentGateway, now: number) {
  if (job === 'settle') await settleOld(env, pay, now)
  if (job === 'emails') await sendEmails(env, now)
  if (job === 'compare') await compare(env, now)
  if (job === 'cleanup') await cleanup(env.DB, now)
}

/** Orders that should have ended by now: Stripe has the last word. */
async function settleOld(env: Env, pay: PaymentGateway, now: number) {
  const { results } = await env.DB.prepare(`SELECT * FROM orders WHERE state = 'waiting' AND hold_until <= ?
      AND (checked_at IS NULL OR checked_at <= ?) ORDER BY hold_until LIMIT ?`)
    .bind(now, now - service.timer.recheckMinutes * MINUTE, service.timer.settleAtOnce).all<OrderRow>()
  for (const order of results) {
    try {
      const result = await checkWithStripe(env.DB, pay, env.ORDER_TOKEN_SECRET, order, now)
      if (result === 'nothing' && order.stripe_session_id) {
        // Still open after its end time: close it at Stripe, then the next run gives the stock back.
        await pay.end(order.stripe_session_id)
      }
    } catch (error) {
      log('settle-failed', { order: order.id, reason: error instanceof Error ? error.name : 'unknown' })
    }
  }
}

export const notice = (db: D1Database, kind: string, detail: string, now: number) =>
  db.prepare('INSERT OR IGNORE INTO notice (kind, detail, created_at) VALUES (?, ?, ?)').bind(kind, detail, now)

/** Looks for things that should not exist and tells the owner. It repairs nothing by itself. */
async function compare(env: Env, now: number) {
  const { results: stuck } = await env.DB.prepare("SELECT event_id FROM stripe_event WHERE handled_at IS NULL AND received_at <= ? LIMIT 10")
    .bind(now - 30 * MINUTE).all<{ event_id: string }>()
  const { results: old } = await env.DB.prepare("SELECT number FROM orders WHERE state = 'waiting' AND hold_until <= ? LIMIT 10")
    .bind(now - 60 * MINUTE).all<{ number: string }>()
  const statements = [
    ...stuck.map((e) => notice(env.DB, 'payment-message-not-handled', e.event_id, now)),
    ...old.map((o) => notice(env.DB, 'order-waits-too-long', o.number, now)),
    ...(emailReady(env) ? [] : [env.DB.prepare(`INSERT OR IGNORE INTO notice (kind, detail, created_at)
      SELECT 'emails-wait-no-email-service', 'emails', ? WHERE EXISTS (SELECT 1 FROM email_job WHERE state = 'waiting')`).bind(now)]),
  ]
  if (statements.length) await env.DB.batch(statements)
}

/**
 * Deletes whole orders after the promised number of days, whatever their state, and old technical rows.
 * Undecided orders end first, so the trigger gives back any stock they hold. The owner gets a notice.
 */
export async function cleanup(db: D1Database, now: number) {
  await db.batch([
    db.prepare("UPDATE orders SET state = 'expired' WHERE delete_after <= ? AND state = 'waiting'").bind(now),
    db.prepare(`INSERT OR IGNORE INTO notice (kind, detail, created_at)
      SELECT 'order-deleted-undecided', number || COALESCE(' ' || payment_id, ''), ?1 FROM orders WHERE delete_after <= ?1 AND state = 'needs_owner'`).bind(now),
    db.prepare("UPDATE orders SET state = 'cancelled' WHERE delete_after <= ? AND state = 'needs_owner'").bind(now),
    db.prepare('DELETE FROM email_job WHERE delete_after <= ?').bind(now),
    db.prepare("DELETE FROM orders WHERE delete_after <= ?").bind(now),
    db.prepare('DELETE FROM stripe_event WHERE received_at <= ?').bind(now - service.keepDays.notices * DAY),
    db.prepare('DELETE FROM notice WHERE created_at <= ?').bind(now - service.keepDays.notices * DAY),
    db.prepare("DELETE FROM counter WHERE day <= strftime('%Y-%m-%d', ? / 1000, 'unixepoch')").bind(now - service.keepDays.counts * DAY),
    db.prepare("DELETE FROM guide_spend WHERE length(period) = 10 AND period <= strftime('%Y-%m-%d', ? / 1000, 'unixepoch')").bind(now - service.keepDays.counts * DAY),
  ])
}
