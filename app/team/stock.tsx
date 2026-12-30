import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { useQuery } from '../lib/browser'
import { Field, useAction } from '../ui/form'
import { Empty, Page, Problem, team, teamMeta, unsure, useTeam, when } from './kit'

export const meta = () => teamMeta('Stock')
type Part = { sku: string; name: string; left: number; held: number; waiting: number }
type Data = { low: number; parts: Part[]; changes: { name: string; delta: number; reason: string; who: string; created_at: number }[] }
const REASONS = ['Delivery arrived', 'Counted again', 'Damaged', 'Used for photos or display', 'Other']

export default function Stock() {
  const [query, setQuery] = useQuery()
  const { data, error, reload } = useTeam<Data>('/stock')
  const [open, setOpen] = useState<string | null>(null)
  const [done, setDone] = useState('')
  // What was typed or ticked shows at once. The address follows a moment later, and must not take a letter back.
  const [chosen, setChosen] = useState<{ search: string; onlyLow: boolean } | null>(null)
  const { key, state } = useLocation()
  const own = Boolean((state as { typed?: boolean } | null)?.typed)
  const moved = useNavigationType() === 'POP'
  // Another way here, such as the menu or the Back button: the address decides again.
  useEffect(() => { if (!own || moved) setChosen(null) }, [key, own, moved])
  const { search, onlyLow } = chosen ?? { search: query.get('search') ?? '', onlyLow: query.get('low') === '1' }
  const change = (next: { search?: string; onlyLow?: boolean }) => {
    const now = { search, onlyLow, ...next }
    setChosen(now)
    setQuery({ ...(now.search && { search: now.search }), ...(now.onlyLow && { low: '1' }) }, { replace: true, state: { typed: true } })
  }
  const parts = data?.parts.filter((p) => (!onlyLow || p.left <= data.low) && `${p.name} ${p.sku}`.toLowerCase().includes(search.toLowerCase().trim())) ?? []
  return (
    <Page title="Stock" ready={Boolean(data)} error={error}>
      <div className="row"><Field id="stock-search" type="search" label="Search" value={search} onChange={(e) => change({ search: e.target.value })} />
        <label className="tick"><input type="checkbox" checked={onlyLow} onChange={(e) => change({ onlyLow: e.target.checked })} />Only what runs low ({data?.low} or less)</label></div>
      <p role="status">{done}</p>
      {parts.length ? (
        <div className="table is-stack"><table><thead><tr><th>Part</th><th className="num">Can be sold</th><th className="num">In open orders</th><th className="num">Customers waiting</th><th><span className="hidden">Change</span></th></tr></thead>
          <tbody>{parts.map((p) => [
            <tr key={p.sku}><td><strong>{p.name}</strong><br /><span className="quiet">{p.sku}</span></td><td className="num" data-label="Can be sold">{p.left === 0 ? <strong className="bad">Sold out</strong> : <span className={data && p.left <= data.low ? 'bad' : ''}>{p.left}</span>}</td>
              <td className="num" data-label="In open orders">{p.held || ''}</td><td className="num" data-label="Customers waiting">{p.waiting || ''}</td><td><button type="button" className="plain" aria-expanded={open === p.sku} aria-label={`Change ${p.name}`} onClick={() => setOpen(open === p.sku ? null : p.sku)}>Change</button></td></tr>,
            open === p.sku && <tr key={`${p.sku}+`}><td colSpan={5}><Change part={p} onProblem={() => void reload()} onDone={(text) => reload().then(() => { setOpen((now) => (now === p.sku ? null : now)); setDone(text) })} /></td></tr>,
          ])}</tbody></table></div>
      ) : <Empty>Nothing found.</Empty>}
      <section><h2>Last changes by hand</h2>
        {data?.changes.length ? <ul className="history">{data.changes.map((c, i) => <li key={i}><span className="quiet">{when(c.created_at)}</span> <strong>{c.delta > 0 ? `+${c.delta}` : c.delta}</strong> {c.name}: {c.reason}, {c.who}</li>)}</ul> : <Empty>None yet. Sales and cancelled orders change the stock by themselves.</Empty>}</section>
    </Page>
  )
}

function Change({ part, onDone, onProblem }: { part: Part; onDone: (text: string) => Promise<void>; onProblem: () => void }) {
  const [way, setWay] = useState<'+' | '-'>('+')
  const [count, setCount] = useState('')
  const [reason, setReason] = useState(REASONS[0]!)
  const [other, setOther] = useState('')
  const { busy, error, run } = useAction()
  const request = useRef(crypto.randomUUID())
  const n = /^\d{1,5}$/.test(count.trim()) ? Number(count) : 0
  const why = reason === 'Other' ? other.trim() : reason
  return (
    <form className="row stock-change" onSubmit={(e) => {
      e.preventDefault()
      if (!n || why.length < 2) return
      void run(async () => {
        const delta = way === '+' ? n : -n
        try {
          await team('/stock', { request: request.current, sku: part.sku, delta, reason: why })
        } catch (e) {
          if (!unsure(e)) request.current = crypto.randomUUID()
          // Shows whether it was saved after all.
          onProblem()
          throw e
        }
        // Busy until the list is there and this form is gone, so nobody types a second change into it.
        await onDone(`${part.name}: ${part.left} is now ${part.left + delta}.`)
      })
    }}>
      <div className="field"><label htmlFor="stock-way">More or fewer</label><select id="stock-way" value={way} onChange={(e) => setWay(e.target.value as '+' | '-')}><option value="+">Add</option><option value="-">Take away</option></select></div>
      <Field id="stock-count" label="How many" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} autoFocus />
      <div className="field"><label htmlFor="stock-why">Why</label><select id="stock-why" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
      {reason === 'Other' && <Field id="stock-other" label="Reason" maxLength={120} value={other} onChange={(e) => setOther(e.target.value)} />}
      <button className="button" disabled={busy || !n || why.length < 2}>{n ? `Save: ${part.left} becomes ${way === '+' ? part.left + n : part.left - n}` : 'Save'}</button>
      <Problem code={error} />
    </form>
  )
}
