import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import shop from '../../config/shop.json'
import { productById, resolveSelection } from '../../shared/catalogue'
import { choiceName, money, productName } from '../../shared/naming'
import { cleanPostal } from '../../shared/pricing'
import { SavedList } from '../features/account/saved-list'
import { Security } from '../features/account/security'
import { ask, send } from '../lib/api'
import { useQuery } from '../lib/browser'
import { cart } from '../lib/cart'
import { askMeAgain, setMe, signOut, useMe, useMeFailed, type Self } from '../lib/me'
import { langOf } from '../lib/meta'
import { comeBack, pageMetaOf, usePages } from '../lib/pages'
import { proofOf } from '../lib/password'
import { forgetSaved, joinSaved } from '../lib/saved'
import { useShop } from '../lib/shop'
import { Field, PasswordField, stopAt, Sure, Trouble, useAction } from '../ui/form'
import { day } from '../ui/show'
import '../ui/pages-more.css'
import type { Route } from './+types/account'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/account', 'account')
const PARTS = ['orders', 'saved', 'messages', 'details', 'security', 'data'] as const
type Part = typeof PARTS[number]

export default function Account() {
  const { language, words } = useShop()
  const w = usePages()
  const t = w.account
  const me = useMe()
  const failed = useMeFailed()
  const navigate = useNavigate()
  const [query] = useQuery()
  const [leaving, setLeaving] = useState(false)
  const [again, setAgain] = useState(false)
  const leave = useAction()
  const asked = query.get('part') as Part
  const part = PARTS.includes(asked) ? asked : 'orders'
  const id = me?.email
  useEffect(() => { if (id) void joinSaved().catch(() => undefined) }, [id])
  useEffect(() => {
    if (me === null && !leaving) { comeBack(); void navigate(`/${language}/sign-in`, { replace: true }) }
  }, [me, leaving, language, navigate])
  if (!me) return <main id="content" className="page narrow"><h1>{t.title}</h1><p role="status">{leaving ? t.data.deleted : failed ? w.errors.closed : w.form.wait}</p>{failed && !leaving && <p><button type="button" className="button" onClick={askMeAgain}>{w.form.retry}</button></p>}{leaving && <p><Link className="button" to={`/${language}`}>{words.menu.home}</Link></p>}</main>
  return (
    <main id="content" className="page account">
      <div className="account-head"><h1>{t.hello(me.name)}</h1>
        <div className="row">
          {me.role !== 'customer' && <a className="button is-quiet" href="/staff">{t.team}</a>}
          <button type="button" className="plain" onClick={() => void leave.run(async () => { await signOut(); forgetSaved(); await navigate(`/${language}`) })}>{t.signOut}</button></div></div>
      <Trouble code={leave.error} />
      {!me.confirmed && (
        <div className="notice"><p>{t.unconfirmed}</p>
          <p role="status">{again ? t.againDone : <button type="button" className="plain" onClick={() => void ask('/account/confirm-again', send({})).then(() => setAgain(true), () => undefined)}>{t.again}</button>}</p></div>
      )}
      <nav className="tabs" aria-label={t.parts}>
        {PARTS.map((p) => <Link key={p} to={`?part=${p}`} aria-current={p === part ? 'page' : undefined} preventScrollReset>{t.part[p]}</Link>)}
      </nav>
      <section className="account-part" aria-label={t.part[part]}>
        {part !== 'security' && part !== 'data' && <h2>{t.part[part]}</h2>}
        {part === 'orders' && <Orders />}
        {part === 'saved' && <SavedList />}
        {part === 'messages' && <Messages />}
        {part === 'details' && <Details key={me.email} me={me} />}
        {part === 'security' && <Security />}
        {part === 'data' && <Data onDeleted={() => { setLeaving(true); forgetSaved(); setMe(null) }} />}
      </section>
    </main>
  )
}

