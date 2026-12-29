import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { live } from '../../shared/live'
import { choiceName, money, productName, skuName } from '../../shared/naming'
import { cleanPostal, zoneFor, type Mode } from '../../shared/pricing'
import { looksLikeEmail } from '../features/account/sign-in-form'
import { useQuote } from '../features/cart/quote'
import { AlreadyPaid, attemptFor, draft, endAttempt, forgetAttempt, rememberOrder } from '../features/checkout/attempt'
import { Sums } from '../features/checkout/sums'
import { Photo } from '../features/product/photo'
import { ApiError, api, askShopAgain, useShopInfo } from '../lib/api'
import { useCart } from '../lib/cart'
import { useFillingIn, useMe, useSignedIn, type Self } from '../lib/me'
import { langOf, pageMeta } from '../lib/meta'
import { comeBack, usePages } from '../lib/pages'
import { useShop } from '../lib/shop'
import { Field, stopAt } from '../ui/form'
import '../ui/pages-more.css'
import type { Route } from './+types/checkout'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '/checkout', 'checkout')

const EMPTY = { name: '', email: '', phone: '', street: '', unit: '', city: '', postal: '' }
type Form = typeof EMPTY
const typed = (): (Form & { mode: Mode }) | null => {
  try { return JSON.parse(draft.read() ?? 'null') as (Form & { mode: Mode }) | null } catch { return null }
}
const fromAccount = (me: Self): Form => ({ name: me.name, email: me.email, phone: me.phone ?? '', street: me.street ?? '', unit: me.unit ?? '', city: me.city ?? '', postal: me.postal ?? '' })

