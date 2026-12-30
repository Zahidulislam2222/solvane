import { useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import service from '../../config/service.json'
import { choiceName, productName } from '../../shared/naming'
import { Sums } from '../features/checkout/sums'
import { Photo } from '../features/product/photo'
import { useQuery } from '../lib/browser'
import { Field, Sure, TextField, useAction } from '../ui/form'
import { day } from '../ui/show'
import { ACTION } from './words'
import { useTeamContext } from './context'
import { cash, cents, dollars, Page, Problem, REASON, RETURN_STATE, stateOf, team, teamMeta, TOPIC, unsure, useTeam, when } from './kit'

export const meta = () => teamMeta('Order')
type Detail = {
  order: {
    id: string; number: string; state: string; mode: 'pickup' | 'delivery'; total: number; subtotal: number; discount: number; code: string | null; code_discount: number; delivery: number; taxes: { id: string; amount: number }[]
    name: string | null; email: string | null; phone: string | null; street: string | null; unit: string | null; city: string | null; postal: string | null; postal_area: string | null; language: string; account_id: string | null
    created_at: number; paid_at: number | null; prepared_at: number | null; sent_at: number | null; closed_at: number | null; carrier: string | null; tracking: string | null; payment_id: string | null; owner_note: string | null; delete_after: number
  }
  link: string; left: number; mayRefund: boolean
  lines: { line: number; product: string; skus: string[]; qty: number; unit: number }[]
  refunds: { id: string; amount: number; reason: string; who: string; state: string; created_at: number }[]
  returns: { id: string; state: string; reason: string; note: string; answer: string; lines: { line: number; qty: number }[]; value: number; created_at: number }[]
  notes: { id: number; who: string; text: string; created_at: number }[]
  history: { at: number; who: string; action: string; detail: string }[]
  mails: { kind: string; state: string; created_at: number; sent_at: number | null }[]
  threads: { id: string; topic: string; state: string; changed_at: number }[]
}
const MAIL: Record<string, string> = { paid: 'Confirmation', ready: 'Ready for pickup', sent: 'On its way', cancelled: 'Cancelled', refund: 'Refund', returnAsked: 'Return asked', returnAnswer: 'Answer to the return' }
const MAIL_STATE: Record<string, string> = { waiting: 'being sent', sent: 'sent', failed: 'not sent', off: 'waits, the email service is not connected' }

export default function Order() {
  const [query] = useQuery()
  const id = query.get('id')
  const { data, setData, error: loadError, reload } = useTeam<Detail>(id && `/orders/${encodeURIComponent(id)}`)
  const { refresh, today } = useTeamContext()
  const { busy, error, run } = useAction()
  const [part, setPart] = useState<'' | 'send' | 'refund' | 'address'>('')
  const [cancel, setCancel] = useState(false)
  // One number for each decision to pay back. It stays the same until the shop has answered, so nothing is paid twice.
  const request = useRef(crypto.randomUUID())
  const back = <Link to="/staff/orders">All orders</Link>
  if (!data) return <Page title="Order" back={back} ready={false} error={loadError} />
  const { order: o, lines } = data
  const act = async (path: string, body: object = {}) => {
    // A note has its own box, so it closes no other form.
    const shown = path.endsWith('/note') ? null : part
    const ok = await run(async () => {
      try {
        setData(await team<Detail>(path, body))
        request.current = crypto.randomUUID()
      } catch (e) {
        if (!unsure(e)) request.current = crypto.randomUUID()
        await reload()
        throw e
      }
      void refresh()
    })
    // On a slow line someone may have opened the next form already. That one stays, with what was typed.
    if (ok) setPart((now) => (now === shown ? '' : now))
    return ok
  }
  const step = (name: string, body?: object) => act(`/orders/${o.id}/${name}`, body)
  const payBack = (body: object) => void step('refund', { ...body, request: request.current })
  const delivery = o.mode === 'delivery'
  const next: ReactNode = o.state === 'paid' ? <button type="button" className="button" disabled={busy} onClick={() => void step('prepare')}>{delivery ? 'Mark as prepared' : 'Mark as ready for pickup'}</button>
    : o.state === 'prepared' && delivery && !o.sent_at ? <button type="button" className="button" disabled={busy} onClick={() => setPart('send')}>Send the parcel</button>
      : o.state === 'prepared' || o.state === 'needs_owner' ? <button type="button" className="button" disabled={busy} onClick={() => void step('finish')}>{o.state === 'needs_owner' ? 'Keep it and finish' : delivery ? 'Mark as delivered' : 'Handed over'}</button> : null
  const open = ['paid', 'needs_owner'].includes(o.state) || (o.state === 'prepared' && !o.sent_at)
  return (
    <Page title={`Order ${o.number}`} back={back} tools={<span className={`tag is-${o.state}`}>{stateOf({ ...o, sent: o.sent_at })}</span>}>
      <Problem code={error} />
      {o.state === 'needs_owner' && <p className="notice is-bad">This payment did not match: {o.owner_note}. Compare it with Stripe ({o.payment_id ?? 'no payment number'}), then keep or cancel the order.</p>}
      <div className="row no-print">{next}
        {o.state === 'prepared' && o.sent_at && <button type="button" className="button is-quiet" onClick={() => setPart('send')}>Correct the tracking number</button>}
        {data.mayRefund && data.left > 0 && !open && <button type="button" className="button is-quiet" onClick={() => setPart('refund')}>Refund</button>}
        {data.mayRefund && data.left > 0 && open && <button type="button" className="button is-quiet" onClick={() => setPart('refund')}>Refund a part</button>}
        <button type="button" className="button is-quiet" onClick={() => window.print()}>Print the packing slip</button>
        {open && data.mayRefund && <button type="button" className="plain is-danger" onClick={() => setCancel(true)}>Cancel the order</button>}</div>
      <Sure open={cancel} title={`Cancel order ${o.number}?`} text={o.state === 'needs_owner' && !o.owner_note?.startsWith('paid after') ? 'The stock comes back. Nothing is refunded by itself, because the payment did not match: do that in Stripe.' : `The stock comes back and ${cash(data.left)} goes back to the customer. This cannot be undone.`} yes="Cancel the order" no="Keep it" busy={busy} onNo={() => setCancel(false)} onYes={() => { setCancel(false); void step('cancel') }} />
      {part === 'send' && <Send first={{ carrier: o.carrier, tracking: o.tracking }} busy={busy} onSend={(b) => void step('send', b)} onClose={() => setPart('')} />}
      {part === 'refund' && <Refund left={data.left} busy={busy} onRefund={payBack} onClose={() => setPart('')} />}
      {data.returns.map((r) => <Return key={r.id} r={r} lines={lines} mayRefund={data.mayRefund && data.left > 0} busy={busy} onStep={(b) => void act(`/returns/${r.id}`, b)} onRefund={(amount) => payBack({ amount, reason: 'return' })} refunded={data.refunds.some((x) => x.reason === 'return' && x.state !== 'failed')} />)}
      <p className="only-print"><strong>Solvane</strong>, ordered {when(o.created_at)}</p>
      <div className="two">
        <section><h2>{delivery ? 'Deliver to' : 'Picked up by'}</h2>
          {part === 'address' ? <Address o={o} busy={busy} onSave={(b) => void step('address', b)} onClose={() => setPart('')} /> : (<>
            <address>{o.name ? <strong>{o.name}</strong> : 'Personal data deleted'}{delivery && o.street && <><br />{[o.street, o.unit].filter(Boolean).join(', ')}<br />{o.city} QC {o.postal}</>}</address>
            <p className="no-print">{o.email && <a href={`mailto:${o.email}`}>{o.email}</a>}{o.phone && <><br /><a href={`tel:${o.phone}`}>{o.phone}</a></>}<br /><span className="quiet">Writes in {o.language === 'fr' ? 'French' : 'English'}</span></p>
            <p className="row no-print">{open && o.name && <button type="button" className="plain" onClick={() => setPart('address')}>Correct</button>}{o.account_id && <Link to={`/staff/customer?id=${o.account_id}`}>Customer</Link>}<a href={data.link} target="_blank" rel="noreferrer">What the customer sees</a></p></>)}
          {o.carrier && <p>{o.carrier} {o.tracking}</p>}
        </section>
        <section><h2>{open ? 'To pack' : 'Products'}</h2>
          <ul className="lines is-small">{lines.map((l) => (
            <li key={l.line}><Photo skus={l.skus} alt="" sizes="5rem" /><div><p className="line-name">{l.qty} × {productName('en', l.product)}</p><p>{choiceName('en', l.product, l.skus)}</p><p className="quiet">{l.skus.join(', ')}</p></div></li>))}</ul>
          <Sums {...o} codeDiscount={o.code_discount} /></section>
      </div>
      <div className="two no-print">
        <Notes notes={data.notes} busy={busy} onAdd={(text) => step('note', { text })} />
        <section><h2>History</h2>
          <ul className="history">
            <li><span className="quiet">{when(o.created_at)}</span> Ordered</li>{o.paid_at && <li><span className="quiet">{when(o.paid_at)}</span> Paid {o.payment_id && <span className="quiet">({o.payment_id})</span>}</li>}
            {data.history.filter((h) => h.action !== 'refund').map((h, i) => <li key={i}><span className="quiet">{when(h.at)}</span> {ACTION[h.action] ?? h.action}{h.detail && ` (${h.detail})`}, {h.who}</li>)}
            {data.refunds.map((r) => <li key={r.id}><span className="quiet">{when(r.created_at)}</span> Refund {cash(r.amount)}: {r.state === 'done' ? 'done' : r.state === 'failed' ? 'refused by Stripe' : 'Stripe is asked again'} ({r.reason}), {r.who}</li>)}
          </ul>
          {data.mails.length > 0 && <><h3>Emails</h3><ul className="history">{data.mails.map((m, i) => <li key={i}>{MAIL[m.kind] ?? m.kind}: {MAIL_STATE[m.state === 'waiting' && today && !today.email ? 'off' : m.state]}</li>)}</ul></>}
          {data.threads.length > 0 && <><h3>Messages</h3><ul className="history">{data.threads.map((m) => <li key={m.id}><Link to={`/staff/message?id=${m.id}`}>{TOPIC[m.topic]}, {when(m.changed_at)}</Link></li>)}</ul></>}
          <p className="quiet">This order is deleted on {day('en', o.delete_after)}.</p></section>
      </div>
    </Page>
  )
}

function Send({ first, busy, onSend, onClose }: { first: { carrier: string | null; tracking: string | null }; busy: boolean; onSend: (b: object) => void; onClose: () => void }) {
  const [carrier, setCarrier] = useState(first.carrier ?? service.carriers[0]!)
  const [tracking, setTracking] = useState(first.tracking ?? '')
  return (
    <form className="box stack" onSubmit={(e) => { e.preventDefault(); onSend({ carrier, tracking }) }}><h2>Send the parcel</h2>
      <div className="field"><label htmlFor="carrier">Courier</label><select id="carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)}>{service.carriers.map((c) => <option key={c}>{c}</option>)}</select></div>
      <Field id="tracking" label="Tracking number" optional maxLength={60} value={tracking} onChange={(e) => setTracking(e.target.value)} />
      <div className="row"><button className="button" disabled={busy}>Save and tell the customer</button><button type="button" className="plain" onClick={onClose}>Close</button></div></form>
  )
}
function Refund({ left, busy, onRefund, onClose }: { left: number; busy: boolean; onRefund: (b: object) => void; onClose: () => void }) {
  const [amount, setAmount] = useState(dollars(left))
  const [reason, setReason] = useState('')
  const [sure, setSure] = useState(false)
  const n = cents(amount)
  const problem = n === null || n < 1 ? 'Type an amount, for example 25.00.' : n > left ? `At most ${cash(left)}.` : null
  return (
    <form className="box stack" onSubmit={(e) => { e.preventDefault(); if (!problem && reason.trim()) setSure(true) }}><h2>Refund</h2>
      <Field id="refund-amount" label="Amount in dollars" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} hint={`${cash(left)} of the payment is left.`} problem={problem} />
      <Field id="refund-reason" label="Reason (only the team sees it)" required maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="row"><button className="button" disabled={busy || Boolean(problem) || !reason.trim()}>Refund</button><button type="button" className="plain" onClick={onClose}>Close</button></div>
      <Sure open={sure} title={`Pay back ${cash(n ?? 0)}?`} text="It goes to the card that paid. This cannot be undone." yes="Pay it back" no="Not yet" busy={busy} onNo={() => setSure(false)} onYes={() => { setSure(false); onRefund({ amount: n, reason: reason.trim() }) }} /></form>
  )
}
function Address({ o, busy, onSave, onClose }: { o: Detail['order']; busy: boolean; onSave: (b: object) => void; onClose: () => void }) {
  const [form, setForm] = useState({ name: o.name ?? '', email: o.email ?? '', phone: o.phone ?? '', street: o.street ?? '', unit: o.unit ?? '', city: o.city ?? '', postal: o.postal ?? '' })
  const box = (key: keyof typeof form, label: string) => <Field id={`fix-${key}`} label={label} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} maxLength={120} />
  const text = (v: string) => v.trim() || null
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave({ name: form.name.trim(), email: form.email.trim(), phone: text(form.phone), street: text(form.street), unit: text(form.unit), city: text(form.city), postal: text(form.postal) }) }}>
      {box('name', 'Name')}{box('email', 'Email')}{box('phone', 'Phone')}{o.mode === 'delivery' && <>{box('street', 'Street and number')}{box('unit', 'Apartment or unit')}{box('city', 'City')}{box('postal', 'Postal code')}</>}
      <div className="row"><button className="button" disabled={busy}>Save</button><button type="button" className="plain" onClick={onClose}>Close</button></div></form>
  )
}
function Return({ r, lines, busy, mayRefund, refunded, onStep, onRefund }: { r: Detail['returns'][number]; lines: Detail['lines']; busy: boolean; mayRefund: boolean; refunded: boolean; onStep: (b: object) => void; onRefund: (n: number) => void }) {
  const [answer, setAnswer] = useState('')
  const [restock, setRestock] = useState(true)
  const [sure, setSure] = useState(false)
  return (
    <section className="box stack no-print"><h2>Return: {RETURN_STATE[r.state]}</h2>
      <p>{r.lines.map((x) => { const l = lines.find((y) => y.line === x.line); return l && `${x.qty} × ${productName('en', l.product)} (${choiceName('en', l.product, l.skus)})` }).join(', ')}</p>
      <p>{REASON[r.reason]}{r.note && <>. “{r.note}”</>} <span className="quiet">{when(r.created_at)}</span></p>
      {r.answer && <p>Your answer: {r.answer}</p>}
      {r.state === 'asked' && <><TextField id={`answer-${r.id}`} label="Your answer to the customer" hint="For example how to send it back, or why not." rows={3} maxLength={1000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <div className="row"><button type="button" className="button" disabled={busy} onClick={() => onStep({ step: 'accept', answer: answer.trim(), restock: false })}>Accept the return</button>
          <button type="button" className="button is-quiet" disabled={busy || !answer.trim()} onClick={() => onStep({ step: 'refuse', answer: answer.trim(), restock: false })}>Refuse with this answer</button></div></>}
      {r.state === 'approved' && <><label className="tick"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />It can be sold again: put it back in stock</label>
        <p><button type="button" className="button" disabled={busy} onClick={() => onStep({ step: 'received', answer: '', restock })}>It arrived</button></p></>}
      {r.state === 'received' && !refunded && mayRefund && r.value > 0 && <><p>The customer paid {cash(r.value)} for this, tax included, without the delivery fee.</p>
        <p><button type="button" className="button" disabled={busy} onClick={() => setSure(true)}>Pay back {cash(r.value)}</button></p>
        <Sure open={sure} title={`Pay back ${cash(r.value)}?`} text="It goes to the card that paid. This cannot be undone." yes="Pay it back" no="Not yet" onNo={() => setSure(false)} onYes={() => { setSure(false); onRefund(r.value) }} /></>}
    </section>
  )
}
function Notes({ notes, busy, onAdd }: { notes: Detail['notes']; busy: boolean; onAdd: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  return (
    <section><h2>Notes</h2>
      <ul className="history">{notes.map((n) => <li key={n.id}><span className="quiet">{when(n.created_at)}, {n.who}</span><br />{n.text}</li>)}</ul>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (text.trim().length > 1) void onAdd(text.trim()).then((ok) => { if (ok) setText((now) => (now === text ? '' : now)) }) }}>
        <TextField id="note" label="Note for the team" hint="The customer never sees it." rows={2} value={text} onChange={(e) => setText(e.target.value)} />
        <p><button className="button is-quiet" disabled={busy || text.trim().length < 2}>Add the note</button></p></form></section>
  )
}
