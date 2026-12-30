import { expect, type Page } from '@playwright/test'

/** Pays on Stripe's own page in TEST mode with Stripe's published test card, and waits until the shop knows it.
    `declinedFirst`: the bank says no to the first card, as it can happen to anyone. */
export async function payAtStripe(page: Page, { declinedFirst = false } = {}) {
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000, waitUntil: 'commit' })
  // With several windows open, a page in the background does not take what is typed.
  await page.bringToFront()
  // Stripe draws its form in a frame of its own.
  const form = page.frameLocator('iframe[src*="elements-inner"]:visible').first()
  const type = async (name: string, text: string) => {
    const field = form.locator(`input[name=${name}]`)
    await field.click({ timeout: 60_000 })
    await field.pressSequentially(text, { timeout: 30_000 })
  }
  await type('number', declinedFirst ? '4000000000000002' : '4242424242424242')
  await type('expiry', '1234')
  await type('cvc', '123')
  await type('email', 'test@example.com')
  await type('name', 'Test Person')
  await form.getByTestId('payment-form-submit-button').click()
  if (declinedFirst) {
    await expect(form.getByText(/declined|refusée/i).first()).toBeVisible({ timeout: 60_000 })
    const number = form.locator('input[name=number]')
    await number.click()
    await number.press('ControlOrMeta+a')
    await number.pressSequentially('4242424242424242')
    await form.getByTestId('payment-form-submit-button').click()
  }
  await page.waitForURL(/\/(en|fr)\/order#id=/, { timeout: 60_000 })
  await expect(page.locator('[data-order-state=paid]')).toBeVisible({ timeout: 60_000 })
}
