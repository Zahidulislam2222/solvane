import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { looksLikeEmail } from '../features/account/sign-in-form'
import { ask, send } from '../lib/api'
import { setMe, useMe, type Self } from '../lib/me'
import { langOf } from '../lib/meta'
import { pageMetaOf, takeReturn, usePages } from '../lib/pages'
import { proofOf, weakness } from '../lib/password'
import { useShop } from '../lib/shop'
import { Field, PasswordField, stopAt, Trouble, useAction } from '../ui/form'
import '../ui/pages-more.css'
import type { Route } from './+types/sign-up'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/sign-up', 'signUp')

export default function SignUp() {
  const { language } = useShop()
  const w = usePages()
  const t = w.signUp
  const navigate = useNavigate()
  const signedIn = Boolean(useMe())
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [checked, setChecked] = useState(false)
  const { busy, error, run } = useAction()
  useEffect(() => { if (signedIn) void navigate(takeReturn(`/${language}/account`), { replace: true }) }, [signedIn, language, navigate])
  const weak = weakness(password, email, name)
  const problems = { 'up-name': !name.trim() && w.form.nameWrong, 'up-email': !looksLikeEmail(email) && w.form.emailWrong, 'up-password': weak && w.form.weak[weak] }
  const problem = (key: keyof typeof problems) => (checked ? problems[key] || null : null)
  return (
    <main id="content" className="page narrow">
      <h1>{t.title}</h1><p className="lead">{t.lead}</p>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        setChecked(true)
        if (stopAt(problems)) return
        void run(async () => {
          const { salt } = await ask<{ salt: string }>('/account/salt', send({ email: email.trim() }))
          const { me } = await ask<{ me: Self }>('/account/sign-up', send({ email: email.trim(), name: name.trim(), proof: await proofOf(password, salt), language }))
          setMe(me)
        })
      }}>
        <Field id="up-name" label={w.form.name} autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} problem={problem('up-name')} />
        <Field id="up-email" type="email" label={w.form.email} autoComplete="username" autoCapitalize="none" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} problem={problem('up-email')} />
        <PasswordField id="up-password" label={w.form.password} value={password} onChange={setPassword} isNew problem={problem('up-password')} />
        <Trouble code={error} />
        <p><button className="button" disabled={busy}>{busy ? t.busy : t.button}</button></p>
      </form>
      <div className="stack is-tight">
        <p>{t.have} <Link to={`/${language}/sign-in`}>{w.signIn.title}</Link></p>
        <p><Link to={`/${language}/privacy`}>{t.privacy}</Link></p>
      </div>
    </main>
  )
}
