import { describe, expect, it } from 'vitest'
import { PART_KINDS, productById, PRODUCTS } from '../../shared/catalogue'
import { cleanPostal, offerDiscount, PriceError, quote, taxOn, unitPrice, zoneFor, type Line } from '../../shared/pricing'

const l = (product: string, skus: string, qty = 1): Line => ({ product, skus: skus.split(' '), qty })
const BIG = 'fulmar-lens-dawn fulmar-frame-pine fulmar-strap-brick'

// Calculated by hand, in cents: subtotal, discount, delivery, GST, QST, total.
const TABLE: [string, Line[], 'pickup' | 'delivery', string | null, number[]][] = [
  ['one pair, pickup', [l('brant', 'brant-ink')], 'pickup', null, [12900, 0, 0, 645, 1287, 14832]],
  ['two sunglasses for 239, Montreal', [l('tern', 'tern-gold'), l('wren', 'wren-gold')], 'delivery', 'h2x 1y4', [28800, 4900, 700, 1230, 2454, 28284]],
  ['three sunglasses, dearest two paired, free delivery', [l('brant', 'brant-fog'), l('wren', 'wren-gold'), l('tern', 'tern-gold')], 'delivery', 'H2X1Y4', [41700, 4900, 0, 1840, 3671, 42311]],
  ['two of the same', [l('brant', 'brant-ink', 2)], 'pickup', null, [25800, 1900, 0, 1195, 2384, 27479]],
  ['dearest goggle, Quebec City', [l('fulmar', BIG)], 'delivery', 'G1R 2B5', [20900, 0, 1600, 1125, 2244, 25869]],
  ['two goggles get no offer, near Montreal', [l('merlin', 'merlin-ink'), l('merlin', 'merlin-chalk')], 'delivery', 'J4B 5E4', [29000, 0, 1100, 1505, 3002, 34607]],
]

describe('prices to the cent (A19)', () => {
  it.each(TABLE)('%s', (_, lines, mode, postal, expected) => {
    const q = quote(lines, mode, postal)
    expect([q.subtotal, q.discount, q.delivery, q.taxes[0]!.amount, q.taxes[1]!.amount, q.total]).toEqual(expected)
  })
  it('rounds half a cent up and never uses decimals', () => {
    expect([taxOn(10, 0.05), taxOn(9, 0.05), taxOn(30, 0.05), taxOn(1000, 0.09975)]).toEqual([1, 0, 2, 100])
  })
  it('never lets the offer make something dearer', () => {
    expect(offerDiscount([{ type: 'sunglasses', unit: 10000, qty: 2 }])).toBe(0)
    expect(offerDiscount([{ type: 'sunglasses', unit: 14900, qty: 4 }])).toBe(2 * (29800 - 23900))
  })
})

describe('delivery area (A19)', () => {
  it.each([['H2X 1Y4', 'montreal'], ['J4B5E4', 'near'], ['j8x-1a1', 'quebec'], ['G1R2B5', 'quebec']])('%s is %s', (code, zone) => {
    expect(zoneFor(cleanPostal(code)!)?.id).toBe(zone)
  })
  it('refuses other provinces and text that is no postal code', () => {
    expect(() => quote([l('brant', 'brant-ink')], 'delivery', 'M5V 2T6')).toThrow('outside')
    for (const bad of ['', '12345', 'H2X', 'H2X 1Y', 'D1D 1D1', 'H2X 1Y4 x', null]) {
      expect(() => quote([l('brant', 'brant-ink')], 'delivery', bad)).toThrow('postal')
    }
  })
})

describe('builder price (A26)', () => {
  // Hand table: base 169.00; lens 0/15/15/25; frame 0/0/10; strap 0/0/5/5.
  const extra = { lens: [0, 1500, 1500, 2500], frame: [0, 0, 1000], strap: [0, 0, 500, 500] }
  const fulmar = productById('fulmar')!
  it('is right for all 48 choices', () => {
    let count = 0
    fulmar.builder!.lens.forEach((lens, i) => fulmar.builder!.frame.forEach((frame, j) => fulmar.builder!.strap.forEach((strap, k) => {
      expect(unitPrice('fulmar', [lens.sku, frame.sku, strap.sku])).toBe(16900 + extra.lens[i]! + extra.frame[j]! + extra.strap[k]!)
      count++
    })))
    expect(count).toBe(48)
  })
  it.each([
    ['a missing part', 'fulmar-lens-ember fulmar-frame-ink'],
    ['a doubled part', 'fulmar-lens-ember fulmar-lens-moss fulmar-frame-ink'],
    ['the same part twice', 'fulmar-lens-ember fulmar-frame-ink fulmar-frame-ink'],
    ['an unknown part', 'fulmar-lens-ember fulmar-frame-ink fulmar-strap-gold'],
    ['a part of another product', 'fulmar-lens-ember fulmar-frame-ink brant-ink'],
    ['four parts', 'fulmar-lens-ember fulmar-frame-ink fulmar-strap-ink fulmar-strap-brick'],
  ])('refuses %s', (_, skus) => expect(() => unitPrice('fulmar', skus.split(' '))).toThrow(PriceError))
  it('treats the same parts in another order as the same goggle', () => {
    const q = quote([l('fulmar', 'fulmar-strap-brick fulmar-lens-dawn fulmar-frame-pine')], 'pickup', null)
    expect(q.lines[0]!.skus).toEqual(BIG.split(' '))
    expect(() => quote([l('fulmar', BIG), l('fulmar', 'fulmar-strap-brick fulmar-lens-dawn fulmar-frame-pine')], 'pickup', null)).toThrow('line')
  })
})

it('refuses wrong counts', () => {
  for (const qty of [0, -1, 1.5, NaN, 11]) expect(() => quote([l('brant', 'brant-ink', qty)], 'pickup', null)).toThrow(PriceError)
  expect(() => quote([], 'pickup', null)).toThrow('empty')
})
it('every product has a whole price and a unique id', () => {
  for (const p of PRODUCTS) expect(Number.isInteger(p.price) && p.price > 0).toBe(true)
  expect(new Set(PRODUCTS.map((p) => p.id)).size).toBe(6)
  expect(PART_KINDS).toHaveLength(3)
})
