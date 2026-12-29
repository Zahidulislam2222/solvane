import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import shop from '../../config/shop.json'
import site from '../../config/site.json'
import { live } from '../../shared/live'
import { money } from '../../shared/naming'
import { looksLikeEmail } from '../features/account/sign-in-form'
import { ask, send, useShopInfo } from '../lib/api'
import { useFillingIn, useMe, useSignedIn } from '../lib/me'
import { langOf } from '../lib/meta'
import { pageMetaOf, usePages } from '../lib/pages'
import { useShop } from '../lib/shop'
import { Field, stopAt, TextField, Trouble, useAction } from '../ui/form'
import '../ui/pages-more.css'
import type { Route } from './+types/help'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/help', 'help')
const TOPICS = ['order', 'product', 'return', 'other'] as const

export default function Help() {
  const { language, words } = useShop()
  const t = usePages().help
  const { rules } = live()
  const { hash } = useLocation()
  useEffect(() => { if (hash.startsWith('#contact')) document.getElementById('contact')?.scrollIntoView() }, [hash])
  const cash = (n: number) => money(language, n)
  const fees = shop.delivery.zones.map((z) => `${words.checkout.zone[z.id]} ${cash(rules.delivery.fees[z.id] ?? z.fee)}`).join(', ')
  return (
    <main id="content" className="page narrow">
      <h1>{t.title}</h1><p className="lead">{t.lead}</p>
      <div className="answers">
        {t.questions({ fees, free: cash(rules.delivery.freeFrom), pickup: rules.pickup[language], days: rules.returnDays }).map(([question, texts]) => (
          <details key={question}><summary>{question}</summary><div>{texts.map((x) => <p key={x}>{x}</p>)}</div></details>
        ))}
      </div>
      <Contact order={new URLSearchParams(hash.split('?')[1] ?? '').get('order') ?? ''} />
    </main>
  )
}

function Contact({ order: first }: { order: string }) {
  const { language } = useShop()
  const w = usePages()
  const t = w.help
  const signedIn = useSignedIn()
  const me = useMe(signedIn)
  const filling = useFillingIn(me, signedIn)
  const info = useShopInfo(true)
  const [name, setName] = useState<string | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  const [topic, setTopic] = useState<string | null>(null)
  const [order, setOrder] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [trap, setTrap] = useState('')
  const [checked, setChecked] = useState(false)
  const [sent, setSent] = useState<{ id: string; key: string } | null>(null)
  const { busy, error, run } = useAction()
  const now = { name: name ?? me?.name ?? '', email: email ?? me?.email ?? '', topic: topic ?? (first ? 'order' : 'product'), order: order ?? first }
  const problems = { 'contact-name': !now.name.trim() && w.form.nameWrong, 'contact-email': !looksLikeEmail(now.email) && w.form.emailWrong, 'contact-text': text.trim().length < 2 && t.textWrong }
  const problem = (k: keyof typeof problems) => (checked ? problems[k] || null : null)
  if (sent) {
    const path = `/${language}/messages#id=${sent.id}&key=${sent.key}`
    return (
      <section id="contact" className="contact"><h2>{t.sent}</h2><div role="status" className="stack"><p>{t.sentNote}</p>{info?.email && <p>{t.sentMail}</p>}</div>
        <p><Link className="button" to={path}>{t.open}</Link></p></section>
    )
  }
  return (
    <section id="contact" className="contact" aria-labelledby="contact-title">
      <h2 id="contact-title">{t.contact}</h2><p>{t.contactLead}</p>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        setChecked(true)
        if (stopAt(problems)) return
        void run(async () => setSent(await ask('/messages', send({ name: now.name.trim(), email: now.email.trim(), topic: now.topic, order: now.order.trim() || null, text: text.trim(), language, website: trap }))))
      }}>
        <Field id="contact-name" label={w.form.name} autoComplete="name" maxLength={80} value={now.name} onChange={(e) => setName(e.target.value)} problem={problem('contact-name')} />
        <Field id="contact-email" type="email" label={w.form.email} autoComplete="email" autoCapitalize="none" maxLength={200} value={now.email} onChange={(e) => setEmail(e.target.value)} problem={problem('contact-email')} />
        <div className="field"><label htmlFor="contact-topic">{t.topic}</label>
          <select id="contact-topic" value={now.topic} onChange={(e) => setTopic(e.target.value)}>{TOPICS.map((x) => <option key={x} value={x}>{t.topics[x]}</option>)}</select></div>
        {(now.topic === 'order' || now.topic === 'return') && <Field id="contact-order" label={t.order} optional maxLength={20} value={now.order} onChange={(e) => setOrder(e.target.value)} />}
        <TextField id="contact-text" label={t.text} value={text} onChange={(e) => setText(e.target.value)} problem={problem('contact-text')} />
        {/* Nobody sees this box. Programs that fill in every box give themselves away. */}
        <input className="hidden" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={(e) => setTrap(e.target.value)} />
        <Trouble code={error} />
        <p><button className="button" disabled={busy || filling}>{busy ? w.form.wait : t.button}</button></p>
      </form>
      <p>{t.or} <a href={`mailto:${site.contact}`}>{site.contact}</a></p>
    </section>
  )
}
