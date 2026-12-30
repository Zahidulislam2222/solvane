import { Link } from 'react-router'
import { Empty, Page, REASON, RETURN_STATE, teamMeta, useTeam, when } from './kit'

export const meta = () => teamMeta('Returns')
type Row = { id: string; order_id: string; number: string; name: string | null; state: string; reason: string; note: string; created_at: number; lines: { qty: number }[] }

export default function Returns() {
  const { data, error } = useTeam<{ returns: Row[] }>('/returns')
  return (
    <Page title="Returns" ready={Boolean(data)} error={error}>
      <p>Open one to accept or refuse it, to say that it arrived, and to pay it back.</p>
      {data?.returns.length ? (
        <div className="table is-stack"><table><thead><tr><th>Order</th><th>Customer</th><th>State</th><th>Reason</th><th className="num">Pieces</th><th>Asked</th></tr></thead>
          <tbody>{data.returns.map((r) => <tr key={r.id}><td><Link to={`/staff/order?id=${r.order_id}`}><strong>{r.number}</strong></Link></td><td>{r.name}</td><td><span className={`tag${r.state === 'asked' ? ' is-paid' : ''}`}>{RETURN_STATE[r.state]}</span></td>
            <td>{REASON[r.reason]}{r.note && <span className="quiet"> “{r.note.slice(0, 80)}”</span>}</td><td className="num" data-label="Pieces">{r.lines.reduce((s, l) => s + l.qty, 0)}</td><td data-label="Asked">{when(r.created_at)}</td></tr>)}</tbody></table></div>
      ) : <Empty>No returns.</Empty>}
    </Page>
  )
}
