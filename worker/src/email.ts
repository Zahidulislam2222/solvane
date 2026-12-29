import { EMAIL_TEXT } from '../../content/email'
import { choiceName, money, productName } from '../../shared/naming'
import { emailReady, log, MINUTE, service, shop, type Env } from './env'
import { linesOf, orderById, type LineRow, type OrderRow } from './orders'
import { orderToken } from './crypto'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Plain, fixed text. Nothing a visitor typed appears in it. */
export function writeEmail(order: OrderRow, lines: LineRow[], link: string) {
  const t = EMAIL_TEXT[order.language]
  const cash = (cents: number) => money(order.language, cents)
  const rows: [string, string][] = [
    ...lines.map((l): [string, string] => [
      `${l.qty} × ${productName(order.language, l.product_id)} (${choiceName(order.language, l.product_id, l.choice.split(','))})`,
      cash(l.qty * l.unit_price),
    ]),
    ...(order.discount ? [[t.offer, `-${cash(order.discount)}`] as [string, string]] : []),
    [order.mode === 'delivery' ? t.delivery : t.pickup, cash(order.delivery)],
    ...(JSON.parse(order.taxes) as { id: 'gst' | 'qst'; amount: number }[]).map((x): [string, string] => [t.tax[x.id], cash(x.amount)]),
    [t.total, cash(order.total)],
  ]
  const why = t.why(shop.personalDataDays)
  const text = [t.hello, t.honest, '', ...rows.map(([a, b]) => `${a}: ${b}`), '', `${t.link}: ${link}`, '', why].join('\n')
  const html = `<!doctype html><html lang="${order.language}"><body style="font:16px/1.5 sans-serif;color:#1d2a3a">`
    + `<p>${escape(t.hello)}</p><p><strong>${escape(t.honest)}</strong></p><table cellpadding="6">`
    + rows.map(([a, b]) => `<tr><td>${escape(a)}</td><td align="right">${escape(b)}</td></tr>`).join('')
    + `</table><p><a href="${escape(link)}">${escape(t.link)}</a></p><p style="font-size:14px">${escape(why)}</p></body></html>`
  return { subject: t.subject(order.number), text, html }
}

/** Sends a few waiting emails. A failed one waits longer each time, then is given up and shown to the owner. */
export async function sendEmails(env: Env, now: number, fetcher: typeof fetch = fetch) {
  if (!emailReady(env)) return
  const midnight = Math.floor(now / 86_400_000) * 86_400_000
  const sent = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_job WHERE state = 'sent' AND sent_at >= ?").bind(midnight).first<{ n: number }>()
  const room = Math.min(service.timer.emailsAtOnce, shop.emailsPerDay - (sent?.n ?? 0))
  if (room <= 0) return
  const { results } = await env.DB.prepare("SELECT order_id, address, tries FROM email_job WHERE state = 'waiting' AND next_try_at <= ? ORDER BY next_try_at LIMIT ?")
    .bind(now, room).all<{ order_id: string; address: string; tries: number }>()
  for (const job of results) {
    const order = await orderById(env.DB, job.order_id)
    if (!order) continue
    const link = `${env.SITE_URL}/${order.language}/order#id=${order.id}&key=${await orderToken(env.ORDER_TOKEN_SECRET, order.id)}`
    let ok = false
    let reason: string
    try {
      const answer = await fetcher(service.resend.endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': `solvane-${order.id}` },
        body: JSON.stringify({ from: env.MAIL_FROM, to: [job.address], ...writeEmail(order, await linesOf(env.DB, order.id), link) }),
        signal: AbortSignal.timeout(service.resend.timeoutMs),
      })
      ok = answer.ok
      reason = String(answer.status)
    } catch (error) {
      reason = error instanceof Error ? error.name : 'unknown'
    }
    const tries = job.tries + 1
    if (ok) {
      await env.DB.prepare("UPDATE email_job SET state = 'sent', address = NULL, sent_at = ?, tries = ? WHERE order_id = ?").bind(now, tries, order.id).run()
    } else {
      const over = tries >= shop.emailTries
      const wait = service.timer.retryMinutes[Math.min(tries, service.timer.retryMinutes.length) - 1]! * MINUTE
      await env.DB.prepare('UPDATE email_job SET state = ?, address = CASE WHEN ? THEN NULL ELSE address END, tries = ?, next_try_at = ? WHERE order_id = ?')
        .bind(over ? 'failed' : 'waiting', over ? 1 : 0, tries, now + wait, order.id).run()
      log('email-not-sent', { order: order.id, tries, reason })
    }
  }
}
