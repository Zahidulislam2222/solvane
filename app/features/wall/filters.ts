import { LENSES, shownProducts, type Light, type Product } from '../../../shared/catalogue'
import { widthGroup } from '../../../shared/guide'

export type Filters = { light: Light | ''; type: Product['type'] | ''; width: 'narrow' | 'medium' | 'wide' | ''; glasses: boolean }
const LIGHT = ['bright', 'mixed', 'flat']
const TYPE = ['sunglasses', 'goggles']
const WIDTH = ['narrow', 'medium', 'wide']
const oneOf = <T extends string>(value: string | null, list: string[]) => (value && list.includes(value) ? value : '') as T | ''

/** Filters live in the address, so a filtered wall can be shared and Back works. */
export const readFilters = (q: URLSearchParams): Filters => ({
  light: oneOf(q.get('light'), LIGHT), type: oneOf(q.get('type'), TYPE), width: oneOf(q.get('width'), WIDTH), glasses: q.get('glasses') === '1',
})

const lensesOf = (p: Product) => (p.builder ? p.builder.lens.map((l) => l.lens) : p.choices!.map((c) => c.lens))

export const applyFilters = (f: Filters) => shownProducts().filter((p) =>
  (!f.type || p.type === f.type) && (!f.glasses || p.overGlasses) && (!f.width || widthGroup(p) === f.width)
  && (!f.light || lensesOf(p).some((id) => LENSES[id].light.includes(f.light as Light))))

/** With a light filter, the card shows a colour whose lens fits that light. */
export function selectionFor(p: Product, light: Light | '') {
  const fits = (id: keyof typeof LENSES) => !light || LENSES[id].light.includes(light)
  if (p.builder) {
    const lens = p.builder.lens.find((l) => fits(l.lens)) ?? p.builder.lens[0]!
    return [lens.sku, p.builder.frame[0]!.sku, p.builder.strap[0]!.sku]
  }
  return [(p.choices!.find((c) => fits(c.lens)) ?? p.choices![0]!).sku]
}
