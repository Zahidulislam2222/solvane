import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import sharp from 'sharp'
import { card, totp, watch } from './help'

/** One shop, three people: a customer, someone from the staff and the owner. Every step is done in the browser, as they would do it.
    The tests build on each other. Payments go to a stand-in for Stripe, letters to a letter box on this computer. */
test.describe.configure({ mode: 'serial' })

const port = Number(process.env.PORT ?? '8788')
const people: Record<'customer' | 'staff' | 'owner', { context: BrowserContext; page: Page; seen: ReturnType<typeof watch> }> = {} as never
// Made up here, only for the database of this test.
const words = { customer: 'blue otter climbs slowly', staff: 'seven quiet lanterns', owner: 'granite moss and rain', later: 'paper boat in october' }
const CUSTOMER = 'carla.customer@example.com'
let order = { number: '', link: '' }

type Letter = { to: string[] | string; subject: string; text: string }
async function letters(to: string): Promise<Letter[]> {
  const all = (await (await fetch(`http://127.0.0.1:${port + 1000}`)).json()) as Letter[]
  return all.filter((l) => [l.to].flat().includes(to))
}
/** Letters leave right after what they are about, without waiting for the shop's timer. */
async function letterFor(to: string, subject: RegExp): Promise<Letter> {
  let found: Letter | undefined
  await expect.poll(async () => {
    found = (await letters(to)).filter((l) => subject.test(l.subject)).at(-1)
    return Boolean(found)
  }, { timeout: 15_000, message: `a letter to ${to} about ${subject}` }).toBe(true)
  return found!
}
const linkIn = (letter: Letter) => /http:\/\/localhost:\d+(\/\S+)/.exec(letter.text)![1]!
/** PICTURES=1 keeps a picture of each stop, to look at. */
const shot = async (page: Page, name: string) => { if (process.env.PICTURES) await page.screenshot({ path: `.local/journey/${name}.png`, fullPage: true }) }
async function go(page: Page, path: string) {
  // Pages with a secret behind the # differ only there, which alone would not load them again.
  await page.goto('about:blank')
  await page.goto(path)
  await page.waitForSelector('html[data-ready]')
}

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  for (const who of ['customer', 'staff', 'owner'] as const) {
    const context = await browser.newContext({ baseURL: `http://localhost:${port}`, acceptDownloads: true })
    const page = await context.newPage()
    people[who] = { context, page, seen: watch(page) }
  }
})
test.afterAll(async () => { for (const p of Object.values(people)) await p.context.close() })

