import { describe, expect, it } from 'vitest'
import limits from '../../catalogue/guide.json'
import { LENSES, productById, resolveSelection, sizeOf, type Light, type Use } from '../../shared/catalogue'
import { recommend, type GuideAnswers } from '../../shared/guide'

const USES: Use[] = ['everyday', 'driving', 'snow']
const LIGHTS: (Light | 'any')[] = ['bright', 'mixed', 'flat', 'any']
const WIDTHS: GuideAnswers['width'][] = ['narrow', 'medium', 'wide', 'unknown']
const all = USES.flatMap((use) => LIGHTS.flatMap((light) => WIDTHS.flatMap((width) => [true, false].map((overGlasses) => ({ use, light, width, overGlasses })))))

describe('free guide (A24)', () => {
  it('is right for all 96 possible answers', () => {
    for (const a of all) {
      const found = recommend(a)
      expect(found.length).toBeLessThanOrEqual(limits.most)
      for (const r of found) {
        const p = productById(r.product)!
        const text = JSON.stringify([a, r])
        const lens = LENSES[resolveSelection(p, r.skus)!.lens]
        const { frameWidth } = sizeOf(p.id)
        const { narrowTo, wideFrom } = limits.width[p.type]
        const width = frameWidth <= narrowTo ? 'narrow' : frameWidth >= wideFrom ? 'wide' : 'medium'
        expect(p.uses, text).toContain(a.use)
        if (a.overGlasses) expect(p.overGlasses, text).toBe(true)
        if (a.light !== 'any') expect(lens.light, text).toContain(a.light)
        expect(r.close, text).toBe(a.width !== 'unknown' && width !== a.width)
      }
      // Real fits come first.
      expect(found.map((r) => r.close)).toEqual([...found.map((r) => r.close)].sort())
    }
  })
  it.each([
    [{ use: 'snow', light: 'flat', width: 'unknown', overGlasses: true }, ['fulmar']],
    [{ use: 'snow', light: 'mixed', width: 'unknown', overGlasses: false }, ['fulmar']],
    [{ use: 'everyday', light: 'any', width: 'narrow', overGlasses: false }, ['wren']],
    [{ use: 'driving', light: 'bright', width: 'wide', overGlasses: false }, ['brant']],
    [{ use: 'everyday', light: 'flat', width: 'unknown', overGlasses: false }, []],
    [{ use: 'driving', light: 'any', width: 'unknown', overGlasses: true }, []],
    [{ use: 'snow', light: 'any', width: 'medium', overGlasses: false }, []],
  ] as [GuideAnswers, string[]][])('%j fits %j', (answers, products) => {
    expect(recommend(answers).filter((r) => !r.close).map((r) => r.product)).toEqual(products)
  })
})
