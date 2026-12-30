import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '../lib/browser'
import { useAction } from '../ui/form'
import { Empty, Page, Problem, team, teamMeta, useTeam, type OrderSummary } from './kit'
import { OrderTable } from './order-table'

export const meta = () => teamMeta('Orders')
const LISTS = [['all', 'All'], ['prepare', 'To prepare'], ['ship', 'To send'], ['pickup', 'Ready for pickup'], ['sent', 'Sent'], ['closed', 'Finished'], ['cancelled', 'Cancelled'], ['urgent', 'Look at this']] as const
type List = { orders: OrderSummary[]; more: number | null }

export default function Orders() {
  const [query, setQuery] = useQuery()
  const list = query.get('list') ?? 'all'
  const search = query.get('search') ?? ''
  const [typed, setTyped] = useState('')
  useEffect(() => setTyped(search), [search])
  return (
    <Page title="Orders">
      <form className="row" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(typed.trim() ? { search: typed.trim() } : {}) }}>
        <label className="hidden" htmlFor="order-search">Search orders</label><input id="order-search" type="search" placeholder="Number, name, email or payment" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button className="button is-quiet">Search</button></form>
      {search ? <p>Found for “{search}”. <Link to="/staff/orders">Show all orders</Link></p>
        : <nav className="tabs" aria-label="Which orders">{LISTS.map(([id, text]) => <Link key={id} to={`?list=${id}`} aria-current={id === list ? 'page' : undefined}>{text}</Link>)}</nav>}
      <Found key={`${list} ${search}`} path={`/orders?${new URLSearchParams({ list, search })}`} searched={Boolean(search)} />
    </Page>
  )
}
/** One list. Another list is a new one of these, so late answers for the old list cannot get into it. */
function Found({ path, searched }: { path: string; searched: boolean }) {
  const { data, setData, error } = useTeam<List>(path)
  const more = useAction()
  return (
    <>
      <Problem code={error ?? more.error} />
      {!data ? !error && <p role="status">One moment</p> : data.orders.length ? <OrderTable orders={data.orders} /> : <Empty>{searched ? 'Nothing found.' : 'No orders here.'}</Empty>}
      {data?.more && <p><button type="button" className="button is-quiet" disabled={more.busy} onClick={() => void more.run(async () => { const next = await team<List>(`${path}&before=${data.more}`); setData({ orders: [...data.orders, ...next.orders], more: next.more }) })}>Show more</button></p>}
    </>
  )
}
