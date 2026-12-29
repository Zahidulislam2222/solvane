import { EMAIL_TEXT } from '../../content/email'
import site from '../../config/site.json'
import type { Language } from '../../content/names'
import { choiceName, money, productName, skuName } from '../../shared/naming'
import { byId, newTicket, ticketLink, type TicketKind } from './auth'
import { orderToken, threadToken } from './crypto'
import { emailReady, HOUR, log, MINUTE, service, shop, type Env } from './env'
import { linesOf, orderById, type LineRow, type OrderRow } from './orders'
import { loadShop } from './rules'

type Kinds = keyof (typeof EMAIL_TEXT)['en']['mail']
export type MailKind = 'paid' | Kinds
type Queue = { kind: MailKind; to: string; language: Language; order?: string; account?: string; data?: Record<string, string | number | boolean>; dedupe?: string
  /** Only while the account still has this password. */
  ifPassword?: string | null }

/** Puts an email in the queue. The same `dedupe` never sends twice. Links with a secret are made at the last moment, never stored. */
export function mail(db: D1Database, m: Queue, now: number) {
  return db.prepare(`INSERT OR IGNORE INTO mail (dedupe, kind, address, language, order_id, account_id, data, state, next_try_at, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'waiting', ?8, ?8
      WHERE ?9 IS NULL OR EXISTS (SELECT 1 FROM account WHERE id = ?6 AND password_hash = ?9)`)
    .bind(m.dedupe ?? crypto.randomUUID(), m.kind, m.to, m.language, m.order ?? null, m.account ?? null, m.data ? JSON.stringify(m.data) : null, now, m.ifPassword ?? null)
}
/** An email about an order, only when the order has an address. */
export const orderMail = (db: D1Database, order: OrderRow, kind: MailKind, now: number, data?: Queue['data'], dedupe?: string) =>
  (order.email ? [mail(db, { kind, to: order.email, language: order.language, order: order.id, data, dedupe }, now)] : [])

type Row = { id: number; kind: MailKind; address: string; language: Language; order_id: string | null; account_id: string | null; data: string | null; tries: number; created_at: number }
type Written = { subject: string; text: string; html: string }
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function lay(language: Language, subject: string, lines: string[], button: string, link: string, foot: string, rows: [string, string][] = []): Written {
  const all = lines.filter(Boolean)
  return {
    subject,
    text: [...all, '', ...rows.map(([a, b]) => `${a}: ${b}`), '', ...(button ? [`${button}: ${link}`, ''] : []), foot].join('\n'),
    html: `<!doctype html><html lang="${language}"><body style="font:16px/1.5 sans-serif;color:#1b2b3c">${all.map((l) => `<p>${escape(l)}</p>`).join('')}`
      + (rows.length ? `<table cellpadding="6">${rows.map(([a, b]) => `<tr><td>${escape(a)}</td><td align="right">${escape(b)}</td></tr>`).join('')}</table>` : '')
      + (button ? `<p><a href="${escape(link)}" style="display:inline-block;background:#1b2b3c;color:#fff;padding:12px 24px;text-decoration:none">${escape(button)}</a></p>` : '')
      + `<p style="font-size:14px">${escape(foot)}</p></body></html>`,
  }
}
export function writeConfirmation(order: OrderRow, lines: LineRow[], link: string): Written {
  const t = EMAIL_TEXT[order.language]
  const cash = (cents: number) => money(order.language, cents)
  const offer = order.discount - order.code_discount
  return lay(order.language, t.subject(order.number), [t.hello, t.honest], t.link, link, t.why(shop.personalDataDays), [
    ...lines.map((l): [string, string] => [`${l.qty} × ${productName(order.language, l.product_id)} (${choiceName(order.language, l.product_id, l.choice.split(','))})`, cash(l.qty * l.unit_price)]),
    ...(offer ? [[t.offer, `-${cash(offer)}`] as [string, string]] : []),
    ...(order.code_discount ? [[`${t.code} ${order.code}`, `-${cash(order.code_discount)}`] as [string, string]] : []),
    [order.mode === 'delivery' ? t.delivery : t.pickup, cash(order.delivery)],
    ...(JSON.parse(order.taxes) as { id: 'gst' | 'qst'; amount: number }[]).map((x): [string, string] => [t.tax[x.id], cash(x.amount)]),
    [t.total, cash(order.total)],
  ])
}

