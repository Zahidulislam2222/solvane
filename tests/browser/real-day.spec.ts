import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { payAtStripe } from './real-stripe'

/** A day in the shop on a site that is really online: Cloudflare, its database, and Stripe in TEST mode. No email service there.
    SITE=<test address> REAL_STRIPE=1 PEOPLE=.local/test-people.json npx playwright test --project=real-payment real-day
    The file holds { ownerLink, owner, staff, customer }, each person with name, email and password. It is private and never in Git. */
test.describe.configure({ mode: 'serial' })
type Person = { name: string; email: string; password: string }
type People = { ownerLink?: string; owner: Person; staff: Person; customer: Person }
const file = process.env.PEOPLE
test.skip(!file || !process.env.SITE, 'needs PEOPLE and SITE')
// It leaves orders and people behind, so never in the live shop.
if (file && process.env.SITE && !/-test\./.test(new URL(process.env.SITE).hostname)) throw new Error('Only for the test site')
const people = (file ? JSON.parse(readFileSync(file, 'utf8')) : null) as People
const numbers: string[] = []
const pages = {} as Record<'owner' | 'staff' | 'customer', Page>

async function go(page: Page, path: string) {
  await page.goto('about:blank')
  await page.goto(path)
  await page.waitForSelector('html[data-ready]')
}
async function choosePassword(page: Page, link: string, password: string) {
  await go(page, link)
  await page.getByLabel('New password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Save the password' }).click()
  await page.getByRole('link', { name: 'Go to the team panel' }).click()
}
async function signIn(page: Page, path: string, person: Person) {
  await go(page, path)
  await page.getByLabel('Email address').fill(person.email)
  await page.getByLabel('Password', { exact: true }).fill(person.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}
async function buy(page: Page, product: string) {
  await go(page, `/en/products/${product}`)
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await expect(page.locator('#name')).toHaveValue(people.customer.name)
  await page.locator('.summary .buy-button').click()
  await payAtStripe(page)
  numbers.push((await page.locator('.order-number').first().textContent())!.trim())
  return page.url()
}

test.beforeAll(async ({ browser }) => {
  for (const who of ['owner', 'staff', 'customer'] as const) pages[who] = await (await browser.newContext({ baseURL: process.env.SITE })).newPage()
  for (const p of Object.values(pages)) p.setDefaultTimeout(30_000)
})
test.afterAll(async () => { for (const p of Object.values(pages)) await p.context().close() })

test('the owner gets in with the link and hands an invitation to the staff', async () => {
  const { owner, staff } = pages
  if (people.ownerLink) {
    await choosePassword(owner, people.ownerLink, people.owner.password)
    // The link works once, so the next run signs in with the password.
    writeFileSync(file!, JSON.stringify({ ...people, ownerLink: undefined }, null, 2))
  } else await signIn(owner, '/staff', people.owner)
  await expect(owner.getByText('Sales in 30 days, before refunds')).toBeVisible()
  await go(owner, '/staff/people')
  await expect(owner.locator('tr', { hasText: people.owner.email })).toBeVisible()
  if (await owner.locator('tr', { hasText: people.staff.email }).count() === 0) {
    await owner.getByLabel('Name', { exact: true }).fill(people.staff.name)
    await owner.getByLabel('Email address').fill(people.staff.email)
    await owner.getByRole('button', { name: 'Invite', exact: true }).click()
    await choosePassword(staff, (await owner.locator('.link-once').textContent())!.trim(), people.staff.password)
  } else await signIn(staff, '/staff', people.staff)
  await expect(staff.getByRole('link', { name: /^Orders/ })).toBeVisible()
  await expect(staff.getByRole('link', { name: 'Settings' })).toHaveCount(0)
})

test('a customer with an account pays at Stripe; the staff sends it and pays a part back', async () => {
  test.setTimeout(240_000)
  const { customer, staff } = pages
  await go(customer, '/en/sign-up')
  await customer.getByLabel('Name', { exact: true }).fill(people.customer.name)
  await customer.getByLabel('Email address').fill(people.customer.email)
  await customer.getByLabel('Password', { exact: true }).fill(people.customer.password)
  await customer.getByRole('button', { name: 'Create the account' }).click()
  await expect(customer.getByRole('heading', { level: 1, name: `Hello ${people.customer.name}` }).or(customer.locator('form [role=alert]').first())).toBeVisible()
  if (await customer.getByRole('heading', { level: 1, name: /^Hello/ }).count() === 0) await signIn(customer, '/en/sign-in', people.customer)
  await expect(customer.getByRole('heading', { level: 1, name: `Hello ${people.customer.name}` })).toBeVisible()
  const order = await buy(customer, 'merlin')

  await go(staff, `/staff/orders?search=${numbers[0]}`)
  await staff.getByRole('link', { name: numbers[0] }).click()
  await staff.getByRole('button', { name: 'Mark as ready for pickup' }).click()
  await staff.getByRole('button', { name: 'Refund a part' }).click()
  await staff.getByLabel('Amount in dollars').fill('5')
  await staff.getByLabel('Reason (only the team sees it)').fill('scratched case')
  await staff.locator('form.box').getByRole('button', { name: 'Refund', exact: true }).click()
  await staff.getByRole('button', { name: 'Pay it back' }).click()
  await expect(staff.getByText(/Refund \$5\.00: done/)).toBeVisible({ timeout: 30_000 })
  await go(customer, order)
  await expect(customer.locator('main')).toContainText('$5.00')
})

test('the customer cancels a second order: money and stock come back', async () => {
  test.setTimeout(240_000)
  const { customer, owner } = pages
  const left = async () => (await (await customer.request.get(`/api/shop?${Date.now()}`)).json()).stock as Record<string, number>
  const before = JSON.stringify(await left())
  await buy(customer, 'wren')
  await customer.getByRole('button', { name: 'Cancel the order' }).click()
  await customer.locator('dialog.sure button').last().click()
  await expect(customer.locator('[data-order-state=cancelled]')).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => JSON.stringify(await left()), { timeout: 60_000 }).toBe(before)
  await go(owner, `/staff/orders?search=${numbers[1]}`)
  await owner.getByRole('link', { name: numbers[1] }).click()
  await expect(owner.getByText(/Refund \$[\d.]+: done/)).toBeVisible()
})

test('what customers may not open stays closed, also on the real site', async () => {
  for (const path of ['orders', 'people', 'reports', 'customers', 'rules']) {
    expect((await pages.customer.request.get(`/api/team/${path}`)).status(), path).toBe(401)
  }
  for (const path of ['people', 'reports', 'rules']) expect((await pages.staff.request.get(`/api/team/${path}`)).status(), path).toBe(403)
  const cookie = (await pages.customer.context().cookies()).find((c) => c.name === '__Host-solvane')
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' })
})
