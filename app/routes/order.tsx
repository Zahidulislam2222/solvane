import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { live } from '../../shared/live'
import { choiceName, money, productName } from '../../shared/naming'
import { draft, forgetAttempt, isAbout, openOrder } from '../features/checkout/attempt'
import { Sums } from '../features/checkout/sums'
import { OrderActions } from '../features/order/actions'
import { Photo } from '../features/product/photo'
import { ApiError, api, type OrderLink, type OrderView } from '../lib/api'
import { cart } from '../lib/cart'
import { langOf, pageMeta } from '../lib/meta'
import { usePages } from '../lib/pages'
import { useShop } from '../lib/shop'
import { day } from '../ui/show'
import '../ui/pages-more.css'
import type { Route } from './+types/order'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '/order', 'order')

/** The id and the secret are in the part of the address after "#". Browsers never send that part to any server. */
export default function Order() {
  const { language, words } = useShop()
  const t = words.order
  const p = usePages().order
  const { hash } = useLocation()
  const [order, setOrder] = useState<OrderView | null>(null)
  const [link, setLink] = useState<OrderLink | null>(null)
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => {
    const query = new URLSearchParams(hash.slice(1))
    const wanted = { id: query.get('id') ?? '', key: query.get('key') ?? '' }
    if (!wanted.id || !wanted.key) { setProblem('missing'); return }
    setLink(wanted)
    let here = true
    let again: ReturnType<typeof setTimeout> | undefined
    api.order(wanted).then((o) => {
      if (!here) return
      setOrder(o)
      setProblem(null)
      if (!['waiting', 'new', 'expired'].includes(o.state) && openOrder()?.id === wanted.id) {
        if (isAbout(cart.lines())) cart.clear()
        forgetAttempt()
        draft.forget()
      }
      if ((o.state === 'waiting' || o.email === 'waiting') && round < 40) again = setTimeout(() => setRound((n) => n + 1), o.state === 'waiting' ? 3000 : 15_000)
    }, (error: unknown) => {
      if (!here) return
      const gone = error instanceof ApiError && error.code === 'not-found'
      setProblem(gone ? 'missing' : 'failed')
      if (!gone && round < 40) again = setTimeout(() => setRound((n) => n + 1), 8000)
    })
    return () => { here = false; clearTimeout(again) }
  }, [hash, round])

  if (problem === 'missing') return <main id="content" className="page narrow"><h1>{t.title}</h1><p><strong>{t.missing}</strong> {t.missingNote}</p><p><Link className="button" to={`/${language}`}>{words.lost.action}</Link></p></main>
  if (problem && !order) return <main id="content" className="page narrow"><h1>{t.title}</h1><p role="alert">{t.failed}</p><p><button type="button" className="button" onClick={() => setRound((n) => n + 1)}>{words.cart.again}</button></p></main>
  if (!order || !link) return <main id="content" className="page narrow"><h1>{t.title}</h1><p role="status">{t.loading}</p></main>
  const sent = order.state === 'prepared' && order.sent !== null
  const [title, text] = sent ? [p.sentTitle, p.sentText] : t.state[order.state] ?? t.state.new!
  const steps = order.mode === 'pickup' ? ['paid', 'ready', 'closed'] as const : ['paid', 'prepared', 'sent', 'closed'] as const
  const at = order.state === 'paid' ? 0 : order.state === 'closed' ? steps.length - 1 : sent ? 2 : order.state === 'prepared' ? 1 : -1
  return (
    <main id="content" className="page narrow order" data-order-state={order.state}>
      <p className="only-print"><strong>Solvane</strong></p>
      <h1>{t.title}</h1>
      <div className={`order-state is-${order.state}`} role="status"><h2>{title}</h2><p>{text}</p>{order.email && t.email[order.email] && <p>{t.email[order.email]}</p>}</div>
      {at >= 0 && <ol className="steps">{steps.map((s, i) => <li key={s} className={i <= at ? 'is-done' : ''} aria-current={i === at ? 'step' : undefined}>{p.steps[s]}</li>)}</ol>}
      {problem === 'failed' && <p className="notice" role="alert">{t.stale}</p>}
      {order.refunds.map((r, i) => <p key={i} className="notice">{p.refund(money(language, r.amount), r.done)}</p>)}
      {order.returns.map((r, i) => <div key={i} className="notice"><p>{p.returns[r.state]}</p>{r.answer && <p>{p.returnsAnswer} {r.answer}</p>}</div>)}
      <dl className="facts">
        <div><dt>{t.number}</dt><dd><strong className="order-number">{order.number}</strong></dd></div>
        <div><dt>{p.placed}</dt><dd>{day(language, order.created)}</dd></div>
        <div><dt>{order.mode === 'pickup' ? p.pickupAt : p.to}</dt><dd>{order.name && <>{order.name}<br /></>}{order.mode === 'pickup' ? live().rules.pickup[language] : order.address ?? order.area}</dd></div>
        {order.carrier && <div><dt>{p.carrier}</dt><dd>{order.carrier}</dd></div>}
        {order.tracking && <div><dt>{p.tracking}</dt><dd>{order.tracking}</dd></div>}
      </dl>
      <ul className="lines">
        {order.lines.map((l) => (
          <li key={l.line}><Photo skus={l.skus} alt="" sizes="7rem" />
            <div><p className="line-name">{l.qty} × {productName(language, l.product)}</p><p className="quiet">{choiceName(language, l.product, l.skus)}</p><p>{money(language, l.qty * l.unit)}</p></div></li>
        ))}
      </ul>
      <Sums {...order} />
      <p>{t.keep(day(language, order.deleted))}</p>
      <OrderActions order={order} link={link} onChange={setOrder} />
      <p className="row no-print"><Link className="button is-quiet" to={`/${language}`}>{words.lost.action}</Link>
        <button type="button" className="plain" onClick={() => window.print()}>{p.print}</button>
        <Link to={`/${language}/help#contact?order=${order.number}`}>{p.help}</Link></p>
    </main>
  )
}
