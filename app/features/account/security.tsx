import { useEffect, useState } from 'react'
import { renderSVG } from 'uqr'
import { ApiError, ask, send } from '../../lib/api'
import { useMe, setMe, type Self } from '../../lib/me'
import { usePages } from '../../lib/pages'
import { proofOf, weakness } from '../../lib/password'
import { useShop } from '../../lib/shop'
import { day } from '../../ui/show'
import { Field, PasswordField, stopAt, Trouble, useAction } from '../../ui/form'
import { looksLikeEmail } from './sign-in-form'

const proofNow = async (password: string) => proofOf(password, (await ask<{ salt: string }>('/account/salt')).salt)
/** The same words mean something else here: only the password can be wrong. */
const here = (code: string | null) => (code === 'wrong' ? 'wrong-now' : code)
const reload = async () => setMe((await ask<{ me: Self | null }>('/account')).me)

/** Password, email address, second step and devices. The same for customers, staff and owners. */
export function Security() {
  const me = useMe()
  if (!me) return null
  return <div className="parts"><ChangePassword me={me} /><ChangeEmail me={me} /><TwoStep me={me} /><Devices /></div>
}

function ChangePassword({ me }: { me: Self }) {
  const w = usePages()
  const t = w.account.security
  const [now, setNow] = useState('')
  const [next, setNext] = useState('')
  const [checked, setChecked] = useState(false)
  const [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  const weak = weakness(next, me.email, me.name)
  const problems = { 'password-now': !now && w.form.needed, 'password-next': weak && w.form.weak[weak] }
  return (
    <section><h2>{t.passwordTitle}</h2>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        setChecked(true)
        setDone(false)
        if (stopAt(problems)) return
        void run(async () => {
          const { salt } = await ask<{ salt: string }>('/account/salt')
          const [proof, wanted] = [await proofOf(now, salt), await proofOf(next, salt)]
          await ask('/account/password', send({ proof, next: wanted }))
          setNow(''); setNext(''); setChecked(false); setDone(true)
        })
      }}>
        <input className="hidden" type="text" autoComplete="username" value={me.email} readOnly tabIndex={-1} aria-hidden="true" />
        <PasswordField id="password-now" label={w.form.passwordNow} value={now} onChange={setNow} problem={checked ? problems['password-now'] || null : null} />
        <PasswordField id="password-next" label={w.form.passwordNew} value={next} onChange={setNext} isNew problem={checked ? problems['password-next'] : null} />
        <Trouble code={here(error)} />
        <div className="row"><button className="button" disabled={busy}>{busy ? w.form.wait : t.passwordButton}</button><span role="status">{done && t.passwordDone}</span></div>
      </form>
    </section>
  )
}

function ChangeEmail({ me }: { me: Self }) {
  const w = usePages()
  const t = w.account.security
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [checked, setChecked] = useState(false)
  const [done, setDone] = useState('')
  const { busy, error, run } = useAction()
  const problems = { 'email-new': !looksLikeEmail(email) && w.form.emailWrong, 'email-password': !password && w.form.needed }
  return (
    <section><h2>{t.emailTitle}</h2><p>{t.emailNow(me.email)}</p>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        setChecked(true)
        setDone('')
        if (stopAt(problems)) return
        void run(async () => {
          const to = email.trim()
          const { wait } = await ask<{ wait: boolean }>('/account/email', send({ proof: await proofNow(password), email: to }))
          if (!wait) await reload()
          setEmail(''); setPassword(''); setChecked(false); setDone(wait ? t.emailWait(to) : t.emailDone)
        })
      }}>
        <Field id="email-new" type="email" label={t.emailNew} autoComplete="email" autoCapitalize="none" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} problem={checked ? problems['email-new'] || null : null} />
        <PasswordField id="email-password" label={w.form.passwordNow} value={password} onChange={setPassword} problem={checked ? problems['email-password'] || null : null} />
        {error === 'taken' ? <p className="notice is-bad" role="alert">{t.emailTaken}</p> : <Trouble code={here(error)} />}
        <div className="row"><button className="button" disabled={busy}>{busy ? w.form.wait : t.emailButton}</button></div>
        <p role="status">{done}</p>
      </form>
    </section>
  )
}

