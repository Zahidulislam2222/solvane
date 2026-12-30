import { expect, test } from '@playwright/test'
import { card, fillWho, watch } from './help'

/** What the shop answers about an order nobody has touched yet. */
const plain = { code: null, codeDiscount: 0, name: null, address: null, sent: null, carrier: null, tracking: null, refunds: [], returns: [], canCancel: false, returnUntil: null, reviewed: null, account: 'none' }
const total = (page: import('@playwright/test').Page) => page.locator('.summary .is-total dd')

test('cart: the Worker counts the offer; the cart survives a reload (A19, A20)', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await card(page, 'brant').locator('.quick-add').click()
  await page.keyboard.press('Escape')
  await card(page, 'wren').locator('.quick-add').click()
  const drawer = page.locator('.drawer')
  // 129.00 + 139.00 = 268.00, two for 239.00
  await expect(drawer.locator('.sums')).toContainText('$268.00')
  await expect(drawer.locator('.sums')).toContainText('−$29.00')
  await expect(drawer.locator('.is-total dd')).toHaveText('$239.00')
  await page.reload()
  await page.waitForSelector('html[data-ready]')
  await expect(page.locator('.cart-button b')).toHaveText('2')
  await page.locator('.cart-button').click()
  await drawer.getByRole('button', { name: /^One more: Brant/ }).click()
  await expect(drawer.locator('.is-total dd')).toHaveText('$368.00')
  await drawer.getByRole('button', { name: /^Remove Brant/ }).click()
  await expect(drawer.locator('.lines li')).toHaveCount(1)
  await expect(drawer.locator('.is-total dd')).toHaveText('$139.00')
})

test('changing the cart while an answer is arriving never breaks the page', async ({ page }) => {
  const seen = watch(page)
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await card(page, 'brant').locator('.quick-add').click()
  const drawer = page.locator('.drawer')
  const more = drawer.getByRole('button', { name: /^One more: Brant/ })
  for (const wait of [185, 200, 215, 230, 250, 270, 300]) { await more.click(); await page.waitForTimeout(wait) }
  await expect(drawer.locator('output')).toHaveText('8')
  // 4 pairs of two for 239.00
  await expect(drawer.locator('.is-total dd')).toHaveText('$956.00')
  // An answer that is cut off, and one that is not an answer.
  await page.route('**/api/quote', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"lines":[' }))
  await drawer.getByRole('button', { name: /^One less: Brant/ }).click()
  await expect(drawer.getByText('The total could not be calculated.')).toBeVisible()
  await page.unroute('**/api/quote')
  await drawer.getByRole('button', { name: 'Try again' }).click()
  await expect(drawer.locator('.is-total dd')).toHaveText('$846.00')
  expect(seen.problems).toEqual([])
})

test('checkout: pickup, delivery by postal area, refusal outside, tax to the cent (A19)', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await card(page, 'brant').locator('.quick-add').click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible()
  // 129.00, GST 6.45, QST 12.87
  await expect(total(page)).toHaveText('$148.32')
  await page.getByRole('radio', { name: /^Delivery in Quebec/ }).check({ force: true })
  await page.getByLabel('Postal code').fill('M5V 2T6')
  await expect(page.getByText('We only deliver in Quebec')).toBeVisible()
  await page.getByLabel('Postal code').fill('h2x1y4')
  // 129.00 + 7.00 = 136.00, GST 6.80, QST 13.57
  await expect(total(page)).toHaveText('$156.37')
  await page.getByLabel('Postal code').fill('G1R 4P5')
  // 129.00 + 16.00 = 145.00, GST 7.25, QST 14.46
  await expect(total(page)).toHaveText('$166.71')
  await expect(page.getByText('This is a test payment.')).toBeVisible()
})

test('checkout sends no price, uses one attempt for the same cart, and explains failures', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await card(page, 'merlin').locator('.quick-add').click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await expect(total(page)).toContainText('$')
  const bodies: Record<string, unknown>[] = []
  let answer: object = { status: 504, json: { error: 'payment-unknown' } }
  await page.route('**/api/checkout', async (r) => { bodies.push(r.request().postDataJSON()); await r.fulfill(answer) })
  await fillWho(page)
  const pay = page.locator('.summary .buy-button')
  await pay.click()
  await expect(page.getByText('Your order is kept')).toBeVisible()
  await pay.click()
  await expect.poll(() => bodies.length).toBe(2)
  expect(bodies[0]!.attempt).toBe(bodies[1]!.attempt)
  expect(Object.keys(bodies[0]!).sort()).toEqual(['attempt', 'code', 'contact', 'language', 'lines', 'mode', 'postal', 'seen'])
  expect(Object.keys((bodies[0]!.lines as object[])[0]!).sort()).toEqual(['product', 'qty', 'skus'])
  answer = { status: 409, json: { error: 'sold-out', skus: ['merlin-ink'] } }
  await pay.click()
  await expect(page.getByText('Someone was faster.')).toBeVisible()
  await expect(page.locator('.cart-button b')).toHaveText('1')
})

