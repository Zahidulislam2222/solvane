import finishes from '../catalogue/finishes.json'
import lenses from '../catalogue/lenses.json'
import models from '../catalogue/models.generated.json'
import products from '../catalogue/products.json'
import sizes from '../models/sizes.json'
import { live, liveVersion, type OwnChoice } from './live'

export type LensId = keyof typeof lenses
export type FinishId = keyof typeof finishes
export type ProductId = keyof typeof models
export type Light = 'bright' | 'mixed' | 'flat'
export type Use = 'everyday' | 'driving' | 'snow'
export type PartKind = 'lens' | 'frame' | 'strap'
export const PART_KINDS = ['lens', 'frame', 'strap'] as const

export type Lens = { finish: FinishId; category: number; lightPercent: number; light: Light[] }
export type Choice = { sku: string; lens: LensId; look: Record<string, FinishId>; own?: OwnChoice }
export type LensPart = { sku: string; lens: LensId; extra: number }
export type ColourPart = { sku: string; finish: FinishId; extra: number }
export type Builder = { lens: LensPart[]; frame: ColourPart[]; strap: ColourPart[] }
export type Product = {
  id: string
  type: 'sunglasses' | 'goggles'
  price: number
  overGlasses: boolean
  uses: Use[]
  fixed?: Record<string, FinishId>
  choices?: Choice[]
  builder?: Builder
}
/** What a visitor chose: one ready colour, or one lens, one frame and one strap. */
export type Selection = string[]

/** The products this shop was built with, at their first prices. */
export const PRODUCTS = products as Product[]
export const LENSES = lenses as Record<LensId, Lens>
export const FINISHES = finishes as Record<FinishId, import('../app/three/materials').Finish>
/** Products added in the panel have photos only, so they are not in here. */
export const MODELS = models as Record<string, { file: string; bytes: number; triangles: number }>

export type Size = { frameWidth: number; lensWidth: number; lensHeight: number; bridge: number; temple: number }
export function sizeOf(id: string): Size {
  const found = sizes.products[id as ProductId] as Size | undefined ?? live().own.find((p) => p.id === id)?.size
  if (!found) throw new Error(`No size for ${id}`)
  const { frameWidth, lensWidth, lensHeight, bridge, temple } = found
  return { frameWidth, lensWidth, lensHeight, bridge, temple }
}

let made: { version: number; all: Product[] } | null = null
/** Every product with today's prices, also the hidden ones: old orders still have to be named. */
export function allProducts(): Product[] {
  if (made?.version === liveVersion()) return made.all
  const { rules, own } = live()
  const extra = <T extends { sku: string; extra: number }>(parts: T[]) => parts.map((p) => ({ ...p, extra: rules.extras[p.sku] ?? p.extra }))
  const all = [
    ...PRODUCTS.map((p): Product => ({
      ...p, price: rules.prices[p.id] ?? p.price,
      ...(p.builder && { builder: { lens: extra(p.builder.lens), frame: extra(p.builder.frame), strap: extra(p.builder.strap) } }),
    })),
    ...own.map((p): Product => ({
      id: p.id, type: p.type, price: p.price, overGlasses: p.overGlasses, uses: p.uses,
      choices: p.choices.map((c) => ({ sku: c.sku, lens: c.lens, look: {}, own: c })),
    })),
  ]
  made = { version: liveVersion(), all }
  return all
}
const isHidden = (id: string) => live().rules.hidden.includes(id) || live().own.some((p) => p.id === id && !p.shown)
/** What hangs on the wall now. */
export const shownProducts = () => allProducts().filter((p) => !isHidden(p.id))
export const anyProduct = (id: string) => allProducts().find((p) => p.id === id)
export const productById = (id: string) => (isHidden(id) ? undefined : anyProduct(id))

export function defaultSelection(product: Product): Selection {
  return product.builder ? PART_KINDS.map((kind) => product.builder![kind][0]!.sku) : [product.choices![0]!.sku]
}

/** Only complete choices that belong to this product. Anything else is null. */
export function resolveSelection(product: Product, skus: readonly string[]) {
  if (product.builder) {
    if (skus.length !== 3) return null
    const parts = PART_KINDS.map((kind) => {
      const found = product.builder![kind].filter((p) => skus.includes(p.sku))
      return found.length === 1 ? found[0]! : null
    })
    if (parts.some((p) => !p)) return null
    const [lens, frame, strap] = parts as [LensPart, ColourPart, ColourPart]
    return {
      skus: [lens.sku, frame.sku, strap.sku],
      lens: lens.lens,
      extra: lens.extra + frame.extra + strap.extra,
      look: { ...product.fixed, lens: LENSES[lens.lens].finish, frame: frame.finish, strap: strap.finish } as Record<string, FinishId>,
    }
  }
  const choice = skus.length === 1 ? product.choices!.find((c) => c.sku === skus[0]) : undefined
  if (!choice) return null
  return {
    skus: [choice.sku], lens: choice.lens, extra: 0,
    look: { ...product.fixed, ...choice.look, lens: LENSES[choice.lens].finish } as Record<string, FinishId>,
  }
}

export function lookOf(product: Product, skus: Selection) {
  const resolved = resolveSelection(product, skus)
  if (!resolved) throw new Error(`Unknown choice for ${product.id}: ${skus.join()}`)
  return Object.fromEntries(Object.entries(resolved.look).map(([part, finish]) => [part, FINISHES[finish]]))
}

export function allSkus(): string[] {
  return PRODUCTS.flatMap((p) => p.builder ? PART_KINDS.flatMap((k) => p.builder![k].map((x) => x.sku)) : p.choices!.map((c) => c.sku))
}
