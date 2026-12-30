import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { MetaDescriptor } from 'react-router'
import type { Rules } from '../../shared/live'
import { money } from '../../shared/naming'
import { ApiError, ask, send } from '../lib/api'
import { applyLive } from '../lib/live'
import { setMe } from '../lib/me'
import { useAction } from '../ui/form'
import { moment } from '../ui/show'

export const cash = (n: number) => money('en', n)
export const when = (at: number) => moment('en', at)
export const teamMeta = (title: string): MetaDescriptor[] => [{ title: `${title}, Solvane team` }, { name: 'robots', content: 'noindex' }]

/** After these nobody knows whether the shop did it. The same request may then be sent again, under the same number. */
export const unsure = (e: unknown) => !(e instanceof ApiError) || e.code === 'network' || e.code === 'closed'

const PROBLEMS: Record<string, string> = {
  'moved-on': 'This changed in the meantime. The page now shows the newest state.', 'not-found': 'This is no longer there.', 'owner-only': 'Only an owner can do this.', input: 'Something is missing or not allowed. Check the fields.',
  'too-much': 'That is more than what is left of the payment.', 'below-zero': 'There are not that many left.', address: 'Fill in name, street and city. The postal code must stay in the same area, because the fee was paid for it.',
  'changed-by-other': 'Someone else changed the settings just now. Your view is up to date again; make your change once more.', 'own-two-step-first': 'Turn on two-step sign-in for yourself first (My sign-in). Otherwise you would lock yourself out.',
  taken: 'This exists already.', 'is-customer': 'This address belongs to a customer account. Use another address for the team.', 'last-owner': 'The shop needs at least one owner.', 'not-yourself': 'You cannot change your own access. Another owner can.',
  'open-orders': 'This customer has an open order. Finish it first.', 'has-orders': 'Orders name this product. Hide it instead; it can be deleted when those orders are over.', 'colour-gone': 'A colour that was sold before cannot be removed. Set its stock to zero instead.',
  photo: 'A photo is missing or could not be used.', full: 'There is no room for more photos. Delete a product that you no longer need.', 'too-large': 'This photo is too large.',
  'slow-down': 'That was a lot at once. Wait a minute.', network: 'No answer from the shop. If you just changed something, look here whether it was saved before you do it again.', closed: 'This did not work. Try again in a moment.',
}
export const problemText = (code: string) => PROBLEMS[code] ?? PROBLEMS.closed!
export const Problem = ({ code }: { code: string | null }) => <div role="alert">{code && <p className="notice is-bad">{problemText(code)}</p>}</div>

/** Every answer of the panel. When the session is over, the sign-in form comes back. */
export async function team<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await ask<T>(`/team${path}`, body === undefined ? {} : { ...send(body), wait: 20_000 })
  } catch (e) {
    if (e instanceof ApiError && e.code === 'sign-in') setMe(null)
    throw e
  }
}
export function useTeam<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Someone may search or choose another list while the first one is still on its way. The newest question counts, never the first.
  const turn = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++turn.current
    if (!path) return
    setError(null)
    try {
      const next = await team<T>(path)
      if (turn.current === mine) setData(next)
    } catch (e) {
      if (turn.current === mine) setError(e instanceof ApiError ? e.code : 'closed')
    }
  }, [path])
  useEffect(() => { setData(null); void reload() }, [reload])
  return { data, setData, error, reload }
}
/** Title, then the content or why it is not there. */
export function Page({ title, back, tools, children, ready = true, error = null }: { title: string; back?: ReactNode; tools?: ReactNode; children?: ReactNode; ready?: boolean; error?: string | null }) {
  return (
    <main id="content" className="team-page">
      {back && <p className="no-print">{back}</p>}
      <div className="team-head"><h1>{title}</h1>{tools}</div>
      {ready ? children : error ? <><Problem code={error} /><p><button type="button" className="button is-quiet" onClick={() => window.location.reload()}>Try again</button></p></> : <p role="status">One moment</p>}
    </main>
  )
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>

/** The shop's settings with their version, so two people cannot undo each other without noticing. */
export function useRules() {
  const { data, setData, error: loadError, reload } = useTeam<{ rules: Rules; version: number; history: { version: number; who: string; created_at: number }[] }>('/rules')
  const { busy, error, run } = useAction()
  const [saved, setSaved] = useState(false)
  const save = async (change: Partial<Rules>, what: string) => {
    setSaved(false)
    const ok = await run(async () => {
      try {
        await team('/rules', { rules: { ...data!.rules, ...change }, version: data!.version, what })
      } catch (e) {
        if (e instanceof ApiError && e.code === 'changed-by-other') await reload()
        throw e
      }
      await reload()
      applyLive(await team('/shop'))
    })
    setSaved(ok)
    return ok
  }
  return { rules: data?.rules ?? null, history: data?.history ?? [], setData, busy, error: error ?? loadError, saved, save }
}

/** "129", "129.5" or "129,50" as whole cents. Anything else is null. */
export function cents(text: string): number | null {
  const m = /^\s*\$?\s*(\d{1,6})(?:[.,](\d{1,2}))?\s*\$?\s*$/.exec(text)
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null
}
export const dollars = (n: number) => (n / 100).toFixed(2)

export const STATE: Record<string, string> = { waiting: 'Waiting for payment', paid: 'To prepare', prepared: 'Prepared', closed: 'Finished', expired: 'Never paid', cancelled: 'Cancelled', needs_owner: 'Look at this' }
export const stateOf = (o: { state: string; mode: string; sent: number | null }) =>
  (o.state === 'prepared' ? (o.sent ? 'Sent' : o.mode === 'pickup' ? 'Ready for pickup' : 'To send') : STATE[o.state] ?? o.state)
export const TOPIC: Record<string, string> = { order: 'Order', product: 'Product', return: 'Return', other: 'Other' }
export const RETURN_STATE: Record<string, string> = { asked: 'Waiting for your answer', approved: 'On its way back', refused: 'Refused', received: 'Arrived' }
export const REASON: Record<string, string> = { size: 'It does not fit', look: 'It looks different than expected', damaged: 'It is damaged', wrong: 'It is not what was ordered', other: 'Something else' }
export type OrderSummary = { id: string; number: string; state: string; mode: string; name: string | null; total: number; created: number; sent: number | null; area: string | null }
