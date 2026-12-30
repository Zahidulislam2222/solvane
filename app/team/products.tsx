import { Link } from 'react-router'
import { defaultSelection, PRODUCTS, type Product } from '../../shared/catalogue'
import type { OwnProduct, Rules } from '../../shared/live'
import { namesOf } from '../../shared/naming'
import { Photo } from '../features/product/photo'
import { useShop } from '../lib/shop'
import { cash, Page, teamMeta, useTeam } from './kit'

export const meta = () => teamMeta('Products and prices')

export default function Products() {
  useShop()
  const { data, error } = useTeam<{ own: OwnProduct[]; rules: Rules }>('/products')
  const row = (id: string, skus: string[], price: number, shown: boolean, note: string) => {
    const names = namesOf('en', id)
    return (
      <tr key={id}><td><span className="thumb"><Photo skus={skus} alt="" sizes="6rem" /></span></td><td><Link to={`/staff/product?id=${id}`}><strong>{names.name}</strong></Link><br /><span className="quiet">{names.kind}</span></td>
        <td className="num">{cash(price)}</td><td>{shown ? 'On the wall' : <strong>Hidden</strong>}</td><td className="quiet">{note}</td></tr>
    )
  }
  const built = (p: Product) => row(p.id, defaultSelection(p), data!.rules.prices[p.id] ?? p.price, !data!.rules.hidden.includes(p.id), p.builder ? 'Turns in 3D, customers build it' : 'Turns in 3D')
  return (
    <Page title="Products and prices" ready={Boolean(data)} error={error} tools={<Link className="button" to="/staff/product?new=1">Add a product</Link>}>
      <p>Prices are before tax. A change counts at once, also for carts that are already full. Orders keep the price they were made with.</p>
      {data && <div className="table is-stack"><table><thead><tr><th><span className="hidden">Photo</span></th><th>Product</th><th className="num">Price</th><th>Shop</th><th>About</th></tr></thead>
        <tbody>{PRODUCTS.map(built)}{data.own.map((p) => row(p.id, [p.choices[0]!.sku], p.price, p.shown, 'Added here, with photos'))}</tbody></table></div>}
    </Page>
  )
}