const TICKETS: Partial<Record<MailKind, TicketKind>> = { reset: 'reset', invite: 'invite', confirm: 'confirm', email: 'email' }
async function write(env: Env, row: Row, now: number): Promise<Written | null> {
  const t = EMAIL_TEXT[row.language]
  const data = JSON.parse(row.data ?? '{}') as Record<string, string & number & boolean>
  const sender = `Solvane, ${site.contact}. ${t.honest}`
  if (row.order_id) {
    const order = await orderById(env.DB, row.order_id)
    if (!order) return null
    const link = `${env.SITE_URL}/${order.language}/order#id=${order.id}&key=${await orderToken(env.ORDER_TOKEN_SECRET, order.id)}`
    if (row.kind === 'paid') return writeConfirmation(order, await linesOf(env.DB, order.id), link)
    const words = row.kind === 'sent' ? t.mail.sent(order.number, [order.carrier, order.tracking].filter(Boolean).join(', '))
      : row.kind === 'refund' ? t.mail.refund(order.number, money(row.language, data.amount!))
        : row.kind === 'returnAnswer' ? t.mail.returnAnswer(order.number, data.yes!, data.text!)
          : row.kind === 'cancelled' ? t.mail.cancelled(order.number, (data.sure as unknown) !== false)
            : row.kind === 'ready' || row.kind === 'returnAsked' ? t.mail[row.kind](order.number) : null
    return words && lay(row.language, words.subject, words.lines, words.button, link, sender)
  }
  const kind = TICKETS[row.kind]
  if (kind) {
    const account = row.account_id ? await byId(env.DB, row.account_id) : null
    // The address changed since this was asked for: the old mailbox gets no link any more.
    if (!account || (kind !== 'email' && account.email !== row.address)) return null
    const words = row.kind === 'invite' ? t.mail.invite(data.who!) : t.mail[row.kind as 'reset' | 'confirm' | 'email']()
    // The new address goes into the ticket, so only the person who reads that mailbox can take it over.
    const link = ticketLink(env, { ...account, language: row.language }, kind, await newTicket(env, account.id, kind, now, kind === 'email' ? row.address : null, row.id))
    return lay(row.language, words.subject, words.lines, words.button, link, sender)
  }
  if (row.kind === 'changed') { const w = t.mail.changed(data.what as unknown as 'email' | 'password' | 'twoStep'); return lay(row.language, w.subject, w.lines, '', '', sender) }
  if (row.kind === 'message' || row.kind === 'gotMessage') {
    const w = t.mail[row.kind]()
    return lay(row.language, w.subject, w.lines, w.button, `${env.SITE_URL}/${row.language}/messages#id=${data.thread}&key=${await threadToken(env.ORDER_TOKEN_SECRET, data.thread!)}`, sender)
  }
  if (row.kind === 'back') {
    const w = t.mail.back(skuName(row.language, data.sku!))
    return lay(row.language, w.subject, w.lines, w.button, `${env.SITE_URL}/${row.language}/products/${data.product}`, sender)
  }
  return null
}

/** Anyone can cause these with an address they typed. They have a smaller share of the day, and so have notes about changed accounts and new passwords, so orders always find room. */
const ANYONE = "('confirm', 'gotMessage', 'email', 'back')"