function useList<T>(path: string) {
  const [list, setList] = useState<T | null>(null)
  const { error, run } = useAction()
  useEffect(() => { void run(async () => setList(await ask<T>(path))) // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, [path])
  return { list, error }
}

type OrderRow = { id: string; key: string; number: string; state: string; mode: string; sent: number | null; created: number; total: number; lines: { product: string; skus: string[]; qty: number }[] }
function Orders() {
  const { language, words, openCart } = useShop()
  const w = usePages()
  const t = w.account.orders
  const { list, error } = useList<{ orders: OrderRow[] }>('/account/orders')
  const [note, setNote] = useState('')
  if (!list) return error ? <Trouble code={error} /> : <p role="status">{w.form.wait}</p>
  const again = (o: OrderRow) => {
    let missing = false
    for (const l of o.lines) {
      const p = productById(l.product)
      if (!p || !resolveSelection(p, l.skus)) { missing = true; continue }
      for (let i = 0; i < l.qty; i++) cart.add(l.product, l.skus)
    }
    setNote(missing ? t.againPart : t.againDone)
    openCart()
  }
  return (<>
    {!list.orders.length && <p>{t.none}</p>}
    <p role="status" className={note ? 'notice' : ''}>{note}</p>
    <ul className="rows">
      {list.orders.map((o) => (
        <li key={o.id}>
          <div><p><strong className="order-number">{o.number}</strong></p><p className="quiet">{day(language, o.created)}</p></div>
          <p>{o.lines.map((l) => `${l.qty} × ${productName(language, l.product)} (${choiceName(language, l.product, l.skus)})`).join(', ')}</p>
          <p><strong>{o.state === 'prepared' && o.sent ? w.order.sentTitle : o.state === 'prepared' && o.mode === 'pickup' ? w.order.readyTitle : (words.order.state[o.state] ?? words.order.state.new!)[0]}</strong><br />{money(language, o.total)}</p>
          <div className="row"><Link className="button is-quiet" to={`/${language}/order#id=${o.id}&key=${o.key}`} aria-label={`${t.look} ${o.number}`}>{t.look}</Link>
            <button type="button" className="plain" onClick={() => again(o)} aria-label={`${t.again}: ${o.number}`}>{t.again}</button></div>
        </li>
      ))}
    </ul>
    <p className="quiet">{t.keep(shop.personalDataDays)}</p></>)
}

type ThreadRow = { id: string; key: string; topic: string; order_number: string | null; state: string; changed_at: number }
function Messages() {
  const { language } = useShop()
  const w = usePages()
  const t = w.account.messages
  const { list, error } = useList<{ threads: ThreadRow[] }>('/account/messages')
  if (!list) return error ? <Trouble code={error} /> : <p role="status">{w.form.wait}</p>
  return (<>
    {!list.threads.length && <p>{t.none}</p>}
    <ul className="rows">
      {list.threads.map((m) => (
        <li key={m.id}><div><p><strong>{w.help.topics[m.topic]}</strong> {m.order_number}</p><p className="quiet">{day(language, m.changed_at)}</p></div>
          <p>{t.state[m.state]}</p>
          <div className="row"><Link className="button is-quiet" to={`/${language}/messages#id=${m.id}&key=${m.key}`}>{t.open}</Link></div></li>
      ))}
    </ul>
    <p><Link className="button is-quiet" to={`/${language}/help#contact`}>{t.write}</Link></p></>)
}

function Details({ me }: { me: Self }) {
  const w = usePages()
  const f = w.form
  const [form, setForm] = useState({ name: me.name, phone: me.phone ?? '', street: me.street ?? '', unit: me.unit ?? '', city: me.city ?? '', postal: me.postal ?? '', language: me.language })
  const [checked, setChecked] = useState(false)
  const [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  const problems = { 'my-name': !form.name.trim() && f.nameWrong, 'my-postal': form.postal.trim() !== '' && !cleanPostal(form.postal) && f.postalWrong }
  const box = (key: 'name' | 'phone' | 'street' | 'unit' | 'city' | 'postal', auto: string, max: number) => ({
    id: `my-${key}`, label: f[key], autoComplete: auto, maxLength: max, value: form[key], onChange: (e: { target: { value: string } }) => { setForm({ ...form, [key]: e.target.value }); setDone(false) },
    problem: checked ? (problems as Record<string, string | false>)[`my-${key}`] || null : null,
  })
  const text = (v: string) => v.trim() || null
  return (<>
    <p>{w.account.details.lead}</p>
    <form className="stack" noValidate onSubmit={(e) => {
      e.preventDefault()
      setChecked(true)
      if (stopAt(problems)) return
      void run(async () => {
        const { me: next } = await ask<{ me: Self }>('/account/details', send({ name: form.name.trim(), phone: text(form.phone), street: text(form.street), unit: text(form.unit), city: text(form.city), postal: text(form.postal), language: form.language }))
        setMe(next)
        setDone(true)
      })
    }}>
      <Field {...box('name', 'name', 80)} /><Field {...box('phone', 'tel', 30)} type="tel" optional /><Field {...box('street', 'address-line1', 120)} optional />
      <Field {...box('unit', 'address-line2', 30)} optional /><Field {...box('city', 'address-level2', 60)} optional /><Field {...box('postal', 'postal-code', 10)} optional />
      <div className="field"><label htmlFor="my-language">{w.account.details.language}</label>
        <select id="my-language" value={form.language} onChange={(e) => { setForm({ ...form, language: e.target.value as 'en' | 'fr' }); setDone(false) }}><option value="en">English</option><option value="fr">Français</option></select></div>
      <Trouble code={error} />
      <div className="row"><button className="button" disabled={busy}>{busy ? f.wait : f.save}</button><span role="status">{done && f.saved}</span></div>
    </form></>)
}

function Data({ onDeleted }: { onDeleted: () => void }) {
  const w = usePages()
  const t = w.account.data
  const [password, setPassword] = useState('')
  const [sure, setSure] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <div className="parts">
      <section><h2>{t.export}</h2><p>{t.exportText}</p><p><a className="button is-quiet" href="/api/account/export" download>{t.exportButton}</a></p></section>
      <section><h2>{t.delete}</h2><p>{t.deleteText}</p>
        <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); if (!stopAt({ 'delete-password': !password && w.form.needed })) setSure(true) }}>
          <PasswordField id="delete-password" label={w.form.passwordNow} value={password} onChange={setPassword} />
          <Trouble code={error === 'wrong' ? 'wrong-now' : error} />
          <p><button className="button is-quiet is-danger" disabled={busy}>{t.deleteButton}</button></p>
        </form>
        <Sure open={sure} title={t.deleteSure} text={t.deleteText} yes={t.deleteButton} no={w.form.cancel} busy={busy} onNo={() => setSure(false)} onYes={() => {
          setSure(false)
          void run(async () => {
            const { salt } = await ask<{ salt: string }>('/account/salt')
            await ask('/account/delete', send({ proof: await proofOf(password, salt) }))
            onDeleted()
          })
        }} />
      </section>
    </div>
  )
}
