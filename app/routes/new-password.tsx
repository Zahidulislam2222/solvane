import { useState } from 'react'
import { Link } from 'react-router'
import { NewPasswordForm } from '../features/account/new-password-form'
import { useTicket } from '../features/account/use-ticket'
import type { Self } from '../lib/me'
import { langOf } from '../lib/meta'
import { pageMetaOf, usePages } from '../lib/pages'
import { useShop } from '../lib/shop'
import '../ui/pages-more.css'
import type { Route } from './+types/new-password'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/new-password', 'newPassword')

export default function NewPassword() {
  const { language } = useShop()
  const w = usePages()
  const t = w.newPassword
  const { token, ticket, problem } = useTicket()
  const [done, setDone] = useState<{ me: Self | null } | null>(null)
  return (
    <main id="content" className="page narrow">
      <h1>{t.title}</h1>
      {done ? (
        <div className="stack" role="status"><p><strong>{t.done}</strong> {ticket?.kind === 'reset' && t.others}</p>
          <p>{!done.me ? <Link className="button" to={ticket?.team ? '/staff' : `/${language}/sign-in`}>{t.signIn}</Link>
            : done.me.role === 'customer' ? <Link className="button" to={`/${language}/account`}>{w.confirm.go}</Link>
              : <a className="button" href="/staff">{t.team}</a>}</p></div>
      ) : problem ? (
        <><p className="notice is-bad" role="alert">{problem === 'cut' ? t.cut : w.errors[problem] ?? w.errors.closed}</p>
          <p><Link className="button is-quiet" to={`/${language}/forgot`}>{w.forgot.title}</Link></p></>
      ) : ticket ? <NewPasswordForm ticket={ticket} token={token} onDone={(me) => setDone({ me })} /> : <p role="status">{w.form.wait}</p>}
    </main>
  )
}
