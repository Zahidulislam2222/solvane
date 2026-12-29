import { Link } from 'react-router'
import { useAction } from '../ui/form'
import { useTeamContext } from './context'
import { Empty, Page, Problem, team, teamMeta, when } from './kit'
import { SalesChart, SalesNumbers } from './sales-chart'

export const meta = () => teamMeta('Today')
const NOTICE: Record<string, (detail: string) => string> = {
  'refund-failed': (d) => `Stripe refused the refund for order ${d}. Open the order and try again, or refund it in Stripe.`,
  'payment-without-order': (d) => `A payment arrived for an order that does not exist (${d}). Look at it in Stripe.`,
  'payment-message-not-handled': (d) => `A message from Stripe (${d}) could not be handled. Compare the newest payments in Stripe with your orders.`,
  'order-waits-too-long': (d) => `Order ${d} waits for its payment longer than it should. Look at it in Stripe.`,
  'emails-wait-no-email-service': () => 'Emails are waiting, but the email service is not connected.',
  'emails-full': (d) => `The number of emails for one day was reached on ${d}. Some went out later or not at all. If it happens often, the email plan is too small, or someone misuses a form.`,
  'order-deleted-undecided': (d) => `Order ${d} reached its end without a decision and was deleted. Check the payment in Stripe.`,
}

export default function TodayPage() {
  const { me, today: t, problem, refresh } = useTeamContext()
  const { error, run } = useAction()
  const row = (n: number | undefined, one: string, many: string, to: string) => (n ? <li key={to}><Link to={`/staff${to}`}><b>{n}</b> {n === 1 ? one : many}</Link></li> : null)
  const todo = t && [
    row(t.urgent, 'order needs a decision', 'orders need a decision', '/orders?list=urgent'), row(t.toPrepare, 'order to prepare', 'orders to prepare', '/orders?list=prepare'),
    row(t.toShip, 'parcel to send', 'parcels to send', '/orders?list=ship'), row(t.toPickUp, 'order waits for pickup', 'orders wait for pickup', '/orders?list=pickup'),
    row(t.returns, 'return to handle', 'returns to handle', '/returns'), row(t.messages, 'message to answer', 'messages to answer', '/messages'), row(t.reviews, 'review to read', 'reviews to read', '/reviews'),
  ].filter(Boolean)
  const owner = me.role === 'owner'
  return (
    <Page title={`Hello ${me.name.split(' ')[0]}`} ready={Boolean(t)} error={problem}>
      {t && problem && <p className="notice is-bad" role="alert">The shop does not answer right now. These numbers may be old. It asks again every minute.</p>}
      {t && (<>
        {!t.open && <p className="notice is-bad">The shop is paused. Nobody can order. {owner && <Link to="/staff/settings">Open it again</Link>}</p>}
        <Problem code={error} />
        {t.notices.map((n) => (
          <div key={n.id} className="notice is-bad"><p>{NOTICE[n.kind]?.(n.detail ?? '') ?? `${n.kind}: ${n.detail ?? ''}`} <span className="quiet">{when(n.created_at)}</span></p>
            <p><button type="button" className="plain" onClick={() => void run(async () => { await team(`/notices/${n.id}/done`, {}); await refresh() })}>I took care of it</button></p></div>
        ))}
        <section><h2>What waits for you</h2>{todo!.length ? <ul className="todo">{todo}</ul> : <Empty>Nothing. Everything is done.</Empty>}</section>
        {owner && t.sales && <section><h2>Sales</h2><SalesNumbers sales={t.sales} /><SalesChart days={t.sales.days} /></section>}
        <section><h2>Running low</h2>
          {t.low.length ? <div className="table"><table><thead><tr><th>Part</th><th className="num">Left</th><th className="num">Customers waiting</th></tr></thead>
            <tbody>{t.low.map((l) => <tr key={l.sku}><td><Link to={`/staff/stock?search=${encodeURIComponent(l.name)}`}>{l.name}</Link></td><td className="num">{l.left === 0 ? <strong className="bad">Sold out</strong> : l.left}</td><td className="num">{l.waiting || ''}</td></tr>)}</tbody></table></div>
            : <Empty>Enough of everything.</Empty>}</section>
        {owner && (!me.twoStep || !t.email) && (
          <section><h2>Good to do</h2><ul className="todo">
            {!me.twoStep && <li><Link to="/staff/me">Turn on two-step sign-in</Link> <span className="quiet">Your account can change prices and pay money back.</span></li>}
            {!t.email && <li>Connect the email service <span className="quiet">Until then, customers see everything on their order page, and password links are given out by you.</span></li>}
          </ul></section>
        )}
        {owner && t.guide && <p className="quiet">The AI guide answered {t.guide.answers} questions this month and used US${(t.guide.spent / 1e6).toFixed(2)} of its US${((t.limit ?? 0) / 1e6).toFixed(2)} limit.</p>}
      </>)}
    </Page>
  )
}
