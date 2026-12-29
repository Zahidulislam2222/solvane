import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import shop from '../../config/shop.json'
import { choiceName, money, productName, skuName } from '../../shared/naming'
import { cleanPostal, zoneFor, type Mode } from '../../shared/pricing'
import { useQuote } from '../features/cart/quote'
import { AlreadyPaid, attemptFor, forgetAttempt, rememberOrder } from '../features/checkout/attempt'
import { Sums } from '../features/checkout/sums'
import { Photo } from '../features/product/photo'
import { ApiError, api, useShopInfo } from '../lib/api'
import { useCart } from '../lib/cart'
import { langOf, pageMeta } from '../lib/meta'
import { useShop } from '../lib/shop'
import type { Route } from './+types/checkout'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '/checkout', 'checkout')

export default function Checkout() {
  const { language, words, openCart } = useShop()
  const t = words.checkout
  const lines = useCart()
  const { hash } = useLocation()
  const navigate = useNavigate()
  const info = useShopInfo(lines.length > 0)
  const [mode, setMode] = useState<Mode>('pickup')
  const [postal, setPostal] = useState('')
  const [wantsEmail, setWantsEmail] = useState(false)
  const [email, setEmail] = useState('')
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [ready, setReady] = useState(false)
  const errorBox = useRef<HTMLDivElement>(null)
  useEffect(() => setReady(true), [])
  // Back from Stripe, the browser can show this page exactly as it was left: with a waiting button.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false) }
    window.addEventListener('pageshow', shown)
    return () => window.removeEventListener('pageshow', shown)
  }, [])

  const code = cleanPostal(postal)
  const postalProblem = mode !== 'delivery' ? null : !code ? t.postalWrong : !zoneFor(code) ? t.outside : null
  const emailProblem = wantsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) ? t.emailWrong : null
  // Before a postal code is known, the summary shows the products without delivery.
  const known = mode === 'pickup' || !postalProblem
  const { quote, error: quoteError, busy: counting } = useQuote(true, lines, known ? mode : 'pickup', known && mode === 'delivery' ? code : null)
  const showPostal = postalProblem && (checked || (code !== null) || postal.replace(/[\s-]/g, '').length >= 6)

  const pay = async (event: FormEvent) => {
    event.preventDefault()
    setChecked(true)
    if (postalProblem || emailProblem) {
      document.getElementById(postalProblem ? 'postal' : 'email')?.focus()
      return
    }
    setBusy(true)
    setError(null)
    const input = { lines, mode, postal: mode === 'delivery' ? code : null, language }
    try {
      let answer
      try {
        answer = await api.checkout({ ...input, attempt: await attemptFor(input), email: wantsEmail ? email.trim() : null })
      } catch (e) {
        // The old try has ended (time over). Start a new one, once.
        if (!(e instanceof ApiError && (e.code === 'attempt-ended' || e.code === 'attempt-changed'))) throw e
        forgetAttempt()
        answer = await api.checkout({ ...input, attempt: await attemptFor(input), email: wantsEmail ? email.trim() : null })
      }
      rememberOrder({ id: answer.id, key: answer.token })
      window.location.assign(answer.url)
    } catch (e) {
      const paid = e instanceof AlreadyPaid ? e.order : e instanceof ApiError && e.code === 'attempt-paid' ? e.order : null
      if (paid) {
        rememberOrder(paid)
        void navigate(`/${language}/order#id=${paid.id}&key=${paid.key}`)
        return
      }
      const problem = e instanceof ApiError ? e : new ApiError('closed')
      if (problem.code === 'sold-out' || problem.code === 'payment-refused') forgetAttempt()
      setError(problem)
      setBusy(false)
      requestAnimationFrame(() => errorBox.current?.focus())
    }
  }

  if (!ready) return <main id="content" className="page"><h1>{t.title}</h1></main>
  if (!lines.length) {
    return <main id="content" className="page narrow"><h1>{t.title}</h1><p>{words.cart.empty}</p><p><Link className="button" to={`/${language}`}>{words.cart.emptyAction}</Link></p></main>
  }
  const message = error && (error.code === 'sold-out' ? t.errors['sold-out'](error.skus.map((s) => skuName(language, s)).join(', '))
    : (t.errors as Record<string, unknown>)[error.code] as string | undefined ?? t.errors.closed)
  return (
    <main id="content" className="page checkout">
      <h1>{t.title}</h1>
      {hash === '#back' && <p className="notice">{t.back}</p>}
      <form onSubmit={(e) => void pay(e)} noValidate>
        <div className="checkout-form">
          <fieldset className="ways"><legend>{t.how}</legend>
            <label className="option"><input type="radio" name="mode" checked={mode === 'pickup'} onChange={() => setMode('pickup')} /><span className="option-name">{t.pickup}</span><span className="option-note">{t.pickupNote}</span></label>
            <label className="option"><input type="radio" name="mode" checked={mode === 'delivery'} onChange={() => setMode('delivery')} /><span className="option-name">{t.delivery}</span>
              <span className="option-note">{t.deliveryNote(money(language, Math.min(...shop.delivery.zones.map((z) => z.fee))), money(language, shop.delivery.freeFrom))}</span></label>
          </fieldset>
          {mode === 'delivery' && (
            <div className="field"><label htmlFor="postal">{t.postal}</label><span id="postal-hint" className="quiet">{t.postalHint}</span>
              <input id="postal" value={postal} onChange={(e) => setPostal(e.target.value)} autoComplete="postal-code" autoCapitalize="characters" maxLength={10}
                aria-describedby="postal-hint postal-problem" aria-invalid={Boolean(showPostal)} />
              <p id="postal-problem" className="problem" role="alert">{showPostal ? postalProblem : ''}</p></div>
          )}
          {info?.email ? (
            <div className="field">
              <label className="tick"><input type="checkbox" checked={wantsEmail} onChange={(e) => setWantsEmail(e.target.checked)} />{t.email}</label>
              {wantsEmail && (<>
                <label htmlFor="email">{t.emailLabel}</label><span id="email-hint" className="quiet">{t.emailNote}</span>
                <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={200}
                  aria-describedby="email-hint email-problem" aria-invalid={Boolean(checked && emailProblem)} />
                <p id="email-problem" className="problem" role="alert">{checked && emailProblem ? emailProblem : ''}</p></>)}
            </div>
          ) : <p>{t.emailOff}</p>}
          <section className="test-card">
            <h2>{t.honestTitle}</h2><p>{t.honest}</p>
            <p className="card-number">{t.card}</p><p>{t.cardNote}</p>
          </section>
        </div>
        <aside className="summary" aria-labelledby="summary-title">
          <h2 id="summary-title">{t.summary}</h2>
          <ul className="lines is-small">
            {lines.map((l) => (
              <li key={`${l.product}|${l.skus.join()}`}><Photo skus={l.skus} alt="" sizes="5rem" />
                <div><p className="line-name">{l.qty} × {productName(language, l.product)}</p><p className="quiet">{choiceName(language, l.product, l.skus)}</p></div></li>
            ))}
          </ul>
          {quote && <Sums {...quote} mode={mode} deliveryKnown={known} />}
          {quote && quote.short.length > 0 && <p className="notice" role="alert">{words.cart.short(quote.short.map((s) => skuName(language, s)).join(', '))}</p>}
          {quoteError && <p className="notice" role="alert">{quoteError.code === 'line' ? t.errors.line : words.cart.failed}</p>}
          <div ref={errorBox} tabIndex={-1} role="alert">{message && <p className="notice">{message}</p>}</div>
          <button className="button buy-button" disabled={busy || counting || !quote || quote.short.length > 0} aria-busy={counting}>
            {busy ? t.paying : counting ? words.cart.updating : error ? words.cart.again : quote && known ? t.pay(money(language, quote.total)) : t.payPlain}</button>
          <p><button type="button" className="plain" onClick={openCart}>{words.cart.title}</button></p>
          <p className="honest">{words.honest}</p>
        </aside>
      </form>
    </main>
  )
}
