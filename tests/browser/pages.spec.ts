import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import products from '../../catalogue/products.json' with { type: 'json' }
import { LANGUAGES, openFromWall, still, watch } from './help'

const paths = ['', ...products.map((p) => `/products/${p.id}`), '/guide', '/about', '/privacy', '/help', '/terms', '/sign-in', '/sign-up', '/forgot', '/new-password', '/confirm', '/saved', '/messages', '/checkout', '/order']
const privatePages = ['/forgot', '/new-password', '/confirm', '/saved', '/messages', '/checkout', '/order']
const honest = { en: 'Test payments only, nothing is shipped.', fr: 'rien n’est expédié' }

for (const language of LANGUAGES) for (const path of paths) {
  test(`/${language}${path}: accessible, honest, nothing from outside, right language links`, async ({ page }) => {
    const seen = watch(page)
    await page.goto(`/${language}${path}`, { waitUntil: 'networkidle' })
    await page.waitForSelector('html[data-ready]')
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]!.target.join()} ${v.nodes[0]!.failureSummary}`)).toEqual([])
    await expect(page.locator('html')).toHaveAttribute('lang', language === 'fr' ? 'fr-CA' : 'en-CA')
    const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
    expect(text).toContain(honest[language])
    expect(text).not.toMatch(/\bCE\b|\bANSI\b|\bNaN\b/)
    expect(text).not.toMatch(/\bdemo\b|\bmockup\b|fictional|fictif|100 ?% UV|UV ?400|undefined|\[object/i)
    expect(text).not.toMatch(/[—·→]/)
    // Private pages are kept out of search engines, so only the others name their translation there.
    const hidden = privatePages.includes(path)
    await expect(page.locator('meta[name=robots][content*=noindex]')).toHaveCount(hidden ? 1 : 0)
    for (const l of LANGUAGES) await expect(page.locator(`link[hreflang^="${l}"]`)).toHaveCount(hidden ? 0 : 1)
    await expect(page.locator('.top-tools a[hreflang]')).toHaveAttribute('href', `/${language === 'en' ? 'fr' : 'en'}${path}`)
    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height: 800 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `at ${width}`).toBeLessThanOrEqual(0)
    }
    expect(seen.problems).toEqual([])
    expect(seen.outside).toEqual([])
  })
}

test('the opened product, the cart and a guide result are accessible too', async ({ page }) => {
  const check = async () => {
    await still(page)
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]!.target.join()} ${v.nodes[0]!.failureSummary}`)).toEqual([])
  }
  await openFromWall(page, 'fulmar')
  await page.waitForTimeout(3000)
  await check()
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click()
  await expect(page.locator('.drawer .is-total dd')).toContainText('$')
  await check()
  await page.goto('/en/guide')
  await page.waitForSelector('html[data-ready]')
  await page.getByRole('button', { name: 'Show what fits' }).click()
  await check()
})

test('scrolling down a product, the photo never lies over sizes, lens and reviews', async ({ page }) => {
  const over = async () => {
    await page.locator('.product-facts').evaluate((e) => e.scrollIntoView({ block: 'end' }))
    await page.waitForTimeout(300)
    return page.evaluate(() => {
      const [photo, facts] = ['.stage', '.product-facts'].map((s) => document.querySelector(s)!.getBoundingClientRect())
      return Math.max(0, Math.round(photo!.bottom - facts!.top))
    })
  }
  for (const width of [1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 720 })
    await page.goto('/en/products/brant')
    expect(await over(), `page, ${width} wide`).toBe(0)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/en')
  await page.locator('[data-product=tern] .frame').click()
  await expect(page.locator('dialog.opened .product-facts')).toBeAttached()
  await page.waitForTimeout(1000)
  expect(await over(), 'opened from the wall').toBe(0)
})

test('without JavaScript every page still shows its product, price and photo', async ({ browser, baseURL }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false, baseURL })).newPage()
  await page.goto('/en')
  await expect(page.locator('.card')).toHaveCount(6)
  await page.goto('/fr/products/fulmar')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fulmar')
  await expect(page.locator('.buy-price strong')).toContainText('169,00')
  await expect(page.locator('.stage-photo img').first()).toBeVisible()
  await page.context().close()
})

test('unknown addresses answer 404 with a helpful page, and safety headers are set', async ({ page, request }) => {
  for (const path of ['/nothing', '/fr/nothing', '/en/products/none', '/api/nothing']) expect((await request.get(path)).status(), path).toBe(404)
  const seen = watch(page)
  await page.goto('/fr/nothing')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA')
  await expect(page.locator('main a')).toBeVisible()
  expect(seen.problems.filter((p) => !p.includes('404'))).toEqual([])
  const headers = (await request.get('/en')).headers()
  expect(headers['x-frame-options']).toBe('DENY')
  expect(headers['x-content-type-options']).toBe('nosniff')
  expect(headers['x-robots-tag']).toBe('noindex')
  await page.goto('/en')
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  expect(policy).not.toMatch(/script-src[^;]*unsafe-inline|unsafe-eval'(?<!wasm-unsafe-eval')/)
  await expect(page.locator('script[src^="http"]')).toHaveCount(0)
})

test('the page asks before nothing: no cookies, only the cart is stored', async ({ page, context }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await page.locator('.quick-add').first().click()
  await page.waitForTimeout(500)
  expect(await context.cookies()).toEqual([])
  expect(await page.evaluate(() => Object.keys(localStorage))).toHaveLength(1)
})
