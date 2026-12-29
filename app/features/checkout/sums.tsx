import { money } from '../../../shared/naming'
import type { Mode } from '../../../shared/pricing'
import { useShop } from '../../lib/shop'

export function Sums({ subtotal, discount, delivery, taxes, total, mode, deliveryKnown = true }: {
  subtotal: number; discount: number; delivery: number; taxes: { id: string; amount: number }[]; total: number; mode: Mode; deliveryKnown?: boolean
}) {
  const { language, words } = useShop()
  const t = words.checkout
  const cash = (n: number) => money(language, n)
  return (
    <dl className="sums">
      <div><dt>{words.cart.products}</dt><dd>{cash(subtotal)}</dd></div>
      {discount > 0 && <div><dt>{words.cart.offer}</dt><dd>−{cash(discount)}</dd></div>}
      <div><dt>{mode === 'delivery' ? t.deliveryLine : t.pickupLine}</dt><dd>{!deliveryKnown ? '…' : delivery ? cash(delivery) : t.free}</dd></div>
      {taxes.map((x) => <div key={x.id}><dt>{t.tax[x.id]}</dt><dd>{cash(x.amount)}</dd></div>)}
      <div className="is-total"><dt>{t.total}</dt><dd>{cash(total)}</dd></div>
    </dl>
  )
}
