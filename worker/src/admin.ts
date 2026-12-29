import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { html } from 'hono/html'
import { choiceName, money, productName } from '../../shared/naming'
import { adminReady, log, type Env } from './env'
import { linesOf, type LineRow, type OrderRow, type State } from './orders'

const NEXT: Partial<Record<State, [State, string][]>> = {
  paid: [['prepared', 'Mark as prepared'], ['cancelled', 'Cancel and return stock']],
  prepared: [['closed', 'Close']],
  needs_owner: [['closed', 'Solved, keep the stock taken'], ['cancelled', 'Cancel, return any stock it holds']],
}
export const LABEL: Record<State, string> = {
  new: 'New', waiting: 'Waiting for payment', paid: 'Paid (test)', expired: 'Ended without payment', needs_owner: 'Needs you',
  prepared: 'Prepared', closed: 'Closed', cancelled: 'Cancelled',
}

const keySets = new Map<string, JWTVerifyGetKey>()
function keysOf(domain: string) {
  if (!keySets.has(domain)) keySets.set(domain, createRemoteJWKSet(new URL(`https://${domain}/cdn-cgi/access/certs`)))
  return keySets.get(domain)!
}

/** Cloudflare Access stands in front of /admin. The Worker checks its signed pass again, so a side address does not help. */
export async function ownerOf(env: Env, request: Request, keys?: JWTVerifyGetKey): Promise<string | null> {
  const pass = request.headers.get('cf-access-jwt-assertion')
  if (!adminReady(env) || !pass) return null
  try {
    const { payload } = await jwtVerify(pass, keys ?? keysOf(env.ACCESS_TEAM_DOMAIN!), {
      issuer: `https://${env.ACCESS_TEAM_DOMAIN}`, audience: env.ACCESS_AUDIENCE!, algorithms: ['RS256'],
    })
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : ''
    const allowed = env.ACCESS_EMAILS!.toLowerCase().split(',').map((e) => e.trim()).filter(Boolean)
    return allowed.includes(email) ? email : null
  } catch {
    return null
  }
}

/** One change at a time, and only from the state the owner was looking at. */
export async function changeState(db: D1Database, id: string, from: string, to: string): Promise<boolean> {
  if (!NEXT[from as State]?.some(([state]) => state === to)) return false
  const row = await db.prepare('UPDATE orders SET state = ? WHERE id = ? AND state = ? RETURNING id').bind(to, id, from).first()
  if (row) log('order-changed', { order: id, from, to })
  return row !== null
}

export async function adminPage(env: Env, message = '', before = Number.MAX_SAFE_INTEGER) {
  const size = 25
  const [{ results: normal }, { results: urgent }, { results: notices }, { results: stock }, guide] = await Promise.all([
    env.DB.prepare("SELECT * FROM orders WHERE created_at < ? AND state NOT IN ('expired', 'needs_owner') ORDER BY created_at DESC LIMIT ?").bind(before, size).all<OrderRow>(),
    // Always all of them on every page, so paging can never hide one.
    env.DB.prepare("SELECT * FROM orders WHERE state = 'needs_owner' ORDER BY created_at DESC LIMIT 50").all<OrderRow>(),
    env.DB.prepare('SELECT kind, detail, created_at FROM notice ORDER BY created_at DESC LIMIT 10').all<{ kind: string; detail: string; created_at: number }>(),
    env.DB.prepare('SELECT sku_id, available FROM stock ORDER BY available, sku_id LIMIT 8').all<{ sku_id: string; available: number }>(),
    env.DB.prepare('SELECT period AS month, spent, answers FROM guide_spend WHERE length(period) = 7 ORDER BY period DESC LIMIT 1').first<{ month: string; spent: number; answers: number }>(),
  ])
  const orders = [...urgent, ...normal]
  const lines = new Map<string, LineRow[]>()
  for (const o of orders) lines.set(o.id, await linesOf(env.DB, o.id))
  const time = (t: number) => new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' }).format(t)

  return html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Orders, Solvane</title><link rel="stylesheet" href="/admin/style.css"></head>
<body><main><h1>Orders</h1>
<p>Test payments only. Nothing is shipped. Times are Montreal time.</p>
${message ? html`<p role="status" class="message">${message}</p>` : ''}
${notices.length ? html`<section><h2>To look at</h2><ul>${notices.map((n) => html`<li>${n.kind.replaceAll('-', ' ')}: ${n.detail} (${time(n.created_at)})</li>`)}</ul></section>` : ''}
${orders.length ? orders.map((o) => html`<article class="${o.state === 'needs_owner' ? 'urgent' : ''}">
  <h2>${o.number}</h2><p><strong>${LABEL[o.state]}</strong>, ${time(o.created_at)}, ${o.mode === 'pickup' ? 'pickup' : `delivery to ${o.postal_area}`}, ${o.language === 'fr' ? 'French' : 'English'}</p>
  ${o.owner_note ? html`<p class="message">${o.owner_note}. Look at the payment in Stripe${o.payment_id ? html` (${o.payment_id})` : ''}.</p>` : ''}
  <ul>${lines.get(o.id)!.map((l) => html`<li>${l.qty} × ${productName('en', l.product_id)}: ${choiceName('en', l.product_id, l.choice.split(','))}</li>`)}</ul>
  <p>Total ${money('en', o.total)}</p>
  ${(NEXT[o.state] ?? []).map(([to, label]) => html`<form method="post" action="/admin/orders/${o.id}">
    <input type="hidden" name="from" value="${o.state}"><input type="hidden" name="to" value="${to}"><button>${label}</button></form>`)}
</article>`) : html`<p>No orders yet. They appear here as soon as someone goes to the payment page.</p>`}
${normal.length === size ? html`<p><a href="/admin?before=${normal.at(-1)!.created_at}">Older orders</a></p>` : ''}
<section><h2>Lowest stock</h2><ul>${stock.map((s) => html`<li>${s.sku_id}: ${s.available}</li>`)}</ul></section>
${guide ? html`<section><h2>AI guide in ${guide.month}</h2><p>${guide.answers} answers, about US$${(guide.spent / 1e6).toFixed(2)}.</p></section>` : ''}
</main></body></html>`
}

export const ADMIN_CSS = `body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#e6e9e9;color:#1d2a3a}main{max-width:60rem;margin:auto;padding:1.5rem 1rem 4rem}
article{background:#fff;padding:1rem 1.25rem;margin:0 0 1rem;border-left:6px solid #1d2a3a}article.urgent{border-color:#b3261e}h2{font-size:1.15rem;margin:0 0 .25rem}
form{display:inline-block;margin:0 .5rem .25rem 0}button{font:inherit;min-height:44px;padding:0 1rem;background:#1d2a3a;color:#fff;border:0;cursor:pointer}
button:focus-visible,a:focus-visible{outline:3px solid #1d2a3a;outline-offset:3px}.message{border:2px solid currentColor;padding:.5rem .75rem;background:#fff}`
