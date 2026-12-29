import { defaultSelection, PART_KINDS, type Product, type Selection } from '../../../shared/catalogue'

/** A part that the address names but the shop does not have. It stays in the address until the visitor chooses another one. */
export type Missing = { index: number; sku: string }

/** Reads a choice from the address. Unknown parts are named, never silently replaced. */
export function readSelection(product: Product, query: URLSearchParams): { skus: Selection; missing: Missing[] } {
  const standard = defaultSelection(product)
  const known = (kind: number, sku: string) => (product.builder
    ? product.builder[PART_KINDS[kind]!].some((p) => p.sku === sku) : product.choices!.some((c) => c.sku === sku))
  const missing: Missing[] = []
  const skus = (product.builder ? PART_KINDS as readonly string[] : ['colour']).map((name, i) => {
    const asked = query.get(name)
    if (!asked) return standard[i]!
    if (known(i, asked)) return asked
    missing.push({ index: i, sku: asked.slice(0, 40) })
    return standard[i]!
  })
  return { skus, missing }
}

export function selectionQuery(product: Product, skus: Selection): string {
  if (skus.join() === defaultSelection(product).join()) return ''
  return `?${(product.builder ? PART_KINDS as readonly string[] : ['colour']).map((name, i) => `${name}=${encodeURIComponent(skus[i]!)}`).join('&')}`
}
