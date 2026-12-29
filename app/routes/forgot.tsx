import { useState } from 'react'
import { Link } from 'react-router'
import { looksLikeEmail } from '../features/account/sign-in-form'
import { ask, send } from '../lib/api'
import { langOf } from '../lib/meta'
import { pageMetaOf, usePages } from '../lib/pages'
import { useShop } from '../lib/shop'
import { Field, stopAt, Trouble, useAction } from '../ui/form'
import '../ui/pages-more.css'
import type { Route } from './+types/forgot'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/forgot', 'forgot')

export default function Forgot() {
  const { language } = useShop()
  const w = usePages()
  const t = w.forgot
  const [email, setEmail] = useState('')
  const [checked, setChecked] = useState(false)
  const [answer, setAnswer] = useState<{ email: boolean } | null>(null)
  const { busy, error, run } = useAction()
  const problem = !looksLikeEmail(email) && w.form.emailWrong
  return (
    <main id="content" className="page narrow">
      <h1>{t.title}</h1>
      {answer ? (
        <div role="status" className="notice">{answer.email ? <p>{t.sent}</p> : <><p>{t.off}</p><p><Link to={`/${language}/help#contact`}>{t.offLink}</Link></p></>}</div>
      ) : (<>
        <p className="lead">{t.lead}</p>
        <form className="stack" noValidate onSubmit={(e) => {
          e.preventDefault()
          setChecked(true)
          if (stopAt({ 'forgot-email': problem })) return
          void run(async () => setAnswer(await ask('/account/forgot', send({ email: email.trim(), language }))))
        }}>
          <Field id="forgot-email" type="email" label={w.form.email} autoComplete="username" autoCapitalize="none" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} problem={checked ? problem || null : null} />
          <Trouble code={error} />
          <p><button className="button" disabled={busy}>{busy ? w.form.wait : t.button}</button></p>
        </form></>)}
      <p><Link to={`/${language}/sign-in`}>{w.signIn.title}</Link></p>
    </main>
  )
}
