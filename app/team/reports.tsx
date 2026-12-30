import shop from '../../config/shop.json'
import type { Sales } from './context'
import { cash, Empty, Page, teamMeta, useTeam } from './kit'
import { SalesChart, SalesNumbers } from './sales-chart'

export const meta = () => teamMeta('Reports')
type Data = Sales & { products: { product_id: string; choice: string; name: string; choiceName: string; qty: number; amount: number }[]; codes: { code: string; orders: number; given: number }[] }

export default function Reports() {
  const { data, error } = useTeam<Data>('/reports')
  return (
    <Page title="Reports" ready={Boolean(data)} error={error} tools={<a className="button" href="/api/team/reports/orders.csv" download>Download all orders (CSV)</a>}>
      {data && (<>
        <p>Orders are deleted after {shop.personalDataDays} days to protect customers. Download them once a month for your bookkeeping: the file holds amounts and tax, but no names or addresses.</p>
        <SalesNumbers sales={data} />
        <dl className="numbers"><div><dt>GST and QST in these orders</dt><dd>{cash(data.tax)}</dd></div><div><dt>Picked up</dt><dd>{data.pickup} of {data.orders}</dd></div></dl>
        <SalesChart days={data.days} />
        <section><h2>What sells</h2>{data.products.length ? <div className="table is-stack"><table><thead><tr><th>Product</th><th>Colour or parts</th><th className="num">Pieces</th><th className="num">Before discounts and tax</th></tr></thead>
          <tbody>{data.products.map((p) => <tr key={`${p.product_id}|${p.choice}`}><td><strong>{p.name}</strong></td><td>{p.choiceName}</td><td className="num" data-label="Pieces">{p.qty}</td><td className="num" data-label="Before discounts and tax">{cash(p.amount)}</td></tr>)}</tbody></table></div> : <Empty>Nothing sold in the last 30 days.</Empty>}</section>
        {data.codes.length > 0 && <section><h2>Discount codes used</h2><div className="table is-stack"><table><thead><tr><th>Code</th><th className="num">Orders</th><th className="num">Given away</th></tr></thead><tbody>{data.codes.map((c) => <tr key={c.code}><td>{c.code}</td><td className="num" data-label="Orders">{c.orders}</td><td className="num" data-label="Given away">{cash(c.given)}</td></tr>)}</tbody></table></div></section>}
      </>)}
    </Page>
  )
}
