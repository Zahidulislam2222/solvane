import { DAY, emailReady, log, MINUTE, service, shop, type Env } from './env'
import { sendMail } from './mail'
import { finishRefunds, tellWaiting } from './order-work'
import { checkWithStripe, type OrderRow } from './orders'
import type { PaymentGateway } from './payment'
import { loadShop } from './rules'

export type Job = 'settle' | 'emails' | 'compare' | 'cleanup'

/** One small job for each run, in turn, so a run stays inside the free plan's processor time. */
export const jobFor = (time: number) => service.timer.turns[Math.floor(time / (5 * MINUTE)) % service.timer.turns.length] as Job

export async function runJob(job: Job, env: Env, pay: PaymentGateway, now: number) {
  if (job === 'settle') {
    await settleOld(env, pay, now)
    await finishRefunds(env, pay, now)
  }
  if (job === 'emails') {
    await loadShop(env.DB)
    await tellWaiting(env.DB, now)
    await sendMail(env, now)
  }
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
      SELECT 'emails-wait-no-email-service', 'emails', ? WHERE EXISTS (SELECT 1 FROM mail WHERE state = 'waiting')`).bind(now)]),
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
    db.prepare("DELETE FROM orders WHERE delete_after <= ?").bind(now),
    db.prepare('DELETE FROM mail WHERE created_at <= ?').bind(now - shop.personalDataDays * DAY),
    db.prepare('DELETE FROM session WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM ticket WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM sign_in_try WHERE last_at <= ?').bind(now - DAY),
    db.prepare("DELETE FROM thread WHERE changed_at <= ?").bind(now - service.keepDays.messages * DAY),
    db.prepare('DELETE FROM stock_alert WHERE created_at <= ?').bind(now - service.keepDays.alerts * DAY),
    db.prepare('DELETE FROM activity WHERE at <= ?').bind(now - service.keepDays.activity * DAY),
    // These two lists have to stay, the names in them not.
    db.prepare("UPDATE stock_change SET who = 'team' WHERE created_at <= ? AND who <> 'team'").bind(now - service.keepDays.activity * DAY),
    db.prepare("UPDATE shop_rules SET who = 'team' WHERE created_at <= ? AND who <> 'team'").bind(now - service.keepDays.activity * DAY),
    // Customers who never came back. Nobody in the team is ever deleted by the timer.
    db.prepare("DELETE FROM account WHERE role = 'customer' AND seen_at <= ?").bind(now - service.account.idleDays * DAY),
    // Photos that were uploaded but never used in a product.
    db.prepare(`DELETE FROM photo WHERE created_at <= ? AND NOT EXISTS (SELECT 1 FROM own_product WHERE instr(value, photo.id) > 0)`).bind(now - DAY),
    db.prepare('DELETE FROM stripe_event WHERE received_at <= ?').bind(now - service.keepDays.notices * DAY),
    db.prepare('DELETE FROM notice WHERE created_at <= ?').bind(now - service.keepDays.notices * DAY),
    db.prepare("DELETE FROM counter WHERE day <= strftime('%Y-%m-%d', ? / 1000, 'unixepoch')").bind(now - service.keepDays.counts * DAY),
    db.prepare("DELETE FROM guide_spend WHERE length(period) = 10 AND period <= strftime('%Y-%m-%d', ? / 1000, 'unixepoch')").bind(now - service.keepDays.counts * DAY),
  ])
}
