import { NAMES, type Language } from '../content/names'
import { anyProduct, LENSES, PART_KINDS, resolveSelection, type PartKind, type Selection } from './catalogue'
import { live } from './live'

/** Name and texts of any product: written by us, changed by the owner, or added in the panel. */
export function namesOf(language: Language, id: string) {
  const { rules, own } = live()
  const built = NAMES[language].product[id as keyof typeof NAMES.en.product] as { name: string; kind: string; line: string; about: string } | undefined
  if (built) return { ...built, ...rules.texts[id]?.[language] }
  return own.find((p) => p.id === id)?.names[language] ?? { name: id, kind: '', line: '', about: '' }
}

/** Name of one part of the builder, for example "Ember". */
export function partName(language: Language, kind: PartKind, sku: string, productId = 'fulmar'): string {
  const part = anyProduct(productId)?.builder?.[kind].find((p) => p.sku === sku)
  if (!part) return sku
  return 'lens' in part ? NAMES[language].lens[part.lens].name : NAMES[language].finish[part.finish] ?? sku
}

/** "Tortoise, brown fade", or for a built goggle "Lens Ember, Frame Chalk, Strap Ink". */
export function choiceName(language: Language, productId: string, skus: Selection): string {
  const product = anyProduct(productId)
  if (!product) return skus.join(', ')
  const own = product.choices?.find((c) => c.sku === skus[0])?.own
  if (own) return own.name[language]
  if (!product.builder) return NAMES[language].choice[skus[0]!] ?? skus.join(', ')
  return PART_KINDS.map((kind, i) => {
    const colon = language === 'fr' ? ' : ' : ': '
    return `${NAMES[language].part[kind]}${colon}${partName(language, kind, skus[i] ?? '', productId)}`
  }).join(', ')
}

export function productName(language: Language, productId: string): string {
  return namesOf(language, productId).name
}

/** Any part or colour by its stock id, for messages such as "Strap Ochre is sold out". */
export function skuName(language: Language, sku: string): string {
  const names = NAMES[language]
  for (const p of live().own) {
    const own = p.choices.find((c) => c.sku === sku)
    if (own) return `${p.names[language].name} (${own.name[language]})`
  }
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
  const product = anyProduct(productId)
  const chosen = product && resolveSelection(product, skus)
  return chosen ? { id: chosen.lens, ...LENSES[chosen.lens] } : null
}

export function money(language: Language, cents: number): string {
  return new Intl.NumberFormat(language === 'fr' ? 'fr-CA' : 'en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100)
}
