import { useEffect, useRef, useState } from 'react'
import { ApiError, ask, send } from '../../lib/api'
import { setMe, type Self } from '../../lib/me'
import { usePages } from '../../lib/pages'
import { proofOf } from '../../lib/password'
import { Field, PasswordField, stopAt, Trouble, useAction } from '../../ui/form'

export const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim())

/** Email and password, then a code if the account asks for one. The same form for customers, staff and owners. */
export function SignInForm({ onDone }: { onDone: (me: Self) => void }) {
  const w = usePages()
  const t = w.signIn
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [proof, setProof] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [checked, setChecked] = useState(false)
  const { busy, error, run } = useAction()
  const second = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (proof) second.current?.focus() }, [proof])

  const enter = async (p: string, c?: string) => {
    const { me } = await ask<{ me: Self }>('/account/sign-in', send({ email: email.trim(), proof: p, ...(c && { code: c }) }))
    setMe(me)
    onDone(me)
  }
  const problems = { 'sign-email': !looksLikeEmail(email) && w.form.emailWrong, 'sign-password': !password && w.form.needed }
  const submit = () => {
    setChecked(true)
    if (stopAt(problems)) return
    void run(async () => {
      const { salt } = await ask<{ salt: string }>('/account/salt', send({ email: email.trim() }))
      const p = await proofOf(password, salt)
      try {
        await enter(p)
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'code-needed')) throw e
        setProof(p)
      }
    })
  }
  if (proof) {
    return (
      <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); if (code.trim()) void run(() => enter(proof, code)) }}>
        <h2 ref={second} tabIndex={-1}>{t.codeTitle}</h2>
        <Field id="sign-code" label={t.code} hint={t.codeHint} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" maxLength={20} />
        <Trouble code={error} />
        <p className="quiet">{t.codeLost}</p>
        <div className="row"><button className="button" disabled={busy}>{busy ? t.busy : t.codeButton}</button><button type="button" className="plain" onClick={() => { setProof(null); setCode('') }}>{w.form.back}</button></div>
      </form>
    )
  }
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); submit() }}>
      <Field id="sign-email" label={w.form.email} type="email" autoComplete="username" autoCapitalize="none" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} problem={checked ? problems['sign-email'] || null : null} />
      <PasswordField id="sign-password" label={w.form.password} value={password} onChange={setPassword} problem={checked ? problems['sign-password'] || null : null} />
      <Trouble code={error} />
      <p><button className="button" disabled={busy}>{busy ? t.busy : t.button}</button></p>
    </form>
  )
}