test('the owner opens the link, chooses a password and sees the shop at a glance', async () => {
  const { page } = people.owner
  await go(page, readFileSync('.local/browser-test/owner-link.txt', 'utf8'))
  await page.getByLabel('New password', { exact: true }).fill('password123')
  await page.getByRole('button', { name: 'Save the password' }).click()
  await expect(page.getByText('one of the first passwords people try')).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill(words.owner)
  await page.getByRole('button', { name: 'Save the password' }).click()
  await page.getByRole('link', { name: 'Go to the team panel' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Hello Olive' })).toBeVisible()
  await expect(page.getByText('Sales in 30 days, before refunds')).toBeVisible()
  await shot(page, 'owner-1-today')
})

test('the owner invites someone, makes a code, changes a price and adds a product', async () => {
  const { page } = people.owner
  await page.getByRole('link', { name: 'Team', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Sam Staff')
  await page.getByLabel('Email address').fill('sam@example.com')
  await page.getByRole('button', { name: 'Invite', exact: true }).click()
  await expect(page.getByText('The link is on its way to Sam Staff')).toBeVisible()
  await expect(page.locator('tr', { hasText: 'Sam Staff' })).toContainText('Invited')

  // In this shop, only owners pay money back.
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel('Staff may cancel paid orders and pay money back').uncheck()
  await page.getByRole('button', { name: 'Save the settings' }).click()
  await expect(page.getByText('Saved. The shop follows it now.')).toBeVisible()

  await page.getByRole('link', { name: 'Offers and codes' }).click()
  await page.getByLabel('Code', { exact: true }).fill('welcome10')
  await page.getByRole('button', { name: 'Make the code' }).click()
  await expect(page.locator('tr', { hasText: 'WELCOME10' })).toContainText('10%')

  await page.getByRole('link', { name: 'Products and prices' }).click()
  await page.getByRole('link', { name: 'Brant' }).click()
  await page.getByLabel('Price in dollars, before tax').fill('119')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Saved. The shop shows it now.')).toBeVisible()

  await page.getByRole('link', { name: 'Products and prices' }).click()
  await page.getByRole('link', { name: 'Add a product' }).click()
  await page.getByRole('button', { name: 'Add it to the shop' }).click()
  await expect(page.getByText('Something is missing. Look at the marked fields.')).toBeVisible()
  await page.getByLabel('Price in dollars, before tax').fill('99.50')
  for (const [l, french] of [['en', false], ['fr', true]] as const) {
    await page.locator(`#own-name-${l}`).fill('Siskin')
    await page.locator(`#own-kind-${l}`).fill(french ? 'Lunettes de soleil carrées' : 'Square sunglasses')
    await page.locator(`#own-line-${l}`).fill(french ? 'Légères et simples.' : 'Light and simple.')
    await page.locator(`#own-about-${l}`).fill(french ? 'Une monture légère pour tous les jours.' : 'A light frame for every day.')
  }
  for (const [k, v] of Object.entries({ frameWidth: 142, lensWidth: 50, lensHeight: 42, bridge: 20, temple: 145 })) await page.locator(`#own-${k}`).fill(String(v))
  await page.locator('#c-en-0').fill('Amber')
  await page.locator('#c-fr-0').fill('Ambre')
  await page.locator('#c-stock-0').fill('3')
  const photo = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: '#d9a441' } }).jpeg().toBuffer()
  await page.locator('#c-photos-0').setInputFiles({ name: 'siskin.jpg', mimeType: 'image/jpeg', buffer: photo })
  await expect(page.getByRole('img', { name: 'Photo 1' })).toBeVisible({ timeout: 20_000 })
  await shot(page, 'owner-2-new-product')
  await page.getByRole('button', { name: 'Add it to the shop' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Products and prices' })).toBeVisible()
  await expect(page.locator('tr', { hasText: 'Siskin' })).toContainText('$99.50')
  await shot(page, 'owner-3-products')
})

test('a customer creates an account, confirms the address and buys with the code', async () => {
  const { page } = people.customer
  await go(page, '/en')
  await expect(card(page, 'brant')).toContainText('$119.00')
  const own = card(page, 'x-siskin')
  await own.scrollIntoViewIfNeeded()
  await expect.poll(() => own.locator('.frame img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true)
  // A photo with its own background stays inside its frame.
  const [frame, picture] = [(await own.locator('.frame').boundingBox())!, (await own.locator('.photo').boundingBox())!]
  expect(picture.y).toBeGreaterThan(frame.y)
  expect(picture.y + picture.height).toBeLessThan(frame.y + frame.height)
  if (process.env.PICTURES) await own.screenshot({ path: '.local/journey/customer-0-own-on-wall.png' })
  await card(page, 'x-siskin').locator('.frame').click()
  await expect(page.getByRole('heading', { name: 'Siskin' }).first()).toBeVisible()
  await shot(page, 'customer-1-own-product')
  await go(page, '/en/products/x-siskin')
  await expect(page.getByRole('heading', { level: 1, name: 'Siskin' })).toBeVisible()
  await page.getByRole('button', { name: /^Save for later/ }).click()
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click()
  await page.keyboard.press('Escape')

  await go(page, '/en/sign-up')
  await page.getByLabel('Name', { exact: true }).fill('Carla Customer')
  await page.getByLabel('Email address').fill(CUSTOMER)
  await page.getByLabel('Password', { exact: true }).fill(words.customer)
  await page.getByRole('button', { name: 'Create the account' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Hello Carla Customer' })).toBeVisible()
  await shot(page, 'customer-2-account')
  await go(page, linkIn(await letterFor(CUSTOMER, /confirm/i)))
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Your address is confirmed.')).toBeVisible()
  await go(page, '/en/account?part=saved')
  await expect(page.locator('.account-part')).toContainText('Siskin')

  await go(page, '/en')
  await card(page, 'brant').locator('.quick-add').click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Carla Customer')
  await page.getByRole('radio', { name: /^Delivery in Quebec/ }).check({ force: true })
  await page.locator('.summary .buy-button').click()
  await expect(page.getByText('Type the street and number.')).toBeVisible()
  await expect(page.getByLabel('Street and number')).toBeFocused()
  await page.getByLabel('Street and number').fill('12 rue des Pins')
  await page.getByLabel('City').fill('Montréal')
  await page.getByLabel('Postal code').fill('H2X 1Y4')
  await page.getByRole('button', { name: 'I have a discount code' }).click()
  await page.getByLabel('Discount code').fill('welcome10')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText('WELCOME10 is applied.')).toBeVisible()
  await shot(page, 'customer-3-checkout')
  const amount = /\$([\d.]+)/.exec((await page.locator('.summary .buy-button').textContent())!)![1]!
  await page.locator('.summary .buy-button').click()
  await page.waitForURL(/\/pay\//)
  await expect(page.locator('body')).toContainText(`${amount} CAD`)
  await page.getByRole('button', { name: 'Pay' }).click()
  await expect(page.locator('[data-order-state=paid]')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('main')).toContainText('12 rue des Pins')
  await expect(page.locator('main')).toContainText(`$${amount}`)
  await expect(page.locator('main')).toContainText('Discount code WELCOME10')
  order = { number: (await page.locator('.order-number').first().textContent())!.trim(), link: page.url().replace(/^https?:\/\/[^/]+/, '') }
  await shot(page, 'customer-4-paid')
  const letter = await letterFor(CUSTOMER, new RegExp(order.number))
  expect(letter.text).toContain('Siskin')
  expect(letter.text).toContain('nothing is shipped')
})

test('someone from the staff accepts the invitation, prepares and sends the order, and cannot open owner pages', async () => {
  const { page } = people.staff
  await go(page, linkIn(await letterFor('sam@example.com', /team|invit/i)))
  await page.getByLabel('New password', { exact: true }).fill(words.staff)
  await page.getByRole('button', { name: 'Save the password' }).click()
  await page.getByRole('link', { name: 'Go to the team panel' }).click()
  const todo = page.getByRole('link', { name: /1 order to prepare/ })
  await expect(todo).toBeVisible()
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0)
  await expect(page.getByText('Sales in 30 days, before refunds')).toHaveCount(0)
  await shot(page, 'staff-1-today')
  await todo.click()
  await page.getByRole('link', { name: order.number }).click()
  await expect(page.locator('address')).toContainText('12 rue des Pins')
  await page.getByLabel('Note for the team').fill('Gift, no invoice in the parcel')
  await page.getByRole('button', { name: 'Add the note' }).click()
  await expect(page.locator('.history').first()).toContainText('Gift, no invoice')
  // On a slow line, the next form is opened before the last step has ended. It must stay open, with what was typed.
  await page.route('**/prepare', async (route) => { await new Promise((done) => setTimeout(done, 1500)); await route.continue() })
  await page.getByRole('button', { name: 'Mark as prepared' }).click()
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  await page.getByLabel('Apartment or unit').fill('4B')
  await expect(page.getByRole('button', { name: 'Send the parcel' })).toBeEnabled()
  // Neither does a note close it.
  await page.getByLabel('Note for the team').fill('Bell is broken')
  await page.getByRole('button', { name: 'Add the note' }).click()
  await expect(page.locator('.history').first()).toContainText('Bell is broken')
  await expect(page.getByLabel('Apartment or unit')).toHaveValue('4B')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('address')).toContainText('12 rue des Pins, 4B')
  await page.unroute('**/prepare')
  await page.getByRole('button', { name: 'Send the parcel' }).click()
  await page.getByLabel('Tracking number').fill('TEST 123')
  await page.getByRole('button', { name: 'Save and tell the customer' }).click()
  await expect(page.locator('.team-head .tag')).toHaveText('Sent')
  await shot(page, 'staff-2-order')
  // On a slow line someone searches, or changes the list, before the first list is there. The last question counts.
  await page.route('**/api/team/orders?**', async (route) => { await new Promise((done) => setTimeout(done, 900)); await route.continue() })
  await go(page, '/staff/orders?list=cancelled')
  await page.getByRole('searchbox').fill(order.number)
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByRole('link', { name: order.number })).toBeVisible()
  await go(page, '/staff/orders?list=sent')
  await page.getByRole('link', { name: 'Cancelled' }).click()
  await expect(page.getByText('No orders here.')).toBeVisible()
  await page.waitForTimeout(1200)
  await expect(page.getByRole('link', { name: order.number })).toHaveCount(0)
  await page.unroute('**/api/team/orders?**')
  await go(page, '/staff/settings')
  await expect(page.getByText('Only an owner can do this.')).toBeVisible()
  await go(page, '/staff/stock?search=brant')
  await page.locator('tbody').getByRole('button', { name: /^Change/ }).first().click()
  await page.getByLabel('How many').fill('5')
  await page.getByRole('button', { name: /^Save: \d+ becomes \d+/ }).click()
  await expect(page.getByText(/: \d+ is now \d+\./)).toBeVisible()
  await shot(page, 'staff-3-stock')
  // Letters and ticks stay from the first moment. They do not wait for the address, which follows a little later.
  const low = page.getByLabel(/Only what runs low/)
  expect(await low.evaluate((box: HTMLInputElement) => { box.click(); return box.checked }), 'the tick, right after the click').toBe(true)
  await expect(page).toHaveURL(/low=1/)
  await low.uncheck()
  const search = page.locator('#stock-search')
  await search.fill('')
  expect(await search.evaluate((field: HTMLInputElement) => {
    const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    for (const letter of 'tern gold') { write.call(field, field.value + letter); field.dispatchEvent(new Event('input', { bubbles: true })) }
    return field.value
  }), 'every letter of quick typing').toBe('tern gold')
  await expect(page).toHaveURL(/search=tern\+gold$/)
  await expect(search).toHaveValue('tern gold')
  // The menu leads to the whole list again, also from here.
  await page.getByRole('link', { name: 'Stock', exact: true }).click()
  await expect(search).toHaveValue('')
  await expect(page).toHaveURL(/\/staff\/stock$/)
  await search.fill('brant')
  await expect(page).toHaveURL(/search=brant$/)
  await page.goBack()
  await expect(search).toHaveValue('tern gold')
  await page.goForward()
  await expect(search).toHaveValue('brant')
})

test('the customer follows the order, asks a question and gets the answer', async () => {
  const [{ page }, { page: staff }] = [people.customer, people.staff]
  expect((await letterFor(CUSTOMER, /on its way/i)).text).toContain('TEST 123')
  await go(page, order.link)
  await expect(page.locator('main')).toContainText('On its way')
  await expect(page.locator('main')).toContainText('TEST 123')
  // On a slow line, name and address arrive late. Sending must wait for them, not fail without a word.
  await page.route('**/api/account', async (route) => { await new Promise((done) => setTimeout(done, 1200)); await route.continue() })
  await page.getByRole('link', { name: 'Ask about this order' }).click()
  await expect(page.getByLabel('Order number')).toHaveValue(order.number)
  await page.getByLabel('Your message').fill('Will it fit in the letter box?')
  await page.getByRole('button', { name: 'Send the message' }).click()
  await expect(page.getByText('Your message arrived.')).toBeVisible()
  await page.unroute('**/api/account')
  await shot(page, 'customer-5-message')

  await go(staff, '/staff/messages')
  await staff.getByRole('link', { name: 'Carla Customer' }).click()
  await staff.getByRole('textbox', { name: /^Your answer/ }).fill('Yes, the box is small.')
  await staff.getByRole('button', { name: 'Send the answer' }).click()
  await expect(staff.locator('.talk')).toContainText('Yes, the box is small.')
  await shot(staff, 'staff-4-message')
  await go(page, '/en/account?part=messages')
  await page.getByRole('link', { name: 'Read' }).click()
  await expect(page.locator('main')).toContainText('Yes, the box is small.')
})

test('after delivery: a review and a return, answered by the staff, paid back by the owner', async () => {
  const [{ page }, { page: staff }, { page: owner }] = [people.customer, people.staff, people.owner]
  await go(staff, '/staff/orders?list=sent')
  await staff.getByRole('link', { name: order.number }).click()
  await staff.getByRole('button', { name: 'Mark as delivered' }).click()
  await expect(staff.locator('.team-head .tag')).toHaveText('Finished')

  await go(page, order.link)
  const review = page.locator('details', { hasText: 'Write a review: Brant' })
  await review.locator('summary').click()
  await review.getByRole('radio', { name: '4 stars' }).check({ force: true })
  await review.getByLabel('What should others know?').fill('Light, and they sit well.')
  await review.getByRole('button', { name: 'Send the review' }).click()
  await expect(review).toHaveCount(0)
  await page.getByText('Send something back', { exact: true }).click()
  await page.getByRole('combobox', { name: /How many: Siskin/ }).selectOption('1')
  await page.getByLabel('Why?').selectOption('size')
  await page.getByRole('button', { name: 'Ask for the return' }).click()
  await expect(page.getByText('You asked to send something back.')).toBeVisible()
  await shot(page, 'customer-6-return')

  await go(staff, '/staff/reviews')
  await staff.getByRole('button', { name: 'Show it' }).click()
  await expect(staff.getByText('On the product page')).toBeVisible()
  await go(staff, '/staff/returns')
  await staff.getByRole('link', { name: order.number }).click()
  await staff.getByLabel('Your answer to the customer').fill('Of course. Use the same box.')
  await staff.getByRole('button', { name: 'Accept the return' }).click()
  await staff.getByRole('button', { name: 'It arrived' }).click()
  await expect(staff.getByRole('heading', { name: 'Return: Arrived' })).toBeVisible()
  // The owner has not allowed the staff to pay money back.
  await expect(staff.getByRole('button', { name: /^Pay back/ })).toHaveCount(0)

  await go(owner, `/staff/orders?search=${order.number}`)
  await owner.getByRole('link', { name: order.number }).click()
  await owner.getByRole('button', { name: /^Pay back \$/ }).click()
  await owner.getByRole('button', { name: 'Pay it back' }).click()
  await expect(owner.getByText(/Refund \$[\d.]+: done \(return\), Olive Owner/)).toBeVisible()
  await shot(owner, 'owner-4-order')
  await go(page, order.link)
  await expect(page.locator('main')).toContainText('went back to your test card')
  await go(page, '/en/products/brant')
  await expect(page.getByText('Light, and they sit well.')).toBeVisible()
  await shot(page, 'customer-7-review')
})

test('the customer changes password and address, turns on two steps, and gets back in after forgetting', async () => {
  const { page } = people.customer
  await go(page, '/en/account?part=security')
  await page.locator('#password-now').fill('not my password')
  await page.locator('#password-next').fill(words.later)
  await page.getByRole('button', { name: 'Change the password' }).click()
  await expect(page.getByText('The password you have now is not right.')).toBeVisible()
  await page.locator('#password-now').fill(words.customer)
  await page.getByRole('button', { name: 'Change the password' }).click()
  await expect(page.getByText('Your password is changed.')).toBeVisible()
  await shot(page, 'customer-8-security')

  await page.locator('#two-password').fill(words.later)
  await page.getByRole('button', { name: 'Turn it on' }).click()
  const secret = (await page.locator('code.key').textContent())!
  await page.getByLabel('Code that the app shows now').fill(totp(secret))
  await page.getByRole('button', { name: 'Check the code' }).click()
  await expect(page.locator('.codes li').first()).toBeVisible()
  const recovery = (await page.locator('.codes li').first().textContent())!
  await page.getByRole('button', { name: 'I have saved them' }).click()

  const next = 'carla.new@example.com'
  await page.locator('#email-new').fill(next)
  await page.locator('#email-password').fill(words.later)
  await page.getByRole('button', { name: 'Change the address' }).click()
  await expect(page.getByText(`We sent a link to ${next}.`)).toBeVisible()
  await go(page, linkIn(await letterFor(next, /./)))
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('sign in with your new address')).toBeVisible()

  await go(page, '/en/account')
  // No connection: the page says that it did not work, and nobody believes to be signed out.
  await page.route('**/api/account/sign-out', (route) => route.abort())
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toBeVisible()
  await page.unroute('**/api/account/sign-out')
  // On a shared computer: press the button and leave the page in the same moment.
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Sign out')!.click()
    location.href = '/robots.txt'
  })
  await page.waitForURL('**/robots.txt')
  await expect.poll(async () => ((await (await page.request.get('/api/account')).json()) as { me: unknown }).me).toBeNull()
  await go(page, '/en/forgot')
  await page.getByLabel('Email address').fill(next)
  await page.getByRole('button', { name: 'Send me the link' }).click()
  await expect(page.getByText('If this address has an account, the link is on its way.')).toBeVisible()
  await go(page, linkIn(await letterFor(next, /password/i)))
  await page.getByLabel('New password', { exact: true }).fill(words.customer)
  await page.getByRole('button', { name: 'Save the password' }).click()
  await expect(page.getByText('Your new password is saved.')).toBeVisible()
  // The second step still counts after a new password.
  await page.getByRole('link', { name: 'Sign in now' }).click()
  await page.getByLabel('Email address').fill(next)
  await page.getByLabel('Password', { exact: true }).fill(words.customer)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Code from your authenticator app').fill(recovery)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Hello Carla Customer' })).toBeVisible()
})

