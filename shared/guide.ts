import { LENSES, PRODUCTS, resolveSelection, sizeOf, type Light, type Product, type ProductId, type Selection, type Use } from './catalogue'
import guide from '../catalogue/guide.json'

/** The free guide: four answers in, up to three products out. Only catalogue facts, no outside service. */
export type GuideAnswers = { use: Use; light: Light | 'any'; width: 'narrow' | 'medium' | 'wide' | 'unknown'; overGlasses: boolean }
export type GuideReason = 'use' | 'light' | 'width' | 'glasses'
/** `close`: everything fits except the width, which is one step off. It is shown apart and never counted as a fit. */
export type GuideResult = { product: ProductId; skus: Selection; reasons: GuideReason[]; close: boolean }

function selections(product: Product): Selection[] {
  if (product.builder) {
    const { lens, frame, strap } = product.builder
    return lens.map((l) => [l.sku, frame[0]!.sku, strap[0]!.sku])
  }
  return product.choices!.map((c) => [c.sku])
}

export function widthGroup(product: Product): 'narrow' | 'medium' | 'wide' {
  const { frameWidth } = sizeOf(product.id)
  const limits = guide.width[product.type]
  return frameWidth <= limits.narrowTo ? 'narrow' : frameWidth >= limits.wideFrom ? 'wide' : 'medium'
}

export function recommend(answers: GuideAnswers): GuideResult[] {
  const found: (GuideResult & { score: number })[] = []
  for (const product of PRODUCTS) {
    if (!product.uses.includes(answers.use)) continue
    if (answers.overGlasses && !product.overGlasses) continue
    const reasons: GuideReason[] = ['use']
    if (answers.overGlasses) reasons.push('glasses')
    const fitting = selections(product).filter((skus) => {
      const lens = LENSES[resolveSelection(product, skus)!.lens]
      return answers.light === 'any' || lens.light.includes(answers.light)
    })
    if (!fitting.length) continue
    if (answers.light !== 'any') reasons.push('light')
    let score = 1
    let close = false
    if (answers.width !== 'unknown') {
      const group = widthGroup(product)
      if (group === answers.width) {
        score += 2
        reasons.push('width')
      } else if (group !== 'medium' && answers.width !== 'medium') continue
      else close = true
    }
    if (product.uses[0] === answers.use) score += 0.5
    found.push({ product: product.id, skus: fitting[0]!, reasons, close, score })
  }
  return found.sort((a, b) => Number(a.close) - Number(b.close) || b.score - a.score).slice(0, guide.most).map(({ product, skus, reasons, close }) => ({ product, skus, reasons, close }))
}