/** `onCodes`: whether the recovery codes are on the screen or on their way, so that nobody takes the page away. */
export function TwoStep({ me, onCodes }: { me: Self; onCodes?: (there: boolean) => void }) {
  const w = usePages()
  const t = w.account.security
  const [password, setPassword] = useState('')
  const [setup, setSetup] = useState<{ secret: string; link: string } | null>(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [copied, setCopied] = useState(false)
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useAction()
  const there = Boolean(codes) || (Boolean(setup) && busy)
  useEffect(() => { onCodes?.(there); return () => onCodes?.(false) }, [there, onCodes])
  if (codes) {
    return (
      <section><h2>{t.codesTitle}</h2><p>{t.codes}</p>
        <ul className="codes">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
        <div className="row"><button type="button" className="button is-quiet" onClick={() => void navigator.clipboard.writeText(codes.join('\n')).then(() => setCopied(true), () => undefined)}>{copied ? t.codesCopied : t.codesCopy}</button>
          <button type="button" className="button" onClick={() => { setCodes(null); void reload() }}>{t.codesDone}</button></div>
      </section>
    )
  }
  if (setup) {
    return (
      <section><h2>{t.twoTitle}</h2><p>{t.twoScan}</p>
        {/* Drawn on this device. The key is not sent to a picture service. */}
        <div className="qr" aria-hidden="true" dangerouslySetInnerHTML={{ __html: renderSVG(setup.link, { border: 2 }) }} />
        <p>{t.twoKey} <code className="key">{setup.secret.match(/.{1,4}/g)!.join(' ')}</code></p>
        <form className="stack" noValidate onSubmit={(e) => {
          e.preventDefault()
          void run(async () => { const r = await ask<{ codes: string[] }>('/account/two-step/on', send({ code })); setSetup(null); setCode(''); setCodes(r.codes) })
        }}>
          <Field id="two-code" label={t.twoCode} inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
          <Trouble code={error} />
          <div className="row"><button className="button" disabled={busy}>{t.twoButton}</button><button type="button" className="plain" onClick={() => setSetup(null)}>{w.form.cancel}</button></div>
        </form>
      </section>
    )
  }
  // Without a proven address, a stranger could lock the real person out with this.
  if (!me.confirmed && !me.twoStep) {
    return (
      <section><h2>{t.twoTitle}</h2><p>{t.twoOff}</p><p>{t.twoConfirm(me.email)}</p><Trouble code={error} />
        <p role="status">{sent ? w.account.againDone : <button type="button" className="button is-quiet" disabled={busy} onClick={() => void run(async () => { await ask('/account/confirm-again', send({})); setSent(true) })}>{t.twoConfirmButton}</button>}</p></section>
    )
  }
  return (
    <section><h2>{t.twoTitle}</h2><p>{me.twoStep ? t.twoOn : t.twoOff}</p>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        if (stopAt({ 'two-password': !password && w.form.needed })) return
        void run(async () => {
          const proof = await proofNow(password)
          if (me.twoStep) { await ask('/account/two-step/off', send({ proof })); await reload() } else setSetup(await ask<{ secret: string; link: string }>('/account/two-step/start', send({ proof })).catch(async (e: unknown) => {
            // Turned on somewhere else in the meantime: show it as it is.
            if (e instanceof ApiError && e.code === 'already') { setPassword(''); await reload() }
            throw e
          }))
          setPassword('')
        })
      }}>
        <PasswordField id="two-password" label={w.form.passwordNow} value={password} onChange={setPassword} />
        <Trouble code={here(error)} />
        <p><button className="button" disabled={busy}>{busy ? w.form.wait : me.twoStep ? t.twoStop : t.twoStart}</button></p>
      </form>
    </section>
  )
}

type Session = { device: string; since: number; seen: number; here: boolean }
function Devices() {
  const { language } = useShop()
  const t = usePages().account.security
  const [sessions, setSessions] = useState<Session[]>([])
  const [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  useEffect(() => { void run(async () => setSessions((await ask<{ sessions: Session[] }>('/account/sessions')).sessions)) // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, [])
  return (
    <section><h2>{t.devices}</h2>
      <ul className="plain-list">{sessions.map((s, i) => <li key={i}><strong>{s.device}</strong>{s.here && <> ({t.here})</>}, <span className="quiet">{t.seen(day(language, s.seen))}</span></li>)}</ul>
      <Trouble code={error} />
      {sessions.length > 1 && <p><button type="button" className="button is-quiet" disabled={busy} onClick={() => void run(async () => { await ask('/account/sign-out-others', send({})); setSessions((l) => l.filter((s) => s.here)); setDone(true) })}>{t.others}</button></p>}
      <p role="status">{done && t.othersDone}</p>
    </section>
  )
}
