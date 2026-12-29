import shop from '../config/shop.json'
import { productById, resolveSelection, type Selection } from './catalogue'
import { live } from './live'

/** All money is in whole cents. The Worker is the only one who decides; the browser uses the same rule to show a price. */

export type Mode = 'pickup' | 'delivery'
export type Line = { product: string; skus: Selection; qty: number }
export type PricedLine = Line & { type: string; unit: number; total: number }
export type Quote = {
  lines: PricedLine[]
  subtotal: number
  /** Everything taken off: the offer and the code. */
  discount: number
  codeDiscount: number
  delivery: number
  taxes: { id: string; amount: number }[]
  tax: number
  total: number
  zone: string | null
}
/** A discount code whose dates and count were already checked. */
export type Code = { code: string; kind: 'percent' | 'amount'; value: number; min: number }
export type RuleError = 'empty' | 'line' | 'too-many' | 'postal' | 'outside'
export class PriceError extends Error {
  readonly code: RuleError
  constructor(code: RuleError) {
    super(code)
    this.code = code
  }
}

export function unitPrice(productId: string, skus: Selection): number {
  const product = productById(productId)
  const chosen = product && resolveSelection(product, skus)
  if (!product || !chosen) throw new PriceError('line')
  return product.price + chosen.extra
}

/** Any two sunglasses for a fixed price. The dearest are paired first, which is best for the buyer. */
export function offerDiscount(lines: { type: string; unit: number; qty: number }[]): number {
  const { type, count } = shop.offer
  const { on, price } = live().rules.offer
  if (!on) return 0
  const units = lines.filter((l) => l.type === type).flatMap((l) => Array<number>(l.qty).fill(l.unit)).sort((a, b) => b - a)
  let discount = 0
  for (let i = 0; i + count <= units.length; i += count) {
    const together = units.slice(i, i + count).reduce((a, b) => a + b, 0)
    discount += Math.max(0, together - price)
  }
  return discount
}

/** A code comes after the offer, and never makes the order free: the payment page needs an amount. */
export function codeDiscount(goods: number, code: Code | null): number {
  if (!code || goods < code.min) return 0
  const wanted = code.kind === 'percent' ? Math.round(goods * code.value / 100) : code.value
  return Math.max(0, Math.min(wanted, goods - shop.smallestTotal))
}

/** "h2x1y4" -> "H2X 1Y4"; anything that is not a Canadian postal code is null. */
export function cleanPostal(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '')
  return /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(code) ? `${code.slice(0, 3)} ${code.slice(3)}` : null
}

export function zoneFor(postal: string) {
  return shop.delivery.zones.find((z) => z.prefixes.some((p) => postal.startsWith(p))) ?? null
}

/** Rounds half up on whole cents. The rate is turned into a whole number first, so no decimal error can creep in. */
export function taxOn(cents: number, rate: number): number {
  const scale = 100_000
  return Math.floor((cents * Math.round(rate * scale) + scale / 2) / scale)
}

export function priceLines(lines: Line[]): PricedLine[] {
  if (!lines.length) throw new PriceError('empty')
  if (lines.length > shop.maxLines) throw new PriceError('too-many')
  const seen = new Set<string>()
  return lines.map((line) => {
    const product = productById(line.product)
    const chosen = product && resolveSelection(product, line.skus)
    if (!product || !chosen || !Number.isInteger(line.qty) || line.qty < 1) throw new PriceError('line')
    if (line.qty > shop.maxPerLine) throw new PriceError('too-many')
    const key = `${line.product}|${chosen.skus.join()}`
    if (seen.has(key)) throw new PriceError('line')
    seen.add(key)
    const unit = product.price + chosen.extra
    return { product: product.id, skus: chosen.skus, qty: line.qty, type: product.type, unit, total: unit * line.qty }
  })
}

export function quote(lines: Line[], mode: Mode, postal: string | null, code: Code | null = null): Quote {
  const priced = priceLines(lines)
  const subtotal = priced.reduce((sum, l) => sum + l.total, 0)
  const offer = offerDiscount(priced)
  const off = codeDiscount(subtotal - offer, code)
  const discount = offer + off
  const { fees, freeFrom } = live().rules.delivery
  let delivery = 0
  let zone: string | null = null
  if (mode === 'delivery') {
    const code = postal && cleanPostal(postal)
    if (!code) throw new PriceError('postal')
    const found = zoneFor(code)
    if (!found) throw new PriceError('outside')
    zone = found.id
    delivery = subtotal - discount >= freeFrom ? 0 : fees[found.id] ?? found.fee
  }
  const base = subtotal - discount + delivery
  const taxes = shop.taxes.map((t) => ({ id: t.id, amount: taxOn(base, t.rate) }))
  const tax = taxes.reduce((sum, t) => sum + t.amount, 0)
  return { lines: priced, subtotal, discount, codeDiscount: off, delivery, taxes, tax, total: base + tax, zone }
}
