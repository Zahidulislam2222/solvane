import { expect, test } from '@playwright/test'
import products from '../../catalogue/products.json' with { type: 'json' }
import { difference, drawn, noHint, stage } from './help'

const fulmar = products.find((p) => p.id === 'fulmar')!
const parts = fulmar.builder!
const group = (page: import('@playwright/test').Page, name: string) => page.getByRole('group', { name, exact: true })

test('all 48 goggles: picture, 3D and price agree (A25, A26)', async ({ page }) => {
  test.setTimeout(300_000)
  await noHint(page)
  await page.goto('/en/products/fulmar')
  await page.waitForSelector('html[data-ready]')
  await page.getByRole('button', { name: 'View in 3D' }).click()
  await drawn(page)
  let worst = 0
  for (const [l, lens] of parts.lens.entries()) for (const [f, frame] of parts.frame.entries()) for (const [s, strap] of parts.strap.entries()) {
    await group(page, 'Lens').locator('input').nth(l).check({ force: true })
    await group(page, 'Frame').locator('input').nth(f).check({ force: true })
    await group(page, 'Strap').locator('input').nth(s).check({ force: true })
    const price = fulmar.price + lens.extra + frame.extra + strap.extra
    await expect(page.locator('.buy-price strong')).toHaveText(`$${(price / 100).toFixed(2)}`)
    await page.waitForTimeout(200)
    const model = await stage(page).screenshot()
    await page.getByRole('button', { name: 'Photos' }).click()
    await expect.poll(() => page.locator('.stage-photo img').evaluateAll((all) => all.every((i) => (i as HTMLImageElement).complete))).toBe(true)
    await page.waitForTimeout(200)
    const photo = await stage(page).screenshot()
    await page.getByRole('button', { name: 'View in 3D' }).click()
    const share = await difference(model, photo)
    worst = Math.max(worst, share)
    expect(share, [lens.sku, frame.sku, strap.sku].join(' ')).toBeLessThan(0.015)
  }
  console.log(`worst of 48: ${(worst * 100).toFixed(3)}% of the pixels differ`)
})

test('parts picked in quick succession all stay picked', async ({ page }) => {
  await page.goto('/en/products/fulmar')
  await page.waitForSelector('html[data-ready]')
  const lost = await page.evaluate(async () => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
    const inputs = (name: string) => [...[...document.querySelectorAll('fieldset')].find((f) => f.querySelector('legend')?.textContent?.startsWith(name))!.querySelectorAll('input')]
    const bad: string[] = []
    // The pause between two picks goes from nothing to longer than the address needs to follow.
    for (let i = 0; i < 90; i++) {
      const want = [inputs('Lens')[i % 4]!, inputs('Frame')[i % 3]!, inputs('Strap')[(i % 2) * 3]!]
      for (const input of want) { input.click(); await wait((i % 30) / 2) }
      for (let t = 0; t < 12; t++) { if (!want.every((w) => w.checked)) { bad.push(`round ${i}, ${t}`); break } await wait(8) }
      await wait(60)
    }
    return bad
  })
  expect(lost).toEqual([])
})

test('a choice changes picture, price, lens facts and address, by keyboard, and says the new price once (A25, A28, A29)', async ({ page }) => {
  await page.goto('/en/products/fulmar')
  await page.waitForSelector('html[data-ready]')
  await page.waitForLoadState('networkidle')
  await group(page, 'Lens').locator('input').first().focus()
  await page.keyboard.press('ArrowDown')
  await expect(page).toHaveURL(/lens=fulmar-lens-glacier/)
  await expect(page.locator('[aria-live=polite]', { hasText: 'New price' })).toHaveText('New price $184.00')
  await expect(page.locator('.facts dt').first()).toHaveText('Glacier')
  const took = await page.evaluate(async () => {
    const before = [...document.querySelectorAll<HTMLImageElement>('.stage-photo img')].map((i) => i.currentSrc).join()
    const start = performance.now()
    document.querySelectorAll<HTMLInputElement>('.builder fieldset')[1]!.querySelectorAll('input')[1]!.click()
    for (;;) {
      await new Promise(requestAnimationFrame)
      const images = [...document.querySelectorAll<HTMLImageElement>('.stage-photo img')]
      if (images.map((i) => i.currentSrc).join() !== before && images.every((i) => i.complete)) return performance.now() - start
      if (performance.now() - start > 5000) return Infinity
    }
  })
  console.log(`picture changed after ${Math.round(took)} ms`)
  expect(took).toBeLessThan(100)
})

test('a shared address opens the same goggle; an unknown part is named and stays named (A28)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const [lens, frame, strap] = [parts.lens[2]!.sku, parts.frame[1]!.sku, parts.strap[2]!.sku]
  await page.goto(`/en/products/fulmar?lens=${lens}&frame=${frame}&strap=${strap}`)
  await page.waitForSelector('html[data-ready]')
  await expect(group(page, 'Lens').locator('input').nth(2)).toBeChecked()
  await expect(group(page, 'Frame').locator('input').nth(1)).toBeChecked()
  await expect(group(page, 'Strap').locator('input').nth(2)).toBeChecked()
  await page.getByRole('button', { name: 'Copy the link to this goggle' }).click()
  await expect(page.getByText('Link copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`lens=${lens}&frame=${frame}&strap=${strap}`)

  await page.goto(`/en/products/fulmar?lens=${lens}&frame=${frame}&strap=fulmar-strap-plaid`)
  await page.waitForSelector('html[data-ready]')
  await expect(page.locator('.notice')).toContainText('fulmar-strap-plaid')
  await expect(page.locator('.buy-button')).toBeDisabled()
  await expect(group(page, 'Strap').locator('input:checked')).toHaveCount(0)
  // Changing another part does not hide the problem.
  await group(page, 'Lens').locator('input').nth(0).check({ force: true })
  await expect(page.locator('.notice')).toContainText('fulmar-strap-plaid')
  await group(page, 'Strap').locator('input').nth(1).check({ force: true })
  await expect(page.locator('.notice')).toHaveCount(0)
  await expect(group(page, 'Frame').locator('input').nth(1)).toBeChecked()
  await expect(page.locator('.buy-button')).toBeEnabled()
})

test('a sold-out part stays visible, is named and cannot be bought', async ({ page }) => {
  await page.goto('/en/products/fulmar?lens=fulmar-lens-ember&frame=fulmar-frame-chalk&strap=fulmar-strap-ochre')
  await page.waitForSelector('html[data-ready]')
  await expect(page.locator('.buy-button')).toBeDisabled()
  await expect(page.locator('.buy-note')).toContainText('Ochre')
  await expect(page.locator('.buy-note')).toContainText('sold out')
})