export default function Checkout() {
  const { language, words, openCart } = useShop()
  const t = words.checkout
  const w = usePages()
  const p = w.checkout
  const f = w.form
  const lines = useCart()
  const { hash } = useLocation()
  const navigate = useNavigate()
  const signedIn = useSignedIn()
  const me = useMe(signedIn)
  const filling = useFillingIn(me, signedIn)
  const info = useShopInfo(lines.length > 0)
  const [mode, setMode] = useState<Mode>('pickup')
  const [form, setForm] = useState<Form>(EMPTY)
  const [checked, setChecked] = useState(false)
  const [typedCode, setTypedCode] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [codeOpen, setCodeOpen] = useState(false)
  const [round, setRound] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [ready, setReady] = useState(false)
  const errorBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const old = typed()
    if (old) { const { mode: m, ...rest } = old; setForm({ ...EMPTY, ...rest }); setMode(m === 'delivery' ? 'delivery' : 'pickup') }
    setReady(true)
  }, [])
  // The account fills in what is still empty. What somebody typed stays.
  useEffect(() => {
    if (me) setForm((now) => Object.fromEntries(Object.entries(fromAccount(me)).map(([k, v]) => [k, now[k as keyof Form] || v])) as Form)
  }, [me])
  // Back from Stripe, the browser can show this page exactly as it was left: with a waiting button.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false) }
    window.addEventListener('pageshow', shown)
    return () => window.removeEventListener('pageshow', shown)
  }, [])

  const home = mode === 'delivery'
  const postal = cleanPostal(form.postal)
  const postalProblem = !home ? null : !postal ? t.postalWrong : !zoneFor(postal) ? t.outside : null
  const known = !home || !postalProblem
  // Before a postal code is known, the summary shows the products without delivery.
  const { quote, error: quoteError, busy: counting } = useQuote(true, lines, known ? mode : 'pickup', known && home ? postal : null, round, code)
  const showPostal = postalProblem && (checked || (postal !== null) || form.postal.replace(/[\s-]/g, '').length >= 6)
  const problems = {
    name: !form.name.trim() && f.nameWrong, email: !looksLikeEmail(form.email) && f.emailWrong,
    street: home && !form.street.trim() && f.streetWrong, city: home && !form.city.trim() && f.cityWrong, postal: postalProblem,
  }
  const box = (key: keyof Form, label: string, auto: string, max: number) => ({
    id: key, label, autoComplete: auto, maxLength: max, value: form[key], onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
    problem: checked ? (problems as Record<string, string | false | null>)[key] || null : null,
  })

  const pay = async (event: FormEvent) => {
    event.preventDefault()
    setChecked(true)
    if (stopAt(problems) || !quote) return
    setBusy(true)
    setError(null)
    draft.write(JSON.stringify({ ...form, mode }))
    const text = (v: string) => v.trim() || null
    const input = { lines, mode, postal: home ? postal : null, language, code: quote.code }
    const rest = {
      seen: quote.total,
      contact: { name: form.name.trim(), email: form.email.trim(), phone: text(form.phone), street: home ? text(form.street) : null, unit: home ? text(form.unit) : null, city: home ? text(form.city) : null },
    }
    try {
      let answer
      try {
        answer = await api.checkout({ ...input, ...rest, attempt: await attemptFor(input) })
      } catch (e) {
        // The old try has ended (time over, or another price). Start a new one, once.
        if (!(e instanceof ApiError && (e.code === 'attempt-ended' || e.code === 'attempt-changed'))) throw e
        await endAttempt()
        answer = await api.checkout({ ...input, ...rest, attempt: await attemptFor(input) })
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
      if (problem.code === 'code') setCode(null)
      if (['price-changed', 'paused', 'line'].includes(problem.code)) await askShopAgain().catch(() => undefined)
      setRound((n) => n + 1)
      setError(problem)
      setBusy(false)
      requestAnimationFrame(() => errorBox.current?.focus())
    }
  }

  if (!ready) return <main id="content" className="page"><h1>{t.title}</h1></main>
  if (!lines.length) {
    return <main id="content" className="page narrow"><h1>{t.title}</h1><p>{words.cart.empty}</p><p><Link className="button" to={`/${language}`}>{words.cart.emptyAction}</Link></p></main>
  }
  const { rules } = live()
  const own: Record<string, string> = { 'price-changed': p.priceChanged, code: p.codeGone, paused: p.paused }
  const message = error && (error.code === 'sold-out' ? t.errors['sold-out'](error.skus.map((s) => skuName(language, s)).join(', '))
    : own[error.code] ?? (t.errors as Record<string, unknown>)[error.code] as string | undefined ?? t.errors.closed)
  const codeNote = !code || !quote || counting ? null : quote.code ? p.codeOn(quote.code)
    : quote.codeProblem === 'minimum' ? p.codeMin(money(language, quote.codeMin ?? 0)) : quote.codeProblem ? p.codeProblem[quote.codeProblem] ?? null : null
  return (
    <main id="content" className="page checkout">
      <h1>{t.title}</h1>
      {hash === '#back' && <p className="notice">{t.back}</p>}
      {!rules.open && <p className="notice is-bad" role="alert">{rules.closedNote[language] || p.paused}</p>}
      <form onSubmit={(e) => void pay(e)} noValidate>
        <div className="checkout-form">
          <fieldset className="ways"><legend>{t.how}</legend>
            <label className="option"><input type="radio" name="mode" checked={!home} onChange={() => setMode('pickup')} /><span className="option-name">{t.pickup}</span><span className="option-note">{t.pickupNote}</span></label>
            <label className="option"><input type="radio" name="mode" checked={home} onChange={() => setMode('delivery')} /><span className="option-name">{t.delivery}</span>
              <span className="option-note">{t.deliveryNote(money(language, Math.min(...Object.values(rules.delivery.fees))), money(language, rules.delivery.freeFrom))}</span></label>
            {!home && <p className="quiet">{rules.pickup[language]}</p>}
          </fieldset>
          <section className="stack" aria-labelledby="who"><h2 id="who">{p.contact}</h2>
            {me ? <p className="quiet">{p.signedIn(me.email)}</p> : !signedIn && <p><Link to={`/${language}/sign-in`} onClick={() => { draft.write(JSON.stringify({ ...form, mode })); comeBack() }}>{p.signIn}</Link></p>}
            <Field {...box('name', f.name, 'name', 80)} />
            <Field {...box('email', f.email, 'email', 200)} type="email" autoCapitalize="none" hint={info?.email ? p.emailUse : p.emailUseOff} />
          </section>
          {home && (
            <section className="stack" aria-labelledby="where"><h2 id="where">{p.address}</h2>
              <Field {...box('street', f.street, 'address-line1', 120)} />
              <Field {...box('unit', f.unit, 'address-line2', 30)} optional />
              <Field {...box('city', f.city, 'address-level2', 60)} />
              <Field {...box('postal', t.postal, 'postal-code', 10)} autoCapitalize="characters" hint={t.postalHint} problem={showPostal ? postalProblem : null} />
              <Field {...box('phone', f.phone, 'tel', 30)} type="tel" optional hint={p.phoneHint} />
            </section>
          )}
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
          {codeOpen ? (
            <div className="field"><label htmlFor="discount">{p.code}</label>
              <span className="row"><input id="discount" value={typedCode} maxLength={40} autoComplete="off" autoCapitalize="characters" aria-describedby="discount-note" onChange={(e) => setTypedCode(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setCode(typedCode.trim() || null) } }} />
                {quote?.code ? <button type="button" className="plain" onClick={() => { setCode(null); setTypedCode('') }}>{p.remove}</button>
                  : <button type="button" className="button is-quiet" onClick={() => setCode(typedCode.trim() || null)}>{p.apply}</button>}</span>
              <p id="discount-note" role="status" className={quote?.code ? '' : 'problem'}>{codeNote}</p></div>
          ) : <p><button type="button" className="plain" onClick={() => { setCodeOpen(true); requestAnimationFrame(() => document.getElementById('discount')?.focus()) }}>{p.codeOpen}</button></p>}
          {quote && <Sums {...quote} mode={mode} deliveryKnown={known} />}
          {quote && quote.short.length > 0 && <p className="notice" role="alert">{words.cart.short(quote.short.map((s) => skuName(language, s)).join(', '))}</p>}
          {quoteError && <p className="notice" role="alert">{quoteError.code === 'line' ? t.errors.line : words.cart.failed}</p>}
          <div ref={errorBox} tabIndex={-1} role="alert">{message && <p className="notice">{message}</p>}</div>
          <button className="button buy-button" disabled={busy || filling || counting || !quote || quote.short.length > 0 || !rules.open} aria-busy={counting}>
            {busy ? t.paying : counting ? words.cart.updating : error && error.code !== 'price-changed' && error.code !== 'code' ? words.cart.again : quote && known ? t.pay(money(language, quote.total)) : t.payPlain}</button>
          <p className="quiet">{p.terms} <Link to={`/${language}/terms`}>{p.termsLink}</Link>.</p>
          <p><button type="button" className="plain" onClick={openCart}>{words.cart.title}</button></p>
          <p className="honest">{words.honest}</p>
        </aside>
      </form>
    </main>
  )
}