test('the real Worker refuses changed prices, unknown parts and foreign pages (A9, A26)', async ({ page, request, baseURL }) => {
  await page.goto('/en')
  const quote = (data: unknown, headers: Record<string, string> = { origin: baseURL! }) => request.post('/api/quote', { data, headers })
  const line = { product: 'fulmar', skus: ['fulmar-lens-ember', 'fulmar-frame-chalk', 'fulmar-strap-ink'], qty: 1 }
  const good = await quote({ lines: [line], mode: 'pickup', postal: null })
  expect((await good.json()).subtotal).toBe(16900)
  for (const bad of [
    { ...line, price: 1 }, { ...line, skus: ['fulmar-lens-ember'] }, { ...line, skus: ['fulmar-lens-ember', 'fulmar-lens-ember', 'fulmar-strap-ink'] },
    { ...line, skus: ['fulmar-lens-ember', 'fulmar-frame-none', 'fulmar-strap-ink'] }, { ...line, qty: -1 }, { ...line, qty: 1.5 },
  ]) expect((await quote({ lines: [bad], mode: 'pickup', postal: null })).status()).toBeGreaterThanOrEqual(400)
  expect((await quote({ lines: [line], mode: 'pickup', postal: null }, { origin: 'https://example.com' })).status()).toBe(403)
  // The panel's page holds no data. Everything in it comes from here, and only for the team.
  for (const path of ['today', 'orders', 'customers', 'rules', 'reports/orders.csv']) expect((await request.get(`/api/team/${path}`)).status(), path).toBe(401)
  expect((await request.get(`/api/orders/${crypto.randomUUID()}`)).status()).toBe(404)
})

test('the order page needs its link, and shows items, total and mode in both languages (A12, A21)', async ({ page }) => {
  await page.goto('/en/order')
  await expect(page.getByText('There is no order at this address.')).toBeVisible()
  let state = 'waiting'
  await page.route('**/api/orders/**', (r) => {
    expect(r.request().headers().authorization).toBe('Bearer secret')
    expect(r.request().url()).not.toContain('secret')
    return r.fulfill({ json: {
      ...plain, number: 'S-1234', state, created: Date.now(), mode: 'delivery', area: 'H2X', language: 'en', email: null, subtotal: 16900, discount: 0, delivery: 700,
      taxes: [{ id: 'gst', amount: 880 }, { id: 'qst', amount: 1756 }], total: 20236, deleted: Date.now() + 30 * 86_400_000,
      lines: [{ line: 0, product: 'fulmar', skus: ['fulmar-lens-ember', 'fulmar-frame-chalk', 'fulmar-strap-ink'], qty: 1, unit: 16900, canReturn: 0 }],
    } })
  })
  await page.goto('/en/order#id=1&key=secret')
  await expect(page.getByText('Waiting for the payment')).toBeVisible()
  state = 'paid'
  await expect(page.getByText('Paid with a test card')).toBeVisible({ timeout: 10_000 })
  for (const text of ['S-1234', 'Ember', 'Chalk', 'Ink', '$202.36', 'H2X']) await expect(page.locator('main')).toContainText(text)
  await page.locator('.top-tools a[hreflang]').click()
  await expect(page).toHaveURL(/\/fr\/order#id=1&key=secret$/)
  await expect(page.getByText('202,36')).toBeVisible()
})

test('size view: width first, then a comparison with an own pair (A22)', async ({ page }) => {
  await page.goto('/en/products/brant')
  await page.waitForSelector('html[data-ready]')
  await expect(page.locator('.size-main strong')).toHaveText('144')
  const own = page.getByLabel('Width of your pair in millimetres')
  await own.fill('138')
  await expect(page.getByText('6 mm wider than yours.')).toBeVisible()
  await own.fill('143,5')
  await expect(page.getByText('The same width as yours, within 2 mm.')).toBeVisible()
  await own.fill('500')
  await expect(page.getByText('Type a number between 90 and 220.')).toBeVisible()
})

test('guide: four answers give reasons; the AI part can be stopped and fails kindly (A24)', async ({ page }) => {
  await page.goto('/en/guide')
  await page.waitForSelector('html[data-ready]')
  await page.getByRole('radio', { name: 'Snow', exact: true }).check({ force: true })
  await page.getByRole('radio', { name: 'Flat light, fog or snowfall' }).check({ force: true })
  await page.getByRole('button', { name: 'Show what fits' }).click()
  await expect(page.locator('.results li')).toHaveCount(2)
  await expect(page.locator('.results li').first()).toContainText('Because:')
  await expect(page.locator('.near li')).toHaveCount(0)
  // No product has this width: near ones are shown, but not called a fit.
  await page.getByRole('radio', { name: 'In between' }).check({ force: true })
  await page.getByRole('button', { name: 'Show what fits' }).click()
  await expect(page.getByText('Nothing on the wall fits all four answers.')).toBeVisible()
  await expect(page.locator('.near li')).toHaveCount(2)
  await expect(page.locator('.near')).toContainText('174 mm wide')
  // This server has no AI key, so there is no box. With a key that fails, the page says so.
  await expect(page.getByLabel('Your question')).toHaveCount(0)
  await page.route('**/api/shop', async (r) => { const a = await r.fetch(); await r.fulfill({ json: { ...(await a.json()), guide: true } }) })
  await page.reload()
  await page.getByLabel('Your question').fill('Which goggles work in fog?')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await expect(page.getByText('The AI guide is not available right now.')).toBeVisible()
  await page.route('**/api/guide', (r) => new Promise((done) => setTimeout(() => { r.fulfill({ json: { answer: '<img src=x onerror=alert(1)> Merlin.', products: ['merlin'], person: true } }).then(done, done) }, 700)))
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await expect(page.locator('.turn')).toContainText('<img src=x')
  await expect(page.locator('.turn img[src=x]')).toHaveCount(0)
})

test('a try that was paid already leads to its order, and a changed cart is kept', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await card(page, 'merlin').locator('.quick-add').click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await page.route('**/api/checkout', (r) => r.fulfill({ status: 409, json: { error: 'attempt-paid', order: { id: 'o1', key: 'k1' } } }))
  const order = (skus: string[]) => ({ ...plain, number: 'S-1', state: 'paid', created: Date.now(), mode: 'pickup', area: null, language: 'en', email: null, subtotal: 14500, discount: 0,
    delivery: 0, taxes: [], total: 14500, deleted: Date.now() + 1e9, lines: [{ line: 0, product: 'merlin', skus, qty: 1, unit: 14500, canReturn: 0 }] })
  await page.route('**/api/orders/o1', (r) => r.fulfill({ json: order(['merlin-ink']) }))
  await fillWho(page)
  await page.locator('.summary .buy-button').click()
  await expect(page.getByText('Paid with a test card')).toBeVisible()
  await expect(page).toHaveURL(/order#id=o1&key=k1$/)
  await expect(page.locator('.cart-button b')).toHaveText('0')
})

test('back from the payment page the button works again (page kept by the browser)', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await card(page, 'merlin').locator('.quick-add').click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await fillWho(page)
  const pay = page.locator('.summary .buy-button')
  await expect(pay).toBeEnabled()
  await page.route('**/api/checkout', () => { /* the visitor has left for the payment page */ })
  await pay.click()
  await expect(pay).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect(pay).toBeEnabled()
})

