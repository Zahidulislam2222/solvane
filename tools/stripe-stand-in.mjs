// Takes the place of Stripe in the browser tests on this computer: only the four calls the shop makes, and a page with a button to pay.
// The real Stripe test mode is checked by tests/browser/real-payment.spec.ts.
import { createHmac, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { URLSearchParams } from 'node:url'

export function payStandIn({ port, shop, secret }) {
  const sessions = new Map()
  const refunds = new Map()
  const id = (kind) => `${kind}_${randomBytes(12).toString('hex')}`
  const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:18px sans-serif;max-width:30rem;margin:4rem auto;padding:0 1rem"><h1>${title}</h1>${body}</body></html>`
  async function tell(type, object) {
    const body = JSON.stringify({ id: id('evt'), object: 'event', type, data: { object } })
    const at = Math.floor(Date.now() / 1000)
    const signature = createHmac('sha256', secret).update(`${at}.${body}`).digest('hex')
    return fetch(`${shop}/api/stripe`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'stripe-signature': `t=${at},v1=${signature}` } })
  }
  async function handle(method, path, form) {
    const json = (body, status = 200) => ({ status, type: 'application/json', body: JSON.stringify(body) })
    const [, one] = /^\/v1\/checkout\/sessions\/(\w+)/.exec(path) ?? []
    if (method === 'POST' && path === '/v1/checkout/sessions') {
      const metadata = Object.fromEntries([...form].filter(([k]) => k.startsWith('metadata[')).map(([k, v]) => [k.slice(9, -1), v]))
      let total = 0
      for (const [k, v] of form) if (k.endsWith('[price_data][unit_amount]')) total += Number(v)
      const session = { id: id('cs_test'), object: 'checkout.session', status: 'open', payment_status: 'unpaid', amount_total: total, currency: form.get('line_items[0][price_data][currency]'), livemode: false, metadata, payment_intent: null }
      session.url = `http://localhost:${port}/pay/${session.id}`
      sessions.set(session.id, { session, success: form.get('success_url'), cancel: form.get('cancel_url') })
      return json(session)
    }
    if (one) {
      const found = sessions.get(one)
      if (!found) return json({ error: { type: 'invalid_request_error', message: 'No such session' } }, 404)
      if (path.endsWith('/expire') && found.session.status === 'open') found.session.status = 'expired'
      return json(found.session)
    }
    if (method === 'POST' && path === '/v1/refunds') {
      const refund = { id: id('re'), object: 'refund', status: 'succeeded', amount: Number(form.get('amount')), payment_intent: form.get('payment_intent') }
      refunds.set(refund.id, refund)
      return json(refund)
    }
    if (path === '/refunds') return json([...refunds.values()])
    const [, paying] = /^\/pay\/(\w+)$/.exec(path) ?? []
    const found = sessions.get(paying)
    if (found && method === 'POST' && found.session.status === 'open') {
      Object.assign(found.session, { status: 'complete', payment_status: 'paid', payment_intent: id('pi') })
      await tell('checkout.session.completed', found.session)
      return { status: 303, location: found.success, body: '' }
    }
    if (found) return { status: 200, type: 'text/html', body: page('Test payment', `<p>${(found.session.amount_total / 100).toFixed(2)} ${found.session.currency.toUpperCase()}</p><form method="post"><button>Pay</button></form><p><a href="${found.cancel}">Back to the shop</a></p>`) }
    return json({ error: { type: 'invalid_request_error', message: 'Unknown' } }, 404)
  }
  createServer((request, response) => {
    let text = ''
    request.on('data', (d) => { text += d })
    request.on('end', () => {
      handle(request.method, new URL(request.url, shop).pathname, new URLSearchParams(text)).then((a) => {
        response.writeHead(a.status, { 'content-type': a.type ?? 'text/plain', ...(a.location && { location: a.location }) }).end(a.body)
      }, (e) => response.writeHead(500).end(String(e)))
    })
  }).listen(port, '127.0.0.1')
}
