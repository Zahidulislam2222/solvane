import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { choiceName, money, productName } from '../../shared/naming'
import { forgetAttempt, isAbout, openOrder } from '../features/checkout/attempt'
import { Sums } from '../features/checkout/sums'
import { Photo } from '../features/product/photo'
import { ApiError, api, type OrderView } from '../lib/api'
import { cart } from '../lib/cart'
import { langOf, pageMeta } from '../lib/meta'
import { useShop } from '../lib/shop'
import type { Route } from './+types/order'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '/order', 'order')

/** The id and the secret are in the part of the address after "#". Browsers never send that part to any server. */
export default function Order() {
  const { language, words } = useShop()
  const t = words.order
  const { hash } = useLocation()
  const [order, setOrder] = useState<OrderView | null>(null)
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => {
    const query = new URLSearchParams(hash.slice(1))
    const link = { id: query.get('id') ?? '', key: query.get('key') ?? '' }
    if (!link.id || !link.key) { setProblem('missing'); return }
    let here = true
    let again: ReturnType<typeof setTimeout> | undefined
    api.order(link).then((o) => {
      if (!here) return
      setOrder(o)
      setProblem(null)
      if (!['waiting', 'new', 'expired'].includes(o.state) && openOrder()?.id === link.id) {
        if (isAbout(cart.lines())) cart.clear()
        forgetAttempt()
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
  if (!order) return <main id="content" className="page narrow"><h1>{t.title}</h1><p role="status">{t.loading}</p></main>
  const [title, text] = t.state[order.state] ?? t.state.new!
  const day = new Intl.DateTimeFormat(language === 'fr' ? 'fr-CA' : 'en-CA', { dateStyle: 'long' }).format(order.deleted)
  return (
    <main id="content" className="page narrow order" data-order-state={order.state}>
      <h1>{t.title}</h1>
      <div className={`order-state is-${order.state}`} role="status"><h2>{title}</h2><p>{text}</p>{order.email && t.email[order.email] && <p>{t.email[order.email]}</p>}</div>
      {problem === 'failed' && <p className="notice" role="alert">{t.stale}</p>}
      <p>{t.number}: <strong className="order-number">{order.number}</strong>{order.area && <>. {t.area(order.area)}.</>}</p>
      <ul className="lines">
        {order.lines.map((l) => (
          <li key={`${l.product}|${l.skus.join()}`}><Photo skus={l.skus} alt="" sizes="7rem" />
            <div><p className="line-name">{l.qty} × {productName(language, l.product)}</p><p className="quiet">{choiceName(language, l.product, l.skus)}</p><p>{money(language, l.qty * l.unit)}</p></div></li>
        ))}
      </ul>
      <Sums {...order} />
      <p>{t.keep(day)}</p>
      <p><Link className="button is-quiet" to={`/${language}`}>{words.lost.action}</Link></p>
    </main>
  )
}