test('a visitor buys on a phone in French without an account, and cancels', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: `http://localhost:${port}`, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await go(page, '/fr/products/merlin')
  await page.getByRole('button', { name: 'Ajouter au panier', exact: true }).click()
  await page.locator('.drawer .buy-button, .drawer .button').last().click()
  await page.waitForURL(/\/fr\/checkout/)
  await page.locator('#name').fill('Luc Visiteur')
  await page.locator('#email').fill('luc@example.com')
  await shot(page, 'visitor-1-checkout')
  await page.locator('.summary .buy-button').click()
  await page.waitForURL(/\/pay\//)
  await page.getByRole('button', { name: 'Pay' }).click()
  await expect(page.locator('[data-order-state=paid]')).toBeVisible({ timeout: 15_000 })
  await shot(page, 'visitor-2-paid')
  await page.getByRole('button', { name: 'Annuler la commande' }).click()
  await page.locator('dialog.sure button').last().click()
  await expect(page.locator('[data-order-state=cancelled]')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await context.close()
})

test('every page of the panel and the account works on a small phone and with a screen reader', async () => {
  test.setTimeout(180_000)
  const [{ page: owner }, { page }] = [people.owner, people.customer]
  await go(owner, `/staff/orders?search=${order.number}`)
  const id = /id=([\w-]+)/.exec((await owner.getByRole('link', { name: order.number }).getAttribute('href'))!)![1]!
  const panel = ['', '/orders', `/order?id=${id}`, '/returns', '/stock', '/messages', '/reviews', '/customers', '/products', '/product?id=brant', '/product?id=x-siskin', '/product?new=1', '/offers', '/reports', '/people', '/settings', '/activity', '/me']
  const account = ['en', 'fr'].flatMap((l) => ['orders', 'saved', 'messages', 'details', 'security', 'data'].map((p) => `/${l}/account?part=${p}`))
  const found: string[] = []
  for (const [who, paths] of [[owner, panel.map((p) => `/staff${p}`)], [page, [...account, order.link, order.link.replace('/en/', '/fr/')]]] as const) {
    for (const path of paths) {
      await go(who, path)
      await who.waitForLoadState('networkidle')
      const { violations } = await new AxeBuilder({ page: who }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
      found.push(...violations.map((v) => `${path} ${v.id}: ${v.nodes[0]!.target.join()}`))
      if (/undefined|NaN|\[object/.test(await who.locator('main').innerText())) found.push(`${path} shows a broken value`)
      await who.setViewportSize({ width: 320, height: 640 })
      const over = await who.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (over > 0) found.push(`${path} is ${over} px too wide on a phone`)
      // Tables that stack on a phone show every column and button.
      await who.locator('details').evaluateAll((all) => all.forEach((d) => { (d as HTMLDetailsElement).open = true }))
      const cut = await who.locator('.table').evaluateAll((all) => all.filter((t) => t.scrollWidth > t.clientWidth + 1).length)
      if (cut) found.push(`${path} has a table that is cut off on a phone`)
      if (process.env.PICTURES && /order\?|\/staff$|part=orders/.test(path)) await shot(who, `phone${path.replace(/\W+/g, '-').slice(0, 30)}`)
      await who.setViewportSize({ width: 1280, height: 720 })
    }
  }
  expect(found).toEqual([])
})

test('without an answer from the shop, the panel and the account say so and go on when it is back', async () => {
  const [{ page: owner }, { page }] = [people.owner, people.customer]
  for (const [who, path, text, button, title] of [
    [owner, '/staff', 'The shop did not answer.', 'Try again', 'Hello Olive'], [page, '/en/account', 'This did not work. Try again in a moment.', 'Try again', 'Hello Carla Customer'],
  ] as const) {
    await who.route('**/api/account', (route) => route.abort())
    await go(who, path)
    await expect(who.getByText(text)).toBeVisible()
    await who.unroute('**/api/account')
    await who.getByRole('button', { name: button }).click()
    await expect(who.getByRole('heading', { level: 1, name: title })).toBeVisible()
  }
  await owner.route('**/api/team/today', (route) => route.abort())
  await go(owner, '/staff')
  await expect(owner.getByRole('alert').getByText('No answer from the shop.')).toBeVisible()
  await owner.unroute('**/api/team/today')
})

test('a refund whose answer gets lost is not paid twice, and a guest is forgotten on request', async () => {
  const { page } = people.owner
  await go(page, `/staff/orders?search=${order.number}`)
  await page.getByRole('link', { name: order.number }).click()
  // The shop does it, but its answer never arrives.
  await page.route('**/refund', async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
  const pay = async () => {
    await page.getByRole('button', { name: 'Refund', exact: true }).first().click()
    await page.getByLabel('Amount in dollars').fill('3.21')
    await page.getByLabel('Reason (only the team sees it)').fill('late parcel')
    await page.locator('form.box').getByRole('button', { name: 'Refund', exact: true }).click()
    await page.getByRole('button', { name: 'Pay it back' }).click()
  }
  await pay()
  await expect(page.getByText('No answer from the shop. If you just changed something')).toBeVisible()
  await expect(page.getByText(/Refund \$3\.21/)).toHaveCount(1)
  await page.locator('form.box').getByRole('button', { name: 'Refund', exact: true }).click()
  await page.getByRole('button', { name: 'Pay it back' }).click()
  await expect(page.locator('form.box')).toHaveCount(0)
  await expect(page.getByText(/Refund \$3\.21/)).toHaveCount(1)

  await go(page, '/staff/customers')
  const forget = async (email: string) => {
    await page.getByLabel('Email address').fill(email)
    await page.getByRole('button', { name: 'Delete the data' }).click()
    await page.getByRole('button', { name: 'Delete it' }).click()
  }
  await forget('luc@example.com')
  await expect(page.getByText('Everything about luc@example.com is deleted.')).toBeVisible()
  await forget('luc@example.com')
  await expect(page.getByText('There is nothing about this address.')).toBeVisible()
})

test('two steps for the whole team: the codes stay until they are saved, then the panel is complete', async () => {
  const { page: owner } = people.owner
  // A page of its own: its clock is moved forward below.
  const staff = await people.staff.context.newPage()
  await staff.clock.install()
  const start = async (page: Page, password: string) => {
    await page.locator('#two-password').fill(password)
    await page.getByRole('button', { name: 'Turn it on' }).click()
    await page.getByLabel('Code that the app shows now').fill(totp((await page.locator('code.key').textContent())!))
    await page.getByRole('button', { name: 'Check the code' }).click()
    await expect(page.locator('.codes li')).toHaveCount(8)
  }
  const forAll = async (on: boolean) => {
    await go(owner, '/staff/settings')
    await owner.getByLabel('Everyone in the team needs two-step sign-in').setChecked(on)
    await owner.getByRole('button', { name: 'Save the settings' }).click()
    await expect(owner.getByText('Saved. The shop follows it now.')).toBeVisible()
  }
  await go(owner, '/staff/me')
  await start(owner, words.owner)
  await owner.getByRole('button', { name: 'I have saved them' }).click()
  await forAll(true)

  await go(staff, '/staff/orders')
  const locked = staff.getByRole('heading', { level: 1, name: 'One step before you go on' })
  await expect(locked).toBeVisible()
  await expect(staff.locator('#password-now')).toHaveCount(0)
  // Without a connection nobody believes to be signed out.
  await staff.route('**/api/account/sign-out', (route) => route.abort())
  await staff.getByRole('button', { name: 'Sign out' }).click()
  await expect(staff.getByRole('alert').filter({ hasText: 'No answer from the shop.' })).toBeVisible()
  await staff.unroute('**/api/account/sign-out')

  // The same person has the panel open in a second tab.
  const second = await people.staff.context.newPage()
  await second.clock.install()
  await go(second, '/staff/stock')
  await expect(second.getByRole('heading', { level: 1, name: 'One step before you go on' })).toBeVisible()
  await start(staff, words.staff)
  // Writing down eight codes takes longer than the minute after which the panel looks for news.
  for (let i = 0; i < 2; i++) {
    const news = staff.waitForResponse('**/api/team/today')
    await staff.clock.fastForward(61_000)
    await news
    await staff.waitForTimeout(500)
    await expect(staff.locator('.codes li')).toHaveCount(8)
  }
  await second.clock.fastForward(61_000)
  await expect(second.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible()
  await second.close()
  // Now everything that was refused before must arrive, also the products the owner added.
  const products = staff.waitForResponse((r) => r.url().endsWith('/api/team/shop') && r.status() === 200)
  await staff.getByRole('button', { name: 'I have saved them' }).click()
  await products
  await expect(staff.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible()

  // The owner takes the rule back while someone stands in front of the lock: the panel opens by itself.
  await go(owner, '/staff/people')
  const sam = owner.locator('tr', { hasText: 'Sam Staff' })
  await sam.getByRole('button', { name: 'Lost phone: two-step off' }).click()
  await expect(sam.locator('td').nth(3)).toHaveText('Off')
  await go(staff, '/staff/orders')
  if (await staff.getByRole('button', { name: 'Sign in', exact: true }).or(locked).first().waitFor().then(() => staff.getByRole('button', { name: 'Sign in', exact: true }).count())) {
    await staff.getByLabel('Email address').fill('sam@example.com')
    await staff.getByLabel('Password', { exact: true }).fill(words.staff)
    await staff.getByRole('button', { name: 'Sign in', exact: true }).click()
  }
  await expect(locked).toBeVisible()
  await forAll(false)
  await staff.clock.fastForward(61_000)
  await expect(staff.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible()
  await go(owner, '/staff/me')
  await owner.locator('#two-password').fill(words.owner)
  await owner.getByRole('button', { name: 'Turn it off' }).click()
  await expect(owner.getByRole('button', { name: 'Turn it on' })).toBeVisible()
  await staff.close()
})

test('the owner pauses the shop, reads the reports and the activity, and puts everything back', async () => {
  const [{ page: owner }, { page }] = [people.owner, people.customer]
  await go(owner, '/staff/settings')
  await owner.getByLabel('The shop takes orders').uncheck()
  await owner.getByLabel('What people read meanwhile (English)').fill('Back on Monday.')
  await owner.getByLabel('What people read meanwhile (French)').fill('De retour lundi.')
  await owner.getByRole('button', { name: 'Save the settings' }).click()
  await expect(owner.getByText('Saved. The shop follows it now.')).toBeVisible()
  await go(page, '/en')
  await expect(page.getByText('Back on Monday.')).toBeVisible()
  await owner.getByLabel('The shop takes orders').check()
  await owner.getByLabel('Staff may cancel paid orders and pay money back').check()
  await owner.getByRole('button', { name: 'Save the settings' }).click()
  await expect(owner.getByText('Saved. The shop follows it now.')).toBeVisible()
  await shot(owner, 'owner-5-settings')

  await owner.getByRole('link', { name: 'Reports' }).click()
  await expect(owner.locator('tr', { hasText: 'WELCOME10' })).toBeVisible()
  const [file] = await Promise.all([owner.waitForEvent('download'), owner.getByRole('link', { name: /^Download all orders/ }).click()])
  const text = readFileSync(await file.path(), 'utf8')
  expect(text).toContain(order.number)
  expect(text).not.toContain('Carla')
  await shot(owner, 'owner-6-reports')
  await owner.getByRole('link', { name: 'Activity' }).click()
  await expect(owner.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible()
  await expect(owner.locator('tbody')).toContainText('Sam Staff')
  expect(await owner.locator('tbody').innerText(), 'internal numbers').not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
  await shot(owner, 'owner-7-activity')
  await owner.getByRole('link', { name: 'Customers' }).click()
  await owner.getByRole('link', { name: 'Carla Customer' }).click()
  await expect(owner.getByRole('heading', { level: 1, name: 'Carla Customer' })).toBeVisible()
  await shot(owner, 'owner-8-customer')

  await go(owner, '/staff/product?id=brant')
  await owner.getByLabel('Price in dollars, before tax').fill('129')
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(owner.getByText('Saved. The shop shows it now.')).toBeVisible()
  await go(owner, '/staff/product?id=x-siskin')
  await owner.getByRole('checkbox', { name: 'Hangs on the wall' }).uncheck()
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(owner.getByText('Saved. The shop shows it now.')).toBeVisible()

  await owner.getByRole('link', { name: 'Team', exact: true }).click()
  const sam = owner.locator('tr', { hasText: 'Sam Staff' })
  await sam.getByRole('button', { name: 'Switch off' }).click()
  await owner.locator('dialog.sure').getByRole('button', { name: 'Switch off' }).click()
  await expect(sam.getByRole('button', { name: 'Switch on' })).toBeVisible()
  await go(people.staff.page, '/staff/orders')
  await expect(people.staff.page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
})

test('the customer deletes the account, and nothing went wrong quietly on the way', async () => {
  const { page } = people.customer
  await go(page, '/en/account?part=data')
  await page.getByLabel('Your password now').fill(words.customer)
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await page.locator('dialog.sure').getByRole('button', { name: 'Delete my account' }).click()
  await expect(page.getByText('Your account is deleted.')).toBeVisible()
  for (const [who, { seen }] of Object.entries(people)) {
    // Refused requests belong to the journey (a wrong password, an owner page). So do the lost answers that a test made on purpose. Everything else is a fault.
    expect(seen.problems.filter((p) => !/status of 4\d\d|net::ERR_FAILED/.test(p)), who).toEqual([])
    // Only the stand-in for the payment page is another address, and it is on this computer too.
    expect(seen.outside, who).toEqual([])
  }
})
