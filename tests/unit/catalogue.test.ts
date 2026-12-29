import { existsSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import modelRules from '../../config/models.json'
import shop from '../../config/shop.json'
import stage from '../../config/stage.json'
import photos from '../../catalogue/photos.generated.json'
import stock from '../../catalogue/stock.json'
import { GUIDE_FACTS } from '../../content/guide-facts'
import { NAMES } from '../../content/names'
import { allSkus, FINISHES, LENSES, lookOf, MODELS, PART_KINDS, PRODUCTS, resolveSelection, sizeOf } from '../../shared/catalogue'
import { STANDARD_RULES } from '../../shared/live'
import { choiceName, lensOf, money, skuName } from '../../shared/naming'
import sizes from '../../models/sizes.json'

describe('catalogue', () => {
  it('has every photo, in every size, for every colour and part', () => {
    for (const p of PRODUCTS) {
      const names = p.builder
        ? PART_KINDS.flatMap((k) => p.builder![k].flatMap((x) => stage.builderAngles.map((a) => `${x.sku}-${a}`)))
        : p.choices!.flatMap((c) => Object.keys(stage.angles).map((a) => `${c.sku}-${a}`))
      for (const n of names) for (const w of photos.widths) expect(existsSync(`public/photos/${photos.version}/${n}-${w}.webp`), `${n}-${w}`).toBe(true)
    }
  })
  it('has models inside the size limit that are the files on disk (A5)', () => {
    for (const [id, m] of Object.entries(MODELS)) {
      expect(statSync(`public${m.file}`).size, id).toBe(m.bytes)
      expect(m.bytes).toBeLessThanOrEqual(modelRules.maxBytes)
      expect(m.triangles).toBeLessThanOrEqual(modelRules.maxTriangles)
    }
  })
  it('gives every part of every model a finish (A18)', () => {
    for (const p of PRODUCTS) {
      const parts = [...modelRules.parts[sizes.products[p.id as 'brant'].type as 'goggle']].sort()
      for (const c of p.choices ?? []) expect(Object.keys(lookOf(p, [c.sku])).sort()).toEqual(parts)
    }
    for (const f of Object.values(FINISHES)) expect(f.color).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('has a stock number for every part and nothing else', () => {
    expect(Object.keys(stock).sort()).toEqual(allSkus().sort())
  })
  it('keeps lens darkness and its percentage in the same category', () => {
    const range = { 1: [43, 80], 2: [18, 43], 3: [8, 18] } as Record<number, [number, number]>
    for (const [id, l] of Object.entries(LENSES)) {
      expect(l.lightPercent, id).toBeGreaterThan(range[l.category]![0])
      expect(l.lightPercent, id).toBeLessThanOrEqual(range[l.category]![1])
    }
  })
  it('lens facts follow the lens, not the product (R15)', () => {
    expect(lensOf('fulmar', ['fulmar-lens-dawn', 'fulmar-frame-ink', 'fulmar-strap-ink'])?.category).toBe(1)
    expect(lensOf('fulmar', ['fulmar-lens-ember', 'fulmar-frame-ink', 'fulmar-strap-ink'])?.category).toBe(3)
  })
  it('sizes fit together', () => {
    for (const p of PRODUCTS.filter((x) => x.type === 'sunglasses')) {
      const s = sizeOf(p.id)
      expect(s.lensWidth * 2 + s.bridge).toBeLessThan(s.frameWidth)
    }
  })
})

describe('names in both languages (A13)', () => {
  it.each(['en', 'fr'] as const)('%s names every colour and part', (lang) => {
    for (const sku of allSkus()) expect(skuName(lang, sku)).not.toContain(sku)
    for (const p of PRODUCTS) for (const c of p.choices ?? []) expect(choiceName(lang, p.id, [c.sku])).not.toContain(c.sku)
    expect(Object.keys(NAMES[lang].lens).sort()).toEqual(Object.keys(LENSES).sort())
  })
  it('names a built goggle by its three parts', () => {
    const skus = ['fulmar-lens-ember', 'fulmar-frame-pine', 'fulmar-strap-brick']
    expect(choiceName('en', 'fulmar', skus)).toBe('Lens: Ember, Frame: Pine, Strap: Brick')
    expect(choiceName('fr', 'fulmar', skus)).toBe('Écran : Braise, Monture : Pin, Sangle : Brique')
    expect(resolveSelection(PRODUCTS.find((p) => p.id === 'fulmar')!, skus)!.extra).toBe(1500)
  })
})

it('the facts for the AI guide hold the same numbers as the settings', () => {
  const whole = (n: number, lang: 'en' | 'fr') => money(lang, n).replace(/[.,]00/, '')
  for (const lang of ['en', 'fr'] as const) {
    const text = GUIDE_FACTS[lang](STANDARD_RULES)
    for (const n of [shop.offer.price, shop.delivery.freeFrom, ...shop.delivery.zones.map((z) => z.fee)]) expect(text).toContain(whole(n, lang))
  }
})
