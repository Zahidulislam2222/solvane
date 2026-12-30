import { useState } from 'react'
import { Link } from 'react-router'
import { choiceName, productName } from '../../../shared/naming'
import { api, type OrderLink, type OrderView } from '../../lib/api'
import { comeBack, usePages } from '../../lib/pages'
import { useShop } from '../../lib/shop'
import { Field, stopAt, Sure, TextField, Trouble, useAction } from '../../ui/form'
import { day } from '../../ui/show'

/** What a customer can still do with an order. Each part is there only while the server allows it. */
export function OrderActions({ order, link, onChange }: { order: OrderView; link: OrderLink; onChange: (o: OrderView) => void }) {
  const { language } = useShop()
  const t = usePages().order
  const [sure, setSure] = useState(false)
  const { busy, error, run } = useAction()
  const step = (name: 'cancel' | 'keep') => void run(async () => onChange(await api.orderStep(link, name)))
  const products = [...new Set(order.lines.map((l) => l.product))].filter((x) => order.reviewed && !order.reviewed.includes(x))
  return (
    <div className="parts no-print">
      <Trouble code={error} />
      {order.canCancel && (<>
        <p><button type="button" className="button is-quiet" disabled={busy} onClick={() => setSure(true)}>{t.cancel}</button></p>
        <Sure open={sure} title={t.cancelSure} text={t.cancelText} yes={t.cancelYes} no={t.cancelNo} busy={busy} onNo={() => setSure(false)} onYes={() => { setSure(false); step('cancel') }} /></>)}
      {order.returnUntil !== null && order.lines.some((l) => l.canReturn > 0) && !order.returns.some((r) => r.state === 'asked' || r.state === 'approved') && <Return order={order} link={link} onChange={onChange} />}
      {products.map((x) => <Review key={x} product={x} first={(order.name ?? '').split(' ')[0]!} link={link} onChange={onChange} />)}
      {order.state !== 'expired' && order.account !== 'other' && (
        <section><h2>{order.account === 'mine' ? t.kept : t.keepTitle}</h2>
          {order.account === 'free' && <p><button type="button" className="button is-quiet" disabled={busy} onClick={() => step('keep')}>{t.keep}</button></p>}
          {order.account === 'none' && <p><Link className="button is-quiet" onClick={comeBack} to={`/${language}/sign-in`}>{t.keepSignIn}</Link></p>}
        </section>
      )}
    </div>
  )
}

function Return({ order, link, onChange }: { order: OrderView; link: OrderLink; onChange: (o: OrderView) => void }) {
  const { language } = useShop()
  const w = usePages()
  const t = w.order
  const [counts, setCounts] = useState<Record<number, number>>({})
  const [reason, setReason] = useState('size')
  const [note, setNote] = useState('')
  const [none, setNone] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <details className="open-part"><summary>{t.return}</summary>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        const lines = Object.entries(counts).filter(([, n]) => n > 0).map(([line, qty]) => ({ line: Number(line), qty }))
        setNone(!lines.length)
        if (lines.length) void run(async () => onChange(await api.orderStep(link, 'return', { lines, reason, note: note.trim() })))
      }}>
        <p>{t.returnUntil(day(language, order.returnUntil!))}</p>
        <fieldset className="stack is-tight"><legend>{t.returnWhat}</legend>
          {order.lines.filter((l) => l.canReturn > 0).map((l) => {
            const name = `${productName(language, l.product)} (${choiceName(language, l.product, l.skus)})`
            return (
              <p key={l.line} className="pick"><label htmlFor={`back-${l.line}`}>{name}</label>
                <select id={`back-${l.line}`} aria-label={t.returnCount(name)} value={counts[l.line] ?? 0} onChange={(e) => { setCounts({ ...counts, [l.line]: Number(e.target.value) }); setNone(false) }}>
                  {Array.from({ length: l.canReturn + 1 }, (_, i) => <option key={i} value={i}>{i}</option>)}</select></p>
            )
          })}
        </fieldset>
        {none && <p className="problem" role="alert">{t.returnNone}</p>}
        <div className="field"><label htmlFor="back-why">{t.returnWhy}</label><select id="back-why" value={reason} onChange={(e) => setReason(e.target.value)}>{Object.entries(t.reasons).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <TextField id="back-note" label={t.returnNote} optional rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        <Trouble code={error} />
        <p><button className="button" disabled={busy}>{busy ? w.form.wait : t.returnButton}</button></p>
      </form>
    </details>
  )
}

function Review({ product, first, link, onChange }: { product: string; first: string; link: OrderLink; onChange: (o: OrderView) => void }) {
  const { language } = useShop()
  const w = usePages()
  const t = w.order
  const [stars, setStars] = useState(5)
  const [name, setName] = useState(first)
  const [text, setText] = useState('')
  const [checked, setChecked] = useState(false)
  const { busy, error, run } = useAction()
  const id = `review-${product}`
  const problems = { [`${id}-name`]: !name.trim() && w.form.nameWrong, [`${id}-text`]: text.trim().length < 2 && w.help.textWrong }
  return (
    <details className="open-part"><summary>{t.review}: {productName(language, product)}</summary>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        setChecked(true)
        if (stopAt(problems)) return
        void run(async () => onChange(await api.orderStep(link, 'review', { product, stars, name: name.trim(), text: text.trim() })))
      }}>
        <p>{t.reviewLead}</p>
        <fieldset className="star-pick"><legend>{t.stars}</legend>
          {[1, 2, 3, 4, 5].map((n) => <label key={n} className="option"><input type="radio" name={`${id}-stars`} checked={stars === n} onChange={() => setStars(n)} /><span className="option-name">{t.star(n)}</span></label>)}</fieldset>
        <Field id={`${id}-name`} label={t.reviewName} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} problem={checked ? problems[`${id}-name`] || null : null} />
        <TextField id={`${id}-text`} label={t.reviewText} value={text} onChange={(e) => setText(e.target.value)} problem={checked ? problems[`${id}-text`] || null : null} />
        <Trouble code={error} />
        <p><button className="button" disabled={busy}>{busy ? w.form.wait : t.reviewButton}</button></p>
      </form>
    </details>
  )
}
