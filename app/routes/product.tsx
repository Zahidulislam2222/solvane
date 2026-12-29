import { productById } from '../../shared/catalogue'
import { langOf, pageMeta } from '../lib/meta'
import type { Route } from './+types/product'

export const meta = ({ params }: Route.MetaArgs) => {
  const product = productById(params.id)
  return product ? pageMeta(langOf(params), `/products/${product.id}`, { product: product.id }) : pageMeta(langOf(params), '', 'lost')
}
export default function Product() { return null }
