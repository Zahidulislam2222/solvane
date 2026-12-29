import { expect, test } from '@playwright/test'
import { card, openFromWall, watch } from './help'

/** Firefox and WebKit (the engine of Safari). 3D may or may not run in these test browsers; the shop must work either way. */
test('open, choose, compare, put in the cart, reach the checkout', async ({ page }) => {
  const seen = watch(page)
  await openFromWall(page, 'fulmar')
  await expect(page.locator('.stage-view')).toHaveAttribute('data-state', /drawn|no-webgl|timeout|draw|load/, { timeout: 20_000 })
  console.log('3D state:', await page.locator('.stage-view').getAttribute('data-state'))
  await page.getByRole('group', { name: 'Lens' }).locator('label').nth(1).click()
  await expect(page.locator('.buy-price strong')).toHaveText('$184.00')
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click()
  await expect(page.locator('.drawer .is-total dd')).toHaveText('$184.00')
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await expect(page.locator('.summary .is-total dd')).toHaveText('$211.55')
  await page.goBack()
  await page.goto('/fr')
  await expect(card(page, 'fulmar')).toBeVisible()
  expect(seen.problems.filter((p) => !/WebGL|GPU/i.test(p))).toEqual([])
})
