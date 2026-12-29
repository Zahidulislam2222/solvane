import { expect, test, type Page } from '@playwright/test'
import { fillWho } from './help'

/** The real Stripe payment page in TEST mode with Stripe's published test card. Runs only with REAL_STRIPE=1. */
async function toStripe(page: Page) {
  await page.goto('/en/products/fulmar?lens=fulmar-lens-dawn&frame=fulmar-frame-pine&strap=fulmar-strap-ink')
  await page.waitForSelector('html[data-ready]')
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await fillWho(page)
  await page.getByRole('radio', { name: /^Delivery in Quebec/ }).check({ force: true })
  await page.getByLabel('Street and number').fill('12 rue des Pins')
  await page.getByLabel('City').fill('Montréal')
  await page.getByLabel('Postal code').fill('H2X 1Y4')
  const total = page.locator('.summary .is-total dd')
  // 169 + 25 + 10 = 204.00, delivery 7.00, GST 10.55, QST 21.05
  await expect(total).toHaveText('$242.60')
  await page.locator('.summary .buy-button').click()
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000, waitUntil: 'commit' })
}

test('pay with the test card and see the order as paid', async ({ page }) => {
  test.setTimeout(150_000)
  await toStripe(page)
  await expect(page.getByText('242.60').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('BDT')).toHaveCount(0)
  // Stripe draws its form in a frame of its own.
  const form = page.frameLocator('iframe[src*="elements-inner"]:visible').first()
  await form.locator('input[name=number]').fill('4242424242424242', { timeout: 60_000 })
  await form.locator('input[name=expiry]').fill('12 / 34')
  await form.locator('input[name=cvc]').fill('123')
  await form.locator('input[name=email]').fill('test@example.com')
  await form.locator('input[name=name]').fill('Test Person')
  await form.getByTestId('payment-form-submit-button').click()
  await page.waitForURL(/\/en\/order#id=/, { timeout: 60_000 })
  await expect(page.locator('[data-order-state=paid]')).toBeVisible({ timeout: 60_000 })
  for (const text of ['$242.60', 'Dawn', 'Pine', 'Ink', 'H2X']) await expect(page.locator('main')).toContainText(text)
  await expect(page.locator('.cart-button b')).toHaveText('0')
  await page.screenshot({ path: '.local/paid.png', fullPage: true })
})

test('come back without paying, change the cart: the old order ends and the parts are free again', async ({ page, request }) => {
  test.setTimeout(120_000)
  const left = async () => (await (await request.get(`/api/shop?${Date.now()}`)).json()).stock['fulmar-frame-pine'] as number
  const before = await left()
  await toStripe(page)
  await page.goBack()
  await page.goto('/en/checkout#back')
  await expect(page.getByText('You came back without paying.')).toBeVisible()
  await expect(page.locator('.cart-button b')).toHaveText('1')
  await page.getByRole('radio', { name: /^Pickup/ }).check({ force: true })
  await page.locator('.summary .buy-button').click()
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000, waitUntil: 'commit' })
  // One order holds the part, not two.
  expect(await left()).toBe(before >= 10 ? before : before - 1)
})