test('a slow total is never shown as the price to pay', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await card(page, 'brant').locator('.quick-add').click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  const pay = page.locator('.summary .buy-button')
  await expect(pay).toHaveText('Pay $148.32 with a test card')
  await page.route('**/api/quote', async (r) => { await new Promise((done) => setTimeout(done, 1200)); await r.continue() })
  await page.getByRole('radio', { name: /^Delivery in Quebec/ }).check({ force: true })
  await expect(pay).toHaveText('Go to the test payment')
  await page.getByLabel('Postal code').fill('H2X 1Y4')
  await expect(pay).toBeDisabled()
  await expect(pay).toHaveText('Pay $156.37 with a test card', { timeout: 10_000 })
})

test('the return form offers only what is not back yet, and is gone when nothing is left', async ({ page }) => {
  const skus = [['brant-ink'], ['tern-gold']]
  let can = [1, 0]
  await page.route('**/api/orders/**', (r) => r.fulfill({ json: {
    ...plain, number: 'SV-BACK2222', state: 'closed', created: Date.now(), mode: 'pickup', area: null, language: 'en', email: null, subtotal: 55600, discount: 0, delivery: 0, taxes: [], total: 55600,
    deleted: Date.now() + 1e9, returnUntil: Date.now() + 1e8, returns: [{ state: 'received', answer: 'Fine', created: Date.now() }],
    lines: ['brant', 'tern'].map((product, i) => ({ line: i + 1, product, skus: skus[i], qty: 2, unit: 13900, canReturn: can[i] })) } }))
  await page.goto('/en/order#id=o1&key=k1')
  await page.getByText('Send something back', { exact: true }).click()
  await expect(page.getByRole('combobox', { name: /^How many: / })).toHaveCount(1)
  await expect(page.getByRole('combobox', { name: /^How many: Brant/ }).locator('option')).toHaveText(['0', '1'])
  can = [0, 0]
  await page.reload()
  await expect(page.getByText('Your return arrived.')).toBeVisible()
  await expect(page.getByText('Send something back', { exact: true })).toHaveCount(0)
})
