import { productById } from '../../shared/catalogue'
import { OWN_PAGE } from '../../shared/paths'
import { langOf, pageMeta } from '../lib/meta'
import type { Route } from './+types/product'

export const meta = ({ params }: Route.MetaArgs) => {
  if (params.id === OWN_PAGE || params.id.startsWith('x-')) return pageMeta(langOf(params), '', 'own')
  const product = productById(params.id)
  return product ? pageMeta(langOf(params), `/products/${product.id}`, { product: product.id }) : pageMeta(langOf(params), '', 'lost')
}
export default function Product() { return null }