/** Sends a few waiting emails. A failed one waits longer each time, then is given up and shown to the team. */
export async function sendMail(env: Env, now: number, fetcher: typeof fetch = fetch) {
  if (!emailReady(env)) return
  const db = env.DB
  // Waiting since before the email service was switched on: too old to be useful, and it would arrive as a surprise.
  await db.prepare("UPDATE mail SET state = 'failed', address = NULL, data = NULL WHERE state = 'waiting' AND created_at <= ?").bind(now - service.mailTooOldHours * HOUR).run()
  const midnight = Math.floor(now / 86_400_000) * 86_400_000
  const sent = (await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(kind IN ${ANYONE}), 0) AS anyone, COALESCE(SUM(kind = 'changed'), 0) AS changes, COALESCE(SUM(kind = 'reset'), 0) AS resets FROM mail WHERE state = 'sent' AND sent_at >= ?`).bind(midnight).first<{ n: number; anyone: number; changes: number; resets: number }>())!
  const room = Math.min(service.timer.emailsAtOnce, shop.emailsPerDay - sent.n)
  const closed = [...(sent.anyone >= shop.emailsPerDayAnyone ? [`AND kind NOT IN ${ANYONE}`] : []), ...(sent.changes >= shop.emailsPerDayChanges ? ["AND kind <> 'changed'"] : []), ...(sent.resets >= shop.emailsPerDayResets ? ["AND kind <> 'reset'"] : [])].join(' ')
  if (room <= 0 || closed) await db.prepare("INSERT OR IGNORE INTO notice (kind, detail, created_at) VALUES ('emails-full', ?, ?)").bind(new Date(now).toISOString().slice(0, 10), now).run()
  if (room <= 0) return
  await loadShop(db)
  // Someone waits for a new password right now. Orders have their page.
  const { results } = await db.prepare(`SELECT id FROM mail WHERE state = 'waiting' AND next_try_at <= ? ${closed} ORDER BY kind IN ('reset', 'invite') DESC, kind IN ('email', 'confirm') DESC, next_try_at LIMIT ?`)
    .bind(now, room).all<{ id: number }>()
  for (const { id } of results) {
    // Taken by one run only: the timer and a request can be here at the same moment.
    const row = await db.prepare("UPDATE mail SET tries = tries + 1, next_try_at = ? WHERE id = ? AND state = 'waiting' AND next_try_at <= ? RETURNING *")
      .bind(now + 2 * MINUTE, id, now).first<Row>()
    if (!row) continue
    let ok = false
    let reason: string
    try {
      const written = await write(env, row, now)
      if (!written) { await db.prepare('DELETE FROM mail WHERE id = ?').bind(id).run(); continue }
      const endpoint = env.SITE_ENV === 'local' && env.MAIL_ENDPOINT ? env.MAIL_ENDPOINT : service.resend.endpoint
      const answer = await fetcher(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': `solvane-${id}-${row.tries}` },
        body: JSON.stringify({ from: env.MAIL_FROM, to: [row.address], reply_to: site.contact, ...written }),
        signal: AbortSignal.timeout(service.resend.timeoutMs),
      })
      ok = answer.ok
      reason = String(answer.status)
    } catch (error) {
      reason = error instanceof Error ? error.name : 'unknown'
    }
    if (ok) {
      await db.prepare("UPDATE mail SET state = 'sent', address = NULL, data = NULL, sent_at = ? WHERE id = ?").bind(now, id).run()
    } else {
      const over = row.tries >= shop.emailTries
      const wait = service.timer.retryMinutes[Math.min(row.tries, service.timer.retryMinutes.length) - 1]! * MINUTE
      await db.prepare('UPDATE mail SET state = ?1, address = CASE WHEN ?2 THEN NULL ELSE address END, data = CASE WHEN ?2 THEN NULL ELSE data END, next_try_at = ?3 WHERE id = ?4')
        .bind(over ? 'failed' : 'waiting', over ? 1 : 0, now + wait, id).run()
      log('email-not-sent', { mail: id, kind: row.kind, tries: row.tries, reason })
    }
  }
}
