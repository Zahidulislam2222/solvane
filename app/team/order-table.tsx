import { Link } from 'react-router'
import { cash, stateOf, when, type OrderSummary } from './kit'

export function OrderTable({ orders }: { orders: OrderSummary[] }) {
  return (
    <div className="table is-stack"><table>
      <thead><tr><th>Order</th><th>Customer</th><th>State</th><th>Way</th><th className="num">Total</th><th>Ordered</th></tr></thead>
      <tbody>{orders.map((o) => (
        <tr key={o.id}><td><Link to={`/staff/order?id=${o.id}`}><strong>{o.number}</strong></Link></td><td>{o.name ?? 'deleted'}</td><td><span className={`tag is-${o.state}`}>{stateOf(o)}</span></td>
          <td>{o.mode === 'pickup' ? 'Pickup' : `Delivery ${o.area ?? ''}`}</td><td className="num">{cash(o.total)}</td><td>{when(o.created)}</td></tr>))}</tbody>
    </table></div>
  )
}
