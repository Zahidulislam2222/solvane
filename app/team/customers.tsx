import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '../lib/browser'
import { Field, Sure, useAction } from '../ui/form'
import { useTeamContext } from './context'
import { cash, Empty, Page, Problem, team, teamMeta, useTeam, when } from './kit'

export const meta = () => teamMeta('Customers')
type Row = { id: string; name: string; email: string; city: string | null; active: 0 | 1; orders: number; spent: number; seen_at: number }

export default function Customers() {
  const [query, setQuery] = useQuery()
  const search = query.get('search') ?? ''
  const [typed, setTyped] = useState('')
  useEffect(() => setTyped(search), [search])
  const { data, error, reload } = useTeam<{ customers: Row[] }>(`/customers?${new URLSearchParams({ search })}`)
  const { me } = useTeamContext()
  return (
    <Page title="Customers">
      <p>People with an account. Someone who bought without one is found under Orders.</p>
      <form className="row" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(typed.trim() ? { search: typed.trim() } : {}) }}>
        <label className="hidden" htmlFor="customer-search">Search customers</label><input id="customer-search" type="search" placeholder="Name or email" value={typed} onChange={(e) => setTyped(e.target.value)} /><button className="button is-quiet">Search</button></form>
      {!data ? <p role="status">{error ? 'This did not work. Try again in a moment.' : 'One moment'}</p> : data.customers.length ? (
        <div className="table is-stack"><table><thead><tr><th>Name</th><th>Email</th><th className="num">Orders in 30 days</th><th className="num">Spent</th><th>Last seen</th></tr></thead>
          <tbody>{data.customers.map((c) => <tr key={c.id}><td><Link to={`/staff/customer?id=${c.id}`}><strong>{c.name}</strong></Link>{!c.active && <span className="tag"> Locked</span>}</td><td>{c.email}</td><td className="num" data-label="Orders in 30 days">{c.orders}</td><td className="num" data-label="Spent">{cash(c.spent)}</td><td data-label="Last seen">{when(c.seen_at)}</td></tr>)}</tbody></table></div>
      ) : <Empty>{search ? 'Nobody found.' : 'Nobody has an account yet.'}</Empty>}
      {me.role === 'owner' && <Forget onDone={() => void reload()} />}
    </Page>
  )
}
/** People may ask to be forgotten, also those who never had an account. */
function Forget({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [sure, setSure] = useState(false)
  const [done, setDone] = useState('')
  const { busy, error, run } = useAction()
  const who = email.trim()
  return (
    <section><h2>Someone asks you to delete their data</h2><p>It also works for people who bought or wrote without an account. Make sure the request comes from this address.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); setDone(''); if (who) setSure(true) }}>
        <Field id="forget-email" type="email" label="Email address" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} /><button className="button is-quiet" disabled={busy || !who}>Delete the data</button></form>
      {error === 'not-found' ? <p role="alert" className="notice">There is nothing about this address.</p> : <Problem code={error} />}<p role="status">{done}</p>
      <Sure open={sure} title={`Delete everything about ${who}?`} text="The account, messages, reviews and alerts go, and the name and address on finished orders. Amounts stay until the orders end. This cannot be undone." yes="Delete it" no="Cancel" busy={busy} onNo={() => setSure(false)} onYes={() => { setSure(false); void run(async () => { await team('/forget', { email: who }); setDone(`Everything about ${who} is deleted.`); setEmail(''); onDone() }) }} /></section>
  )
}
