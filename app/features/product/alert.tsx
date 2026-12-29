import { useId, useState } from 'react'
import { api } from '../../lib/api'
import { useShop } from '../../lib/shop'

/** Sold out: one email when it is back. Only shown while the shop can send emails. */
export function Alert({ sku }: { sku: string }) {
  const { language, words } = useShop()
  const t = words.product
  const id = useId()
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'' | 'busy' | 'done' | 'failed'>('')
  if (state === 'done') return <p className="notice" role="status">{t.alertDone}</p>
  return (
    <form className="field alert" noValidate onSubmit={(e) => {
      e.preventDefault()
      setState('busy')
      api.alert(sku, email.trim(), language).then(() => setState('done'), () => setState('failed'))
    }}>
      <strong>{t.alert}</strong><label htmlFor={id}>{t.alertEmail}</label>
      <span className="row"><input id={id} type="email" autoComplete="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="button is-quiet" disabled={state === 'busy' || !email.trim()}>{t.alertButton}</button></span>
      <p role="alert" className="problem">{state === 'failed' ? t.alertFailed : ''}</p>
    </form>
  )
}
