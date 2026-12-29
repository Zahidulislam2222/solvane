import { useState } from 'react'
import { ask, send } from '../../lib/api'
import { setMe, type Self } from '../../lib/me'
import { usePages } from '../../lib/pages'
import { proofOf, weakness } from '../../lib/password'
import { PasswordField, stopAt, Trouble, useAction } from '../../ui/form'

export type Ticket = { kind: 'reset' | 'invite' | 'confirm' | 'email'; email: string; name: string; salt: string; team: boolean }

/** Used by the link for a forgotten password and by the invitation to the team. */
export function NewPasswordForm({ ticket, token, onDone }: { ticket: Ticket; token: string; onDone: (me: Self | null) => void }) {
  const w = usePages()
  const [password, setPassword] = useState('')
  const [checked, setChecked] = useState(false)
  const { busy, error, run } = useAction()
  const weak = weakness(password, ticket.email, ticket.name)
  const problem = weak && w.form.weak[weak]
  return (
    <form className="stack" noValidate onSubmit={(e) => {
      e.preventDefault()
      setChecked(true)
      if (stopAt({ 'new-password': problem })) return
      void run(async () => {
        const { me } = await ask<{ me: Self | null }>('/account/new-password', send({ token, proof: await proofOf(password, ticket.salt) }))
        setMe(me)
        onDone(me)
      })
    }}>
      <p>{w.newPassword.forWho(ticket.email)}</p>
      {/* Password managers need to know which account this is. */}
      <input className="hidden" type="text" autoComplete="username" value={ticket.email} readOnly tabIndex={-1} aria-hidden="true" />
      <PasswordField id="new-password" label={w.form.passwordNew} value={password} onChange={setPassword} isNew problem={checked ? problem : null} />
      <Trouble code={error} />
      <p><button className="button" disabled={busy}>{busy ? w.form.wait : w.newPassword.button}</button></p>
    </form>
  )
}
