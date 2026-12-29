import { useState } from 'react'
import { Link } from 'react-router'
import { useTicket } from '../features/account/use-ticket'
import { ask, send } from '../lib/api'
import { setMe, type Self } from '../lib/me'
import { langOf } from '../lib/meta'
import { pageMetaOf, usePages } from '../lib/pages'
import { useShop } from '../lib/shop'
import { Trouble, useAction } from '../ui/form'
import '../ui/pages-more.css'
import type { Route } from './+types/confirm'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/confirm', 'confirm')

/** A button on purpose: some mail programs open every link by themselves, and that must not confirm anything. */
export default function Confirm() {
  const { language } = useShop()
  const w = usePages()
  const t = w.confirm
  const { token, ticket, problem } = useTicket()
  const [done, setDone] = useState('')
  const { busy, error, run } = useAction()
  return (
    <main id="content" className="page narrow">
      <h1>{t.title}</h1>
      {done ? <div className="stack" role="status"><p><strong>{done === 'email' ? t.changed : t.done}</strong></p><p><Link className="button" to={`/${language}/account`}>{t.go}</Link></p></div>
        : problem ? <p className="notice is-bad" role="alert">{problem === 'cut' ? w.newPassword.cut : w.errors[problem] ?? w.errors.closed}</p>
          : ticket ? (<>
            <p>{t.to(ticket.email)}</p><Trouble code={error} />
            <p><button type="button" className="button" disabled={busy} onClick={() => void run(async () => {
              const { kind } = await ask<{ kind: string }>('/account/confirm', send({ token }))
              setDone(kind)
              await ask<{ me: Self | null }>('/account').then((r) => setMe(r.me), () => undefined)
            })}>{busy ? w.form.wait : t.button}</button></p></>)
            : <p role="status">{w.form.wait}</p>}
    </main>
  )
}
