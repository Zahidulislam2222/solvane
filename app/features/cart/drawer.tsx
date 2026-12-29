import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import shop from '../../../config/shop.json'
import { productById, resolveSelection } from '../../../shared/catalogue'
import { choiceName, money, productName, skuName } from '../../../shared/naming'
import { cart, useCart } from '../../lib/cart'
import { useShop } from '../../lib/shop'
import { Photo } from '../product/photo'
import { useQuote } from './quote'

export function CartDrawer({ open, onClose, note }: { open: boolean; onClose: () => void; note: string }) {
  const { language, words } = useShop()
  const t = words.cart
  const lines = useCart()
  const dialog = useRef<HTMLDialogElement>(null)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [attempt, setAttempt] = useState(0)
  const broken = lines.filter((l) => { const p = productById(l.product); return !p || !resolveSelection(p, l.skus) })
  const { quote, error, busy } = useQuote(open && !broken.length, lines, 'pickup', null, attempt)

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    if (!open && dialog.current?.open) dialog.current.close()
  }, [open])

  const go = () => {
    onClose()
    const leaves = pathname.includes('/products/')
    void navigate(`/${language}/checkout`, { replace: false, state: leaves ? { fromProduct: true } : null })
  }
  return (
    <dialog ref={dialog} className="drawer" aria-labelledby="cart-title" onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="drawer-inside">
        <header><h2 id="cart-title">{t.title}</h2><button type="button" className="close" onClick={onClose} aria-label={t.close}><span aria-hidden="true">×</span></button></header>
        <p className={note === t.full ? 'notice' : 'hidden'} role="status">{open ? note : ''}</p>
        {!lines.length && <div className="nothing"><p>{t.empty}</p><Link className="button is-quiet" to={`/${language}`} onClick={onClose}>{t.emptyAction}</Link></div>}
        <ul className="lines">
          {lines.map((l) => {
            const name = `${productName(language, l.product)}, ${choiceName(language, l.product, l.skus)}`
            const priced = quote?.lines.find((q) => q.product === l.product && q.skus.join() === l.skus.join())
            const known = !broken.includes(l)
            return (
              <li key={`${l.product}|${l.skus.join()}`}>
                {known ? <Photo skus={l.skus} alt="" sizes="7rem" /> : <span className="photo" />}
                <div>
                  <p className="line-name">{productName(language, l.product)}</p>
                  <p className="quiet">{known ? choiceName(language, l.product, l.skus) : t.gone}</p>
                  <div className="line-tools">
                    {known && (
                      <span className="count" role="group" aria-label={`${t.amount}: ${name}`}>
                        <button type="button" onClick={() => cart.set(l, l.qty - 1)} aria-label={t.less(name)}>−</button>
                        <output>{l.qty}</output>
                        <button type="button" onClick={() => cart.set(l, l.qty + 1)} disabled={l.qty >= shop.maxPerLine} aria-label={t.moreOf(name)}>+</button>
                      </span>
                    )}
                    <button type="button" className="plain" onClick={() => cart.set(l, 0)} aria-label={t.removeOf(name)}>{t.remove}</button>
                    <span className="line-price">{priced ? money(language, priced.total) : ''}</span>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        {lines.length > 0 && (
          <footer aria-busy={busy}>
            {error && <div className="notice" role="alert"><p>{t.failed}</p><button type="button" className="button is-quiet" onClick={() => setAttempt((n) => n + 1)}>{t.again}</button></div>}
            {quote && quote.short.length > 0 && <p className="notice" role="alert">{t.short(quote.short.map((s) => skuName(language, s)).join(', '))}</p>}
            {quote && (
              <dl className="sums">
                <div><dt>{t.products}</dt><dd>{money(language, quote.subtotal)}</dd></div>
                {quote.discount > 0 && <div><dt>{t.offer}</dt><dd>−{money(language, quote.discount)}</dd></div>}
                <div className="is-total"><dt>{t.soFar}</dt><dd>{money(language, quote.subtotal - quote.discount)}</dd></div>
              </dl>
            )}
            {!quote && !error && !broken.length && <p>{t.updating}</p>}
            <p className="quiet">{t.note}</p>
            <button type="button" className="button buy-button" disabled={!quote || quote.short.length > 0 || broken.length > 0} onClick={go}>{t.checkout}</button>
            <p className="honest">{words.honest}</p>
          </footer>
        )}
      </div>
    </dialog>
  )
}
