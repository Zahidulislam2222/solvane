import { NAMES, type Language } from '../content/names'
import { LENSES, PART_KINDS, productById, resolveSelection, type PartKind, type Selection } from './catalogue'

/** Name of one part of the builder, for example "Ember". */
export function partName(language: Language, kind: PartKind, sku: string, productId = 'fulmar'): string {
  const part = productById(productId)?.builder?.[kind].find((p) => p.sku === sku)
  if (!part) return sku
  return 'lens' in part ? NAMES[language].lens[part.lens].name : NAMES[language].finish[part.finish] ?? sku
}

/** "Tortoise, brown fade", or for a built goggle "Lens Ember, Frame Chalk, Strap Ink". */
export function choiceName(language: Language, productId: string, skus: Selection): string {
  const product = productById(productId)
  if (!product) return skus.join(', ')
  if (!product.builder) return NAMES[language].choice[skus[0]!] ?? skus.join(', ')
  return PART_KINDS.map((kind, i) => {
    const colon = language === 'fr' ? ' : ' : ': '
    return `${NAMES[language].part[kind]}${colon}${partName(language, kind, skus[i] ?? '', productId)}`
  }).join(', ')
}

export function productName(language: Language, productId: string): string {
  return NAMES[language].product[productId as keyof typeof NAMES.en.product]?.name ?? productId
}

/** Any part or colour by its stock id, for messages such as "Strap Ochre is sold out". */
export function skuName(language: Language, sku: string): string {
  const names = NAMES[language]
  if (names.choice[sku]) {
    const id = sku.split('-')[0]!
    return `${productName(language, id)} (${names.choice[sku]})`
  }
  for (const kind of PART_KINDS) {
    if (sku.includes(`-${kind}-`)) {
      const id = sku.split('-')[0]!
      return `${productName(language, id)}: ${names.part[kind].toLowerCase()} ${partName(language, kind, sku, id)}`
    }
  }
  return sku
}

export function lensOf(productId: string, skus: Selection) {
  const product = productById(productId)
  const chosen = product && resolveSelection(product, skus)
  return chosen ? { id: chosen.lens, ...LENSES[chosen.lens] } : null
}

export function money(language: Language, cents: number): string {
  return new Intl.NumberFormat(language === 'fr' ? 'fr-CA' : 'en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100)
}
