import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Page } from '@playwright/test'
import sharp from 'sharp'
import { NAMES } from '../../content/names'
import { card, totp, watch } from './help'
import { payAtStripe } from './real-stripe'

/** Every role and every section on a site that is really online: Cloudflare, its database, Stripe in TEST mode, no email service.
    SITE=<test address> REAL_STRIPE=1 PEOPLE=.local/test-people.json npx playwright test --project=real-payment real-walk
    The steps build on each other. What they need from each other is kept in .local/walk, so one step can be repeated with --grep.
    FRESH=1 starts over with new people. */
test.describe.configure({ mode: 'serial' })
const { PEOPLE, SITE } = process.env
test.skip(!PEOPLE || !SITE, 'needs PEOPLE and SITE')
// It changes prices and leaves orders behind, so never in the live shop.
if (PEOPLE && SITE && !/-test\./.test(new URL(SITE).hostname)) throw new Error('Only for the test site')
test.setTimeout(360_000)

type Who = 'owner' | 'staff' | 'customer' | 'visitor'
type State = {
  tag: string; owner: { email: string; password: string }; staff: { name: string; email: string; password: string }; customer: { name: string; email: string; password: string }
  secrets: Partial<Record<Who, string>>; usedSteps: Partial<Record<Who, number>>; order: { number: string; link: string }; pickup: { number: string; link: string }; guest: { number: string; link: string }
}
const folder = '.local/walk'
const file = `${folder}/state.json`
let state: State
const save = () => writeFileSync(file, JSON.stringify(state, null, 2))
const phrase = () => `walk ${crypto.randomUUID().slice(0, 18)}`
function start(): State {
  mkdirSync(folder, { recursive: true })
  if (existsSync(file) && !process.env.FRESH) return JSON.parse(readFileSync(file, 'utf8')) as State
  const tag = Date.now().toString(36).slice(-5)
  return {
    tag, owner: (JSON.parse(readFileSync(PEOPLE!, 'utf8')) as { owner: State['owner'] }).owner,
    staff: { name: `Wanda ${tag}`, email: `staff-${tag}@example.com`, password: phrase() }, customer: { name: `Cleo ${tag}`, email: `cleo-${tag}@example.com`, password: phrase() },
    secrets: {}, usedSteps: {}, order: { number: '', link: '' }, pickup: { number: '', link: '' }, guest: { number: '', link: '' },
  }
}
const pages = {} as Record<Who, Page>
const seen = {} as Record<Who, ReturnType<typeof watch>>
const code = () => `WALK-${state.tag}`.toUpperCase()
const own = () => `x-siskin-${state.tag}`
const jar = (who: Who) => `${folder}/${who}.json`

async function open(browser: Browser, who: Who, options: object = {}) {
  const context = await browser.newContext({ baseURL: SITE, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...(existsSync(jar(who)) && !process.env.FRESH && { storageState: jar(who) }), ...options })
  const page = await context.newPage()
  page.setDefaultTimeout(25_000)
  return page
}
async function go(page: Page, path: string) {
  await page.goto('about:blank')
  await page.goto(path)
  await page.waitForSelector('html[data-ready]')
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${folder}/${name}.png`, fullPage: true })
/** A code from the app counts once, so the next one may have to be waited for. */
async function freshCode(who: Who) {
  let step = Math.floor(Date.now() / 30_000)
  if (step <= (state.usedSteps[who] ?? 0)) {
    step = state.usedSteps[who]! + 1
    await new Promise((done) => setTimeout(done, step * 30_000 - Date.now() + 500))
  }
  state.usedSteps[who] = step
  save()
  return totp(state.secrets[who]!)
}
/** The shop allows 30 sign-in actions a minute from one connection. Nobody types that fast; this file does. */
const breathe = (page: Page) => page.waitForTimeout(61_000)
async function signIn(page: Page, path: string, person: { email: string; password: string }) {
  await go(page, path)
  await page.getByLabel('Email address').fill(person.email)
  await page.getByLabel('Password', { exact: true }).fill(person.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}
async function choosePassword(page: Page, link: string, password: string) {
  await go(page, link)
  await page.getByLabel('New password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Save the password' }).click()
  await expect(page.getByText('Your new password is saved.')).toBeVisible()
}
const saved = (page: Page, text = 'Saved. The shop shows it now.') => expect(page.getByText(text)).toBeVisible()
const settingsSaved = (page: Page) => saved(page, 'Saved. The shop follows it now.')
const openOrder = async (page: Page, number: string) => {
  await go(page, `/staff/orders?search=${number}`)
  await page.getByRole('link', { name: number }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Order ${number}` })).toBeVisible()
}
const orderOf = async (page: Page) => ({ number: (await page.locator('.order-number').first().textContent())!.trim(), link: page.url().replace(/^https?:\/\/[^/]+/, '') })
/** The exact count, as the team sees it. Visitors never learn more than "10 or more". */
const stockOf = async (sku: string) => ((await (await pages.owner.request.get('/api/team/stock')).json()) as { parts: { sku: string; left: number }[] }).parts.find((p) => p.sku === sku)!.left
const photo = (colour: string) => sharp({ create: { width: 1600, height: 1067, channels: 3, background: colour } })
  .composite([{ input: Buffer.from('<svg width="1000" height="400"><g fill="none" stroke="#222" stroke-width="28"><rect x="40" y="60" width="380" height="270" rx="90"/><rect x="580" y="60" width="380" height="270" rx="90"/><path d="M420 150q80-60 160 0"/></g></svg>'), left: 300, top: 330 }]).jpeg().toBuffer()

test.beforeAll(async ({ browser }) => {
  state = start()
  save()
  for (const who of ['owner', 'staff', 'customer', 'visitor'] as const) { pages[who] = await open(browser, who); seen[who] = watch(pages[who]) }
})
test.afterEach(async () => { for (const who of ['owner', 'staff', 'customer'] as const) if (pages[who]) await pages[who].context().storageState({ path: jar(who) }) })
test.afterAll(async () => { for (const p of Object.values(pages)) await p.context().close() })

/** Prices, texts and settings as the test shop always has them. Also before the first step: an earlier run may have been stopped half way. */
async function usual(owner: Page) {
  await go(owner, '/staff/product?id=brant')
  await owner.locator('#price').fill('129')
  for (const l of ['en', 'fr'] as const) await owner.locator(`#line-${l}`).fill(NAMES[l].product.brant.line)
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(owner)
  await go(owner, '/staff/product?id=fulmar')
  await owner.locator('#fulmar-lens-dawn').fill('25')
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(owner)
  await go(owner, '/staff/settings')
  for (const [k, v] of Object.entries({ 'fee-montreal': '7', 'fee-near': '11', 'fee-quebec': '16', 'free-from': '300', 'return-days': '14', low: '5', 'pickup-en': 'Pickup point in Montreal. We tell you when your order is ready.', 'pickup-fr': 'Point de retrait à Montréal. Nous vous avisons quand la commande est prête.' })) await owner.locator(`#${k}`).fill(v)
  await owner.getByLabel('Show a line at the top').uncheck()
  await owner.getByLabel('Staff may cancel paid orders and pay money back').check()
  await owner.getByRole('button', { name: 'Save the settings' }).click()
  await settingsSaved(owner)
  // Own products, codes and helpers of stopped runs.
  for (;;) {
    await go(owner, '/staff/products')
    await expect(owner.locator('tbody tr').first()).toBeVisible()
    const left = owner.locator('tr', { hasText: 'Added here, with photos' }).filter({ hasText: 'On the wall' })
    if (!(await left.count())) break
    await left.first().getByRole('link').click()
    await owner.getByRole('checkbox', { name: 'Hangs on the wall' }).uncheck()
    await owner.getByRole('button', { name: 'Save', exact: true }).click()
    await saved(owner)
  }
  await go(owner, '/staff/offers')
  await expect(owner.getByRole('heading', { name: 'Make a code' })).toBeVisible()
  await owner.getByLabel('Any two sunglasses for one price').check()
  await owner.getByLabel('Price for two, before tax').fill('239')
  await owner.getByRole('button', { name: 'Save the offer' }).click()
  await saved(owner)
  const on = owner.getByRole('button', { name: /^Switch off WALK-/ })
  for (let n = await on.count(); n > 0; n--) {
    await on.first().click()
    await expect(on).toHaveCount(n - 1)
  }
}

test('01 owner: wrong password, right password, today', async () => {
  const { owner: page } = pages
  await go(page, '/staff')
  await expect(page.getByRole('button', { name: 'Sign in', exact: true }).or(page.getByRole('heading', { level: 1, name: /^Hello / }))).toBeVisible()
  if (await page.getByRole('button', { name: 'Sign in', exact: true }).count()) {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByText('Type a full email address')).toBeVisible()
    await signIn(page, '/staff', { email: state.owner.email, password: 'not the password' })
    await expect(page.getByText('The email address or the password is not right.')).toBeVisible()
    await signIn(page, '/staff', state.owner)
  }
  await expect(page.getByRole('heading', { level: 1, name: /^Hello / })).toBeVisible()
  for (const text of ['What waits for you', 'Sales in 30 days, before refunds', 'Running low', 'Connect the email service']) await expect(page.getByText(text).first()).toBeVisible()
  await page.locator('.chart svg > g').nth(-1).hover()
  await expect(page.locator('.chart-tip')).toBeVisible()
  await page.getByText('Show as a table').click()
  await expect(page.locator('.chart tbody tr')).toHaveCount(30)
  await shot(page, '01-owner-today')
})

test('02 owner invites; missing and known addresses are explained; staff chooses a password', async () => {
  const { owner, staff } = pages
  await go(owner, '/staff/people')
  await owner.getByRole('button', { name: 'Invite', exact: true }).click()
  await expect(owner.getByText('Type the name.')).toBeVisible()
  const invite = async (name: string, email: string) => {
    await owner.getByLabel('Name', { exact: true }).fill(name)
    await owner.getByLabel('Email address').fill(email)
    await owner.getByRole('button', { name: 'Invite', exact: true }).click()
  }
  await invite('Twice', state.owner.email)
  await expect(owner.getByText('This exists already.')).toBeVisible()
  const { customers } = (await (await owner.request.get('/api/team/customers?search=')).json()) as { customers: { email: string }[] }
  if (customers.length) {
    await invite('Customer', customers[0]!.email)
    await expect(owner.getByText('This address belongs to a customer account.')).toBeVisible()
  }
  await invite(state.staff.name, state.staff.email)
  const link = (await owner.locator('.link-once').textContent())!.trim()
  await owner.getByRole('button', { name: 'Copy the link' }).click()
  await expect(owner.getByRole('button', { name: 'Copied' })).toBeVisible()
  await expect(owner.locator('tr', { hasText: state.staff.email })).toContainText('Invited')
  await expect(owner.locator('tr', { hasText: state.owner.email })).toContainText('You')

  await go(staff, link)
  await staff.getByLabel('New password', { exact: true }).fill('short')
  await staff.getByRole('button', { name: 'Save the password' }).click()
  await expect(staff.getByText('Use at least 10 characters.')).toBeVisible()
  await choosePassword(staff, link, state.staff.password)
  await staff.getByRole('link', { name: 'Go to the team panel' }).click()
  await expect(staff.getByRole('heading', { level: 1, name: 'Hello Wanda' })).toBeVisible()
  await shot(staff, '02-staff-today')
  // The link is a key that turns once.
  await go(pages.visitor, link)
  await expect(pages.visitor.getByText('This link was used already, or its time is over.')).toBeVisible()
  await go(owner, '/staff/people')
  await expect(owner.locator('tr', { hasText: state.staff.email }).locator('td').nth(2)).toHaveText('On')
  await shot(owner, '02-owner-team')
})

test('03 staff: no owner screens, neither in the menu nor by address', async () => {
  const { staff } = pages
  await go(staff, '/staff')
  for (const name of ['Orders', 'Returns', 'Stock', 'Messages', 'Reviews', 'Customers', 'My sign-in']) await expect(staff.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible()
  for (const name of ['Products and prices', 'Offers and codes', 'Reports', 'Settings', 'Activity']) await expect(staff.getByRole('link', { name })).toHaveCount(0)
  await expect(staff.getByText('Sales in 30 days')).toHaveCount(0)
  for (const path of ['settings', 'offers', 'reports', 'people', 'activity', 'products']) {
    await go(staff, `/staff/${path}`)
    await expect(staff.getByText('Only an owner can do this.').first(), path).toBeVisible()
  }
  await go(staff, '/staff/customers')
  await expect(staff.getByText('Someone asks you to delete their data')).toHaveCount(0)
})

test('04 owner: every setting, wrong input, and what visitors then see in both languages', async () => {
  const { owner, visitor } = pages
  await usual(owner)
  await go(owner, '/staff/settings')
  const button = owner.getByRole('button', { name: 'Save the settings' })
  await owner.locator('#fee-montreal').fill('abc')
  await expect(owner.getByText('Type an amount, or 0.')).toBeVisible()
  await expect(button).toBeDisabled()
  await owner.locator('#fee-montreal').fill('8,50')
  await owner.locator('#fee-near').fill('12')
  await owner.locator('#fee-quebec').fill('17.25')
  await owner.locator('#free-from').fill('500')
  await owner.locator('#return-days').fill('31')
  await expect(owner.getByText('A whole number up to 30.')).toBeVisible()
  await owner.locator('#return-days').fill('21')
  await owner.locator('#low').fill('7')
  await owner.getByLabel('Show a line at the top').check()
  await owner.locator('#banner-en').fill('')
  await owner.locator('#banner-fr').fill('')
  await expect(owner.getByText('Write it in both languages.')).toBeVisible()
  await expect(button).toBeDisabled()
  await owner.locator('#banner-en').fill('Winter hours this week.')
  await owner.locator('#banner-fr').fill('Horaire d’hiver cette semaine.')
  await owner.locator('#pickup-en').fill('Counter at 5 Test Street, weekdays 10 to 6.')
  await owner.locator('#pickup-fr').fill('Comptoir au 5, rue du Test, en semaine de 10 h à 18 h.')
  await owner.getByLabel('Staff may cancel paid orders and pay money back').uncheck()
  await button.click()
  await settingsSaved(owner)
  await shot(owner, '04-owner-settings')
  await go(visitor, '/en/help')
  await expect(visitor.getByText('Winter hours this week.')).toBeVisible()
  await visitor.getByText('How do I get my order?').click()
  await expect(visitor.locator('.answers')).toContainText('Counter at 5 Test Street')
  await expect(visitor.locator('.answers')).toContainText('$8.50')
  await expect(visitor.locator('.answers')).toContainText('Free from $500.00')
  await visitor.getByText('Can I send something back?').click()
  await expect(visitor.locator('.answers')).toContainText('within 21 days')
  await go(visitor, '/fr')
  await expect(visitor.getByText('Horaire d’hiver cette semaine.')).toBeVisible()
  await go(owner, '/staff/stock?low=1')
  await expect(owner.getByText('Only what runs low (7 or less)')).toBeVisible()
})

test('05 owner: two-sunglasses offer and discount codes', async () => {
  const { owner, visitor } = pages
  await go(owner, '/staff/offers')
  await owner.getByLabel('Price for two, before tax').fill('0')
  await expect(owner.getByText('Type a price of at least 1.00.')).toBeVisible()
  await owner.getByLabel('Price for two, before tax').fill('199')
  await owner.getByRole('button', { name: 'Save the offer' }).click()
  await saved(owner)
  await go(visitor, '/en')
  await expect(visitor.getByText('Any two sunglasses for $199.00')).toBeVisible()
  for (const id of ['brant', 'wren']) { await card(visitor, id).locator('.quick-add').click(); await expect(visitor.locator('.drawer .is-total dd')).toContainText('$'); await visitor.keyboard.press('Escape') }
  await visitor.locator('.cart-button').click()
  await expect(visitor.locator('.drawer .is-total dd')).toHaveText('$199.00')
  await owner.getByLabel('Any two sunglasses for one price').uncheck()
  await owner.getByRole('button', { name: 'Save the offer' }).click()
  await saved(owner)
  await go(visitor, '/en')
  await expect(visitor.getByText('Any two sunglasses for')).toHaveCount(0)
  await visitor.locator('.cart-button').click()
  await expect(visitor.locator('.drawer .is-total dd')).toHaveText('$268.00')
  await owner.getByLabel('Any two sunglasses for one price').check()
  await owner.getByLabel('Price for two, before tax').fill('239')
  await owner.getByRole('button', { name: 'Save the offer' }).click()
  await saved(owner)

  await owner.getByRole('button', { name: 'Make the code' }).click()
  await expect(owner.getByText('3 to 20 letters, numbers or dashes.')).toBeVisible()
  const make = async (name: string, more: { kind?: string; value: string; min?: string; uses?: string }) => {
    await owner.locator('#code-code').fill(name)
    await owner.locator('#code-kind').selectOption(more.kind ?? 'percent')
    await owner.locator('#code-value').fill(more.value)
    await owner.locator('#code-min').fill(more.min ?? '0')
    await owner.locator('#code-uses').fill(more.uses ?? '')
    await owner.getByRole('button', { name: 'Make the code' }).click()
  }
  await make(code(), { value: '95' })
  await expect(owner.getByText('From 1 to 90.')).toBeVisible()
  await make(code(), { value: '15', uses: '1' })
  await expect(owner.locator('tr', { hasText: code() })).toContainText('0 of 1')
  await make(code(), { value: '15' })
  await expect(owner.getByText('This exists already.')).toBeVisible()
  await make(`${code()}-20`, { kind: 'amount', value: '20', min: '400' })
  await expect(owner.locator('tr', { hasText: `${code()}-20` })).toContainText('$400.00')
  await make(`${code()}-OFF`, { value: '50' })
  await owner.getByRole('button', { name: `Switch off ${code()}-OFF` }).click()
  await expect(owner.locator('tr', { hasText: `${code()}-OFF` })).toContainText('Off')
  await shot(owner, '05-owner-offers')
})

test('06 owner: price, text and hiding of a built product, and the price of a part', async () => {
  const { owner, visitor } = pages
  await go(owner, '/staff/products')
  await owner.getByRole('link', { name: 'Brant' }).click()
  await owner.locator('#price').fill('119.50')
  await owner.locator('#line-en').fill('Walk line in English.')
  await owner.locator('#line-fr').fill('Ligne d’essai en français.')
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(owner)
  await go(owner, '/staff/product?id=fulmar')
  await owner.locator('#fulmar-lens-dawn').fill('30')
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(owner)
  await shot(owner, '06-owner-fulmar')
  await go(owner, '/staff/product?id=plover')
  await owner.getByRole('checkbox', { name: 'Hangs on the wall' }).uncheck()
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(owner)
  await go(visitor, '/en')
  await expect(card(visitor, 'brant')).toContainText('$119.50')
  await expect(card(visitor, 'plover')).toHaveCount(0)
  await go(visitor, '/en/products/brant')
  await expect(visitor.getByText('Walk line in English.')).toBeVisible()
  await go(visitor, '/fr/products/brant')
  await expect(visitor.getByText('Ligne d’essai en français.')).toBeVisible()
  await go(visitor, '/en/products/fulmar?lens=fulmar-lens-dawn&frame=fulmar-frame-chalk&strap=fulmar-strap-ink')
  await expect(visitor.locator('.buy-price strong')).toHaveText('$199.00')
  await go(owner, '/staff/product?id=plover')
  await owner.getByRole('checkbox', { name: 'Hangs on the wall' }).check()
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(owner)
})

test('07 owner: an own product with two colours and photos, and one that is deleted again', async () => {
  const { owner, visitor } = pages
  const fill = async (name: string) => {
    await owner.locator('#own-price').fill('99.50')
    for (const l of ['en', 'fr'] as const) {
      await owner.locator(`#own-name-${l}`).fill(name)
      await owner.locator(`#own-kind-${l}`).fill(l === 'fr' ? 'Lunettes de soleil carrées' : 'Square sunglasses')
      await owner.locator(`#own-line-${l}`).fill(l === 'fr' ? 'Légères et simples.' : 'Light and simple.')
      await owner.locator(`#own-about-${l}`).fill(l === 'fr' ? 'Une monture légère pour tous les jours.' : 'A light frame for every day.')
    }
    for (const [k, v] of Object.entries({ frameWidth: 142, lensWidth: 50, lensHeight: 42, bridge: 20, temple: 145 })) await owner.locator(`#own-${k}`).fill(String(v))
  }
  const colour = async (i: number, en: string, fr: string, count: string, files: string[]) => {
    await owner.locator(`#c-en-${i}`).fill(en)
    await owner.locator(`#c-fr-${i}`).fill(fr)
    await owner.locator(`#c-colour-${i}`).fill(files[0]!)
    await owner.locator(`#c-stock-${i}`).fill(count)
    await owner.locator(`#c-photos-${i}`).setInputFiles(await Promise.all(files.map(async (f, n) => ({ name: `photo-${n}.jpg`, mimeType: 'image/jpeg', buffer: await photo(f) }))))
    await expect(owner.locator('fieldset.box').nth(i).getByRole('img')).toHaveCount(files.length, { timeout: 60_000 })
  }
  await go(owner, '/staff/product?new=1')
  await owner.getByRole('button', { name: 'Add it to the shop' }).click()
  await expect(owner.getByText('Something is missing. Look at the marked fields.')).toBeVisible()
  await fill(`Siskin ${state.tag}`)
  await owner.locator('#c-photos-0').setInputFiles({ name: 'letter.txt', mimeType: 'text/plain', buffer: Buffer.from('not a photo') })
  await expect(owner.getByText('A photo is missing or could not be used.')).toBeVisible()
  await colour(0, 'Amber', 'Ambre', '6', ['#d9a441', '#e8c98a', '#b07a20'])
  await owner.locator('fieldset.box').first().getByRole('button', { name: 'Make first' }).first().click()
  await owner.getByRole('button', { name: 'Remove photo 3' }).click()
  await owner.getByRole('button', { name: 'Add another colour' }).click()
  await colour(1, 'Slate', 'Ardoise', '1', ['#7d8b99'])
  await shot(owner, '07-owner-own-product')
  await owner.getByRole('button', { name: 'Add it to the shop' }).click()
  await expect(owner.getByRole('heading', { level: 1, name: 'Products and prices' })).toBeVisible({ timeout: 30_000 })
  await expect(owner.locator('tr', { hasText: `Siskin ${state.tag}` })).toContainText('On the wall')
  await shot(owner, '07-owner-products')
  // A second one, never sold, can go completely.
  await go(owner, '/staff/product?new=1')
  await fill(`Gone ${state.tag}`)
  await colour(0, 'Rust', 'Rouille', '2', ['#a5522d'])
  await owner.getByRole('button', { name: 'Add it to the shop' }).click()
  await owner.getByRole('link', { name: `Gone ${state.tag}` }).click()
  await owner.getByRole('button', { name: 'Delete this product' }).click()
  await owner.locator('dialog.sure').getByRole('button', { name: 'Delete it' }).click()
  await expect(owner.getByRole('heading', { level: 1, name: 'Products and prices' })).toBeVisible()
  await expect(owner.getByText(`Gone ${state.tag}`)).toHaveCount(0)

  await go(visitor, '/en')
  const hung = card(visitor, own())
  await hung.scrollIntoViewIfNeeded()
  await expect.poll(() => hung.locator('.frame img').first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0), { timeout: 20_000 }).toBe(true)
  await hung.screenshot({ path: `${folder}/07-own-on-the-wall.png` })
  await hung.locator('.frame').click()
  await expect(visitor.locator('dialog.opened')).toHaveAttribute('data-phase', 'open', { timeout: 20_000 })
  await shot(visitor, '07-own-opened')
  for (const [path, title, word] of [[`/en/products/${own()}`, 'Amber', 'Only 1 left'], [`/fr/products/${own()}`, 'Ambre', '']] as const) {
    await go(visitor, path)
    await expect(visitor.getByRole('heading', { level: 1, name: `Siskin ${state.tag}` })).toBeVisible()
    await expect(visitor.locator('.buy-choice')).toHaveText(title)
    if (word) { await visitor.locator('.options .option').nth(1).click(); await expect(visitor.getByText(word)).toBeVisible() }
  }
})

test('08 customer: an account, wrong input, address, saved product', async () => {
  const { customer: page } = pages
  await go(page, '/en/sign-up')
  await page.getByRole('button', { name: 'Create the account' }).click()
  await expect(page.getByText('Type your name.')).toBeVisible()
  await page.getByLabel('Name', { exact: true }).fill(state.customer.name)
  await page.getByLabel('Email address').fill(state.owner.email)
  await page.getByLabel('Password', { exact: true }).fill(state.customer.password)
  await page.getByRole('button', { name: 'Show the password' }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Create the account' }).click()
  // One connection may create 15 accounts a day. After many runs on one day, a customer of an earlier run goes on, with a password link from the owner.
  const limit = page.getByText('That was a lot for one day. Try again tomorrow, or write to us.')
  await expect(page.getByText('This address has an account already.').or(limit)).toBeVisible()
  await page.getByLabel('Email address').fill(state.customer.email)
  const answer = page.waitForResponse('**/api/account/sign-up')
  await page.getByRole('button', { name: 'Create the account' }).click()
  await answer
  const hello = page.getByRole('heading', { level: 1, name: /^Hello / })
  await expect(hello.or(limit)).toBeVisible()
  const isNew = await hello.isVisible()
  if (!isNew) {
    const { owner } = pages
    await go(owner, '/staff/customers?search=cleo-')
    const older = owner.locator('tbody tr').first()
    state.customer = { name: (await older.getByRole('link').textContent())!.trim(), email: (await older.locator('td').nth(1).textContent())!.trim(), password: phrase() }
    save()
    await older.getByRole('link').click()
    await owner.getByRole('button', { name: 'Make a link for a new password' }).click()
    await choosePassword(page, (await owner.locator('.link-once').textContent())!.trim(), state.customer.password)
    await go(page, '/en/account')
  }
  await expect(page.getByRole('heading', { level: 1, name: `Hello ${state.customer.name}` })).toBeVisible()
  for (const [part, text] of isNew ? [['orders', 'No orders yet.'], ['saved', 'Nothing saved yet.'], ['messages', 'You have not written to us yet.']] as const : []) {
    await go(page, `/en/account?part=${part}`)
    await expect(page.getByText(text)).toBeVisible()
  }
  await go(page, '/en/account?part=details')
  await page.locator('#my-postal').fill('12345')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Type a full Canadian postal code')).toBeVisible()
  for (const [k, v] of Object.entries({ phone: '514 555 0100', street: '12 rue des Pins', unit: '3', city: 'Montréal', postal: 'h2x1y4' })) await page.locator(`#my-${k}`).fill(v)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()
  await go(page, `/en/products/${own()}`)
  await page.getByRole('button', { name: /^Save for later/ }).click()
  await go(page, '/en/account?part=saved')
  await expect(page.locator('.account-part')).toContainText('Siskin')
  // A customer is not in the team.
  await go(page, '/staff')
  await expect(page.getByText('You are signed in as a customer')).toBeVisible()
})

test('09 customer: codes, delivery fee, a declined card, then a payment at Stripe', async () => {
  const { customer: page } = pages
  if (!state.order.number) {
  await go(page, '/en')
  await card(page, 'brant').locator('.quick-add').click()
  await expect(page.locator('.drawer .is-total dd')).toHaveText('$119.50')
  await page.keyboard.press('Escape')
  await go(page, `/en/products/${own()}`)
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click()
  await page.getByRole('button', { name: `One more: Siskin ${state.tag}` }).click()
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await expect(page.locator('#name')).toHaveValue(state.customer.name)
  await page.getByRole('radio', { name: /^Delivery in Quebec/ }).check({ force: true })
  await expect(page.locator('#street')).toHaveValue('12 rue des Pins')
  await page.locator('#postal').fill('M5V 2T6')
  await expect(page.getByText('We only deliver in Quebec.')).toBeVisible()
  await page.locator('#postal').fill('H2X 1Y4')
  await expect(page.locator('.summary')).toContainText('$8.50')
  await page.getByRole('button', { name: 'I have a discount code' }).click()
  const box = page.getByLabel('Discount code')
  for (const [text, answer] of [['NOTHING-HERE', 'We do not know this code.'], [`${code()}-OFF`, /no longer valid|do not know/], [`${code()}-20`, 'This code works from $400.00 of products.'], [code().toLowerCase(), `${code()} is applied.`]] as const) {
    await box.fill(text)
    await page.getByRole('button', { name: 'Apply' }).click()
    await expect(page.getByText(answer)).toBeVisible()
  }
  await shot(page, '09-customer-checkout')
  await page.locator('.summary .buy-button').click()
  await payAtStripe(page, { declinedFirst: true })
  state.order = await orderOf(page)
  save()
  }
  await go(page, state.order.link)
  for (const text of ['12 rue des Pins', 'Siskin', 'Discount code', 'H2X 1Y4']) await expect(page.locator('main')).toContainText(text)
  await expect(page.locator('.cart-button b')).toHaveText('0')
  await shot(page, '09-customer-paid')
  await go(page, '/en/account?part=orders')
  await expect(page.locator('.rows li', { hasText: state.order.number })).toBeVisible()
  await page.getByRole('button', { name: `Order again: ${state.order.number}` }).click()
  await expect(page.locator('.cart-button b')).toHaveText('3')
  await page.getByRole('button', { name: 'Go to checkout' }).click()
  await page.getByRole('button', { name: 'I have a discount code' }).click()
  await page.getByLabel('Discount code').fill(code())
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText('This code was used too often.')).toBeVisible()
})

test('10 staff: finds, notes, corrects, prepares and sends the order; no refund without the owner\'s word', async () => {
  const { staff, customer } = pages
  await go(staff, '/staff')
  await expect(staff.getByRole('link', { name: /orders? to prepare/ })).toBeVisible()
  await go(staff, '/staff/orders?list=prepare')
  await staff.getByRole('searchbox').fill(state.customer.email)
  await staff.getByRole('button', { name: 'Search' }).click()
  await staff.getByRole('link', { name: state.order.number }).click()
  await expect(staff.getByRole('button', { name: /^Refund/ })).toHaveCount(0)
  await expect(staff.getByRole('button', { name: 'Cancel the order' })).toHaveCount(0)
  await expect(staff.getByRole('button', { name: 'Print the packing slip' })).toBeVisible()
  if (await staff.getByRole('button', { name: 'Mark as prepared' }).count()) {
  await staff.getByLabel('Note for the team').fill('Gift, no invoice')
  await staff.getByRole('button', { name: 'Add the note' }).click()
  await expect(staff.locator('.history').first()).toContainText('Gift, no invoice')
  await staff.getByRole('button', { name: 'Correct', exact: true }).click()
  await staff.locator('#fix-postal').fill('G1R 2B5')
  await staff.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(staff.getByText('The postal code must stay in the same area')).toBeVisible()
  await staff.locator('#fix-postal').fill('H2X 9Z9')
  await staff.locator('#fix-unit').fill('4B')
  await staff.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(staff.locator('address')).toContainText('12 rue des Pins, 4B')
  await staff.getByRole('button', { name: 'Mark as prepared' }).click()
  await staff.getByRole('button', { name: 'Send the parcel' }).click()
  await staff.getByLabel('Courier').selectOption('Purolator')
  await staff.getByLabel('Tracking number').fill('WRONG 1')
  await staff.getByRole('button', { name: 'Save and tell the customer' }).click()
  await expect(staff.locator('.team-head .tag')).toHaveText('Sent')
  await staff.getByRole('button', { name: 'Correct the tracking number' }).click()
  await staff.getByLabel('Tracking number').fill('RIGHT 22')
  await staff.getByRole('button', { name: 'Save and tell the customer' }).click()
  }
  await expect(staff.getByText('Purolator RIGHT 22', { exact: true })).toBeVisible()
  await shot(staff, '10-staff-order')
  await staff.emulateMedia({ media: 'print' })
  await expect(staff.getByRole('button', { name: 'Print the packing slip' })).toBeHidden()
  await expect(staff.getByText('Gift, no invoice')).toBeHidden()
  await shot(staff, '10-staff-packing-slip')
  await staff.emulateMedia({ media: null })
  await go(customer, state.order.link)
  for (const text of ['On its way', 'RIGHT 22', '4B', 'Purolator']) await expect(customer.locator('main')).toContainText(text)
  await expect(customer.getByRole('button', { name: 'Cancel the order' })).toHaveCount(0)
})

test('11 staff: stock by hand, below zero refused, own reason, low list', async () => {
  const { staff } = pages
  await go(staff, '/staff/stock?search=tern-gold')
  const change = async (way: '+' | '-', count: string, why: string, other?: string) => {
    await staff.getByRole('button', { name: /^Change/ }).first().click()
    await staff.locator('#stock-way').selectOption(way)
    await staff.locator('#stock-count').fill(count)
    await staff.locator('#stock-why').selectOption(why)
    if (other) await staff.locator('#stock-other').fill(other)
    await staff.getByRole('button', { name: /^Save/ }).click()
  }
  const before = await stockOf('tern-gold')
  await change('+', '4', 'Delivery arrived')
  await expect(staff.getByText(`${before} is now ${before + 4}.`)).toBeVisible()
  await change('-', '4', 'Other', 'walk through the shop')
  await expect(staff.getByText(`${before + 4} is now ${before}.`)).toBeVisible()
  await expect(staff.locator('.history')).toContainText('walk through the shop')
  await change('-', '9999', 'Damaged')
  await expect(staff.getByText('There are not that many left.')).toBeVisible()
  expect(await stockOf('tern-gold')).toBe(before)
  await staff.getByLabel(/Only what runs low/).check()
  await expect(staff.getByText('Nothing found.')).toBeVisible()
  await staff.locator('#stock-search').fill('')
  await expect(staff.locator('tbody tr').first()).toBeVisible()
  await shot(staff, '11-staff-stock')
})

test('12 messages: a customer about the order, a French guest, answers, closing, writing again', async () => {
  const { customer, visitor, staff } = pages
  await go(customer, state.order.link)
  await customer.getByRole('link', { name: 'Ask about this order' }).click()
  await expect(customer.getByLabel('Order number')).toHaveValue(state.order.number)
  await customer.getByLabel('Your message').fill('Will it fit in the letter box?')
  await customer.getByRole('button', { name: 'Send the message' }).click()
  await expect(customer.getByText('Your message arrived.')).toBeVisible()
  await customer.getByRole('link', { name: 'Open the conversation' }).click()
  await expect(customer.getByText('We have not answered yet.')).toBeVisible()
  const talk = customer.url().replace(/^https?:\/\/[^/]+/, '')
  await go(visitor, '/fr/help#contact')
  await visitor.locator('#contact .button').click()
  await expect(visitor.locator('#contact .problem').first()).toBeVisible()
  await visitor.locator('#contact-name').fill(`Luc ${state.tag}`)
  await visitor.locator('#contact-email').fill(`luc-${state.tag}@example.com`)
  await visitor.locator('#contact-topic').selectOption('other')
  await visitor.locator('#contact-text').fill('Bonjour, êtes-vous ouverts samedi ?')
  await visitor.locator('#contact .button').click()
  await visitor.locator('#contact a.button').click()
  await expect(visitor.locator('.talk')).toContainText('samedi')
  await go(staff, '/staff/messages')
  await expect(staff.locator('.inbox > li').first()).toBeVisible()
  await shot(staff, '12-staff-messages')
  await staff.getByRole('link', { name: `Luc ${state.tag}` }).click()
  await expect(staff.getByText('this person uses the French shop')).toBeVisible()
  await staff.getByRole('button', { name: 'Finish without an answer' }).click()
  await expect(staff.getByRole('button', { name: 'Open it again' })).toBeVisible()
  await staff.getByRole('button', { name: 'Open it again' }).click()
  await staff.getByRole('textbox', { name: /^Your answer/ }).fill('Oui, de 10 h à 16 h.')
  await staff.getByRole('button', { name: 'Send the answer' }).click()
  await expect(staff.locator('.talk')).toContainText('de 10 h à 16 h')
  await visitor.reload()
  await expect(visitor.locator('.talk')).toContainText('de 10 h à 16 h')
  await visitor.locator('#reply').fill('Merci !')
  await visitor.locator('form .button').click()
  await expect(visitor.locator('.talk')).toContainText('Merci !')
  await openOrder(staff, state.order.number)
  await staff.locator('.history a', { hasText: 'Order' }).first().click()
  await staff.getByRole('textbox', { name: /^Your answer/ }).fill('Yes, the box is small.')
  await staff.getByRole('button', { name: 'Send the answer' }).click()
  await expect(staff.locator('.talk')).toContainText('Yes, the box is small.')
  await go(customer, talk)
  await expect(customer.locator('.talk')).toContainText('Yes, the box is small.')
  await go(customer, '/en/account?part=messages')
  await expect(customer.locator('.rows')).toContainText('Answered')
  // Another person's conversation needs its key.
  await go(visitor, `${talk.slice(0, -4)}0000`)
  await expect(visitor.getByText('There is no message at this address.')).toBeVisible()
})

test('13 delivered: reviews are read, answered, hidden, shown and deleted', async () => {
  const { staff, customer, visitor } = pages
  await openOrder(staff, state.order.number)
  await staff.getByRole('button', { name: 'Mark as delivered' }).click()
  await expect(staff.locator('.team-head .tag')).toHaveText('Finished')
  const write = async (product: string, stars: string, text: string) => {
    const review = customer.locator('details', { hasText: `Write a review: ${product}` })
    await review.locator('summary').click()
    await review.getByRole('button', { name: 'Send the review' }).click()
    await expect(review.getByText('Write a few words.')).toBeVisible()
    await review.getByRole('radio', { name: stars }).check({ force: true })
    await review.getByLabel('What should others know?').fill(text)
    await review.getByRole('button', { name: 'Send the review' }).click()
    await expect(review).toHaveCount(0)
  }
  await go(customer, state.order.link)
  const good = `Light, and they sit well. ${state.tag}`
  const bad = `Too small for me. ${state.tag}`
  await write('Brant', '4 stars', good)
  await write(`Siskin ${state.tag}`, '2 stars', bad)
  await go(visitor, '/en/products/brant')
  await expect(visitor.getByText(good)).toHaveCount(0)
  await go(staff, '/staff/reviews')
  const row = (text: string) => staff.locator('.inbox > li', { hasText: text })
  await row(good).getByLabel('Your public answer').fill('Thank you, Cleo.')
  await row(good).getByRole('button', { name: 'Show it' }).click()
  await expect(row(good)).toContainText('On the product page')
  await row(bad).getByRole('button', { name: 'Show it' }).click()
  await expect(row(bad)).toContainText('On the product page')
  await shot(staff, '13-staff-reviews')
  await go(visitor, '/en/products/brant')
  await expect(visitor.locator('.reviews')).toContainText(good)
  await expect(visitor.locator('.reviews')).toContainText('Thank you, Cleo.')
  await visitor.locator('.reviews').screenshot({ path: `${folder}/13-visitor-review.png` })
  await go(visitor, `/en/products/${own()}`)
  await expect(visitor.locator('.reviews')).toContainText(bad)
  await row(bad).getByRole('button', { name: 'Hide it' }).click()
  await expect(row(bad)).toContainText('Hidden')
  await go(visitor, `/en/products/${own()}`)
  await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible()
  await visitor.waitForLoadState('networkidle')
  await expect(visitor.getByText(bad)).toHaveCount(0)
  await row(bad).getByRole('button', { name: 'Delete it' }).click()
  await staff.locator('dialog.sure[open]').getByRole('button', { name: 'Delete it' }).click()
  await expect(row(bad)).toHaveCount(0)
})

test('14 return: refused with a reason, asked again, accepted, back in stock, paid back by Stripe', async () => {
  const { customer, staff, owner } = pages
  await go(customer, state.order.link)
  const ask = async (note: string) => {
    await customer.getByText('Send something back', { exact: true }).click()
    await customer.getByRole('button', { name: 'Ask for the return' }).click()
    await expect(customer.getByText('Choose at least one product.')).toBeVisible()
    await customer.getByRole('combobox', { name: /How many: Siskin/ }).selectOption('1')
    await customer.getByLabel('Why?').selectOption('look')
    await customer.getByLabel('Anything we should know?').fill(note)
    await customer.getByRole('button', { name: 'Ask for the return' }).click()
    await expect(customer.getByText('You asked to send something back.')).toBeVisible()
  }
  await ask('first try')
  await go(staff, '/staff/returns')
  await staff.getByRole('link', { name: state.order.number }).click()
  await expect(staff.getByRole('button', { name: 'Refuse with this answer' })).toBeDisabled()
  await staff.getByLabel('Your answer to the customer').fill('Please send a photo first.')
  await staff.getByRole('button', { name: 'Refuse with this answer' }).click()
  await expect(staff.getByRole('heading', { name: 'Return: Refused' })).toBeVisible()
  await go(customer, state.order.link)
  await expect(customer.locator('main')).toContainText('Your return was not accepted.')
  await expect(customer.locator('main')).toContainText('Please send a photo first.')
  await ask('photo is in the message')
  await openOrder(staff, state.order.number)
  await staff.getByLabel('Your answer to the customer').fill('Thank you. Use the same box.')
  await staff.getByRole('button', { name: 'Accept the return' }).click()
  const sku = `${own()}-amber`
  const before = await stockOf(sku)
  await staff.getByRole('button', { name: 'It arrived' }).click()
  await expect(staff.getByRole('heading', { name: 'Return: Arrived' })).toBeVisible()
  await expect.poll(() => stockOf(sku)).toBe(before + 1)
  await expect(staff.getByRole('button', { name: /^Pay back/ })).toHaveCount(0)
  await openOrder(owner, state.order.number)
  await owner.getByRole('button', { name: /^Pay back \$/ }).click()
  await owner.getByRole('button', { name: 'Pay it back' }).click()
  await expect(owner.getByText(/Refund \$[\d.]+: done \(return\)/)).toBeVisible({ timeout: 40_000 })
  // More than what is left is refused before anything is sent.
  await owner.getByRole('button', { name: 'Refund', exact: true }).click()
  await owner.getByLabel('Amount in dollars').fill('9999')
  await expect(owner.getByText(/^At most \$/)).toBeVisible()
  await owner.getByRole('button', { name: 'Close', exact: true }).click()
  await shot(owner, '14-owner-order')
  await go(customer, state.order.link)
  await expect(customer.locator('main')).toContainText('went back to your test card')
  await shot(customer, '14-customer-return')
})

test('15 visitor: buys goggles in French on a phone without an account; the owner cancels', async ({ browser }) => {
  const page = await open(browser, 'visitor', { viewport: { width: 390, height: 844 }, storageState: undefined })
  await go(page, '/fr/products/merlin')
  await page.getByRole('button', { name: 'Ajouter au panier', exact: true }).click()
  await page.locator('.drawer .buy-button, .drawer .button').last().click()
  await page.waitForURL(/\/fr\/checkout/)
  await page.locator('.summary .buy-button').click()
  await expect(page.locator('#name')).toBeFocused()
  await page.locator('#name').fill(`Luc ${state.tag}`)
  await page.locator('#email').fill(`luc-${state.tag}@example.com`)
  await expect(page.locator('.ways')).toContainText('Comptoir au 5, rue du Test')
  await shot(page, '15-visitor-checkout')
  const before = await stockOf('merlin-ink')
  await page.locator('.summary .buy-button').click()
  await payAtStripe(page)
  expect(await stockOf('merlin-ink')).toBe(before - 1)
  state.guest = await orderOf(page)
  save()
  await expect(page.locator('main')).toContainText('Payée avec une carte d’essai')
  await shot(page, '15-visitor-paid')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await openOrder(pages.owner, state.guest.number)
  await pages.owner.getByRole('button', { name: 'Cancel the order' }).click()
  await expect(pages.owner.locator('dialog.sure[open]')).toContainText('goes back to the customer')
  await pages.owner.locator('dialog.sure[open]').getByRole('button', { name: 'Keep it' }).click()
  await pages.owner.getByRole('button', { name: 'Cancel the order' }).click()
  await pages.owner.locator('dialog.sure[open]').getByRole('button', { name: 'Cancel the order' }).click()
  await expect(pages.owner.locator('.team-head .tag')).toHaveText('Cancelled')
  await expect(pages.owner.getByText(/Refund \$[\d.]+: done/)).toBeVisible({ timeout: 40_000 })
  await expect.poll(() => stockOf('merlin-ink')).toBe(before)
  await go(page, state.guest.link)
  await expect(page.locator('[data-order-state=cancelled]')).toBeVisible()
  await page.context().close()
})

test('16 pickup: bought as a guest, kept in the account, ready, handed over', async () => {
  const { customer, visitor, staff } = pages
  await go(visitor, '/en/products/fulmar?lens=fulmar-lens-dawn&frame=fulmar-frame-pine&strap=fulmar-strap-ink')
  await visitor.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('cart')).forEach((k) => localStorage.removeItem(k)))
  await visitor.reload()
  await visitor.waitForSelector('html[data-ready]')
  await visitor.getByRole('button', { name: 'Add to cart', exact: true }).click()
  await visitor.getByRole('button', { name: 'Go to checkout' }).click()
  await visitor.locator('#name').fill('Nina Guest')
  await visitor.locator('#email').fill(state.customer.email)
  await visitor.locator('.summary .buy-button').click()
  await payAtStripe(visitor)
  state.pickup = await orderOf(visitor)
  save()
  await expect(visitor.locator('main')).toContainText('Counter at 5 Test Street')
  await expect(visitor.getByRole('link', { name: 'Sign in to keep it' })).toBeVisible()
  await go(customer, '/en/account?part=orders')
  await expect(customer.locator('.rows li', { hasText: state.pickup.number })).toHaveCount(0)
  await go(customer, state.pickup.link)
  await customer.getByRole('button', { name: 'Add it to my account' }).click()
  await expect(customer.getByText('This order is in your account.')).toBeVisible()
  await go(customer, '/en/account?part=orders')
  await expect(customer.locator('.rows li', { hasText: state.pickup.number })).toBeVisible()
  await openOrder(staff, state.pickup.number)
  await staff.getByRole('button', { name: 'Mark as ready for pickup' }).click()
  await expect(staff.locator('.team-head .tag')).toHaveText('Ready for pickup')
  await go(customer, state.pickup.link)
  await expect(customer.locator('main')).toContainText('Ready for pickup')
  await staff.getByRole('button', { name: 'Handed over' }).click()
  await expect(staff.locator('.team-head .tag')).toHaveText('Finished')
  await shot(customer, '16-customer-pickup')
})

test('17 customer: password, second device, two-step sign-in, new address', async ({ browser }) => {
  const { customer: page } = pages
  if (state.secrets.customer) {
    // Left over from an earlier try of this step.
    await go(page, '/en/account?part=security')
    await page.locator('#two-password').fill(state.customer.password)
    await page.getByRole('button', { name: 'Turn it off' }).click()
    await expect(page.getByRole('button', { name: 'Turn it on' })).toBeVisible()
    delete state.secrets.customer
    save()
  }
  const other = await open(browser, 'visitor', { storageState: undefined })
  await signIn(other, '/en/sign-in', state.customer)
  await expect(other.getByRole('heading', { level: 1, name: /^Hello/ })).toBeVisible()
  await go(page, '/en/account?part=security')
  await expect(page.getByRole('button', { name: 'Sign out all other devices' })).toBeVisible()
  const next = phrase()
  const change = async (now: string) => {
    await page.locator('#password-now').fill(now)
    await page.locator('#password-next').fill(next)
    await page.getByRole('button', { name: 'Change the password' }).click()
  }
  await change('not my password')
  await expect(page.getByText('The password you have now is not right.')).toBeVisible()
  await change(state.customer.password)
  await expect(page.getByText('Your password is changed.')).toBeVisible()
  state.customer.password = next
  save()
  await go(other, '/en/account')
  await expect(other).toHaveURL(/sign-in/)
  await signIn(other, '/en/sign-in', state.customer)
  await expect(other.getByRole('heading', { level: 1, name: /^Hello/ })).toBeVisible()
  await go(page, '/en/account?part=security')
  await page.getByRole('button', { name: 'Sign out all other devices' }).click()
  await expect(page.getByText('All other devices are signed out.')).toBeVisible()
  await go(other, '/en/account')
  await expect(other).toHaveURL(/sign-in/)

  await page.locator('#two-password').fill(next)
  await page.getByRole('button', { name: 'Turn it on' }).click()
  state.secrets.customer = (await page.locator('code.key').textContent())!
  await expect(page.locator('.qr svg')).toBeVisible()
  await page.getByLabel('Code that the app shows now').fill('000000')
  await page.getByRole('button', { name: 'Check the code' }).click()
  await expect(page.getByText('This code is not right or was used already.')).toBeVisible()
  await page.getByLabel('Code that the app shows now').fill(await freshCode('customer'))
  await page.getByRole('button', { name: 'Check the code' }).click()
  await expect(page.locator('.codes li')).toHaveCount(8)
  const recovery = (await page.locator('.codes li').first().textContent())!
  await page.getByRole('button', { name: 'I have saved them' }).click()
  await expect(page.getByRole('button', { name: 'Turn it off' })).toBeVisible()
  const second = async (value: string) => {
    await other.getByLabel('Code from your authenticator app').fill(value)
    await other.getByRole('button', { name: 'Continue' }).click()
  }
  const inside = () => expect(other.getByRole('heading', { level: 1, name: /^Hello/ })).toBeVisible()
  const out = async () => {
    await other.getByRole('button', { name: 'Sign out' }).click()
    await expect(other).toHaveURL(/\/en$/)
  }
  await signIn(other, '/en/sign-in', state.customer)
  await second('123456')
  await expect(other.getByText('This code is not right or was used already.')).toBeVisible()
  await second(await freshCode('customer'))
  await inside()
  await out()
  await signIn(other, '/en/sign-in', state.customer)
  await second(recovery)
  await inside()
  await out()
  await signIn(other, '/en/sign-in', state.customer)
  await second(recovery)
  await expect(other.getByText('This code is not right or was used already.')).toBeVisible()

  await breathe(page)
  await go(page, '/en/account?part=security')
  const email = `new-${state.customer.email}`
  await page.locator('#email-new').fill(state.owner.email)
  await page.locator('#email-password').fill(next)
  await page.getByRole('button', { name: 'Change the address' }).click()
  await expect(page.getByText('This address is already in use.')).toBeVisible()
  await page.locator('#email-new').fill(email)
  await page.locator('#email-password').fill(next)
  await page.getByRole('button', { name: 'Change the address' }).click()
  await expect(page.getByText('Your address is changed.')).toBeVisible()
  state.customer.email = email
  save()
  await expect(page.getByText(`You sign in with ${email}.`)).toBeVisible()
  await shot(page, '17-customer-security')
  await other.context().close()
})

test('18 forgotten password and lost phone: the way without emails, through the owner', async ({ browser }) => {
  const { owner, staff } = pages
  const other = await open(browser, 'visitor', { storageState: undefined })
  await breathe(other)
  await go(other, '/en/forgot')
  await other.getByLabel('Email address').fill(state.customer.email)
  await other.getByRole('button', { name: 'Send me the link' }).click()
  await expect(other.getByText('This shop cannot send emails right now.')).toBeVisible()
  await shot(other, '18-forgot')
  await go(staff, `/staff/customers?search=${state.customer.email}`)
  await staff.getByRole('link', { name: state.customer.name }).click()
  await expect(staff.getByText('Ask an owner for a link to a new password.')).toBeVisible()
  await expect(staff.getByRole('button', { name: 'Erase this person' })).toHaveCount(0)
  await staff.getByRole('button', { name: 'Lock the account' }).click()
  await expect(staff.locator('.team-head .tag')).toHaveText('Locked')
  await signIn(other, '/en/sign-in', state.customer)
  await expect(other.getByText('The email address or the password is not right.')).toBeVisible()
  await staff.getByRole('button', { name: 'Unlock the account' }).click()
  await expect(staff.getByRole('button', { name: 'Lock the account' })).toBeVisible()
  await go(owner, `/staff/customers?search=${state.customer.email}`)
  await shot(owner, '18-owner-customers')
  await owner.getByRole('link', { name: state.customer.name }).click()
  await owner.getByRole('button', { name: 'Make a link for a new password' }).click()
  const link = (await owner.locator('.link-once').textContent())!.trim()
  state.customer.password = phrase()
  save()
  await choosePassword(other, link, state.customer.password)
  await go(owner, owner.url())
  await owner.getByRole('button', { name: 'Turn off two-step sign-in' }).click()
  await owner.locator('dialog.sure[open]').getByRole('button', { name: 'Turn it off' }).click()
  await expect(owner.getByText('Two-step sign-in off.')).toBeVisible()
  delete state.secrets.customer
  save()
  await shot(owner, '18-owner-customer')
  await signIn(pages.customer, '/en/sign-in', state.customer)
  await expect(pages.customer.getByRole('heading', { level: 1, name: `Hello ${state.customer.name}` })).toBeVisible()
  await other.context().close()
})

test('19 team: roles, new link, two-step for everyone, lost phone', async () => {
  const { owner, staff } = pages
  await breathe(owner)
  await go(owner, '/staff/people')
  const row = owner.locator('tr', { hasText: state.staff.email })
  await row.getByRole('button', { name: 'Make owner' }).click()
  await expect(row.locator('td').nth(1)).toHaveText('Owner')
  await signIn(staff, '/staff', state.staff)
  await expect(staff.getByRole('link', { name: 'Settings' })).toBeVisible()
  await row.getByRole('button', { name: 'Make staff' }).click()
  await expect(row.locator('td').nth(1)).toHaveText('Staff')
  await go(staff, '/staff')
  await expect(staff.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await row.getByRole('button', { name: 'New password link' }).click()
  const link = (await owner.locator('.link-once').textContent())!.trim()
  state.staff.password = phrase()
  save()
  await choosePassword(staff, link, state.staff.password)

  const twoStep = async (page: Page, who: Who, password: string) => {
    await page.locator('#two-password').fill(password)
    await page.getByRole('button', { name: 'Turn it on' }).click()
    state.secrets[who] = (await page.locator('code.key').textContent())!
    save()
    await page.getByLabel('Code that the app shows now').fill(await freshCode(who))
    await page.getByRole('button', { name: 'Check the code' }).click()
    await page.getByRole('button', { name: 'I have saved them' }).click()
  }
  await go(owner, '/staff/settings')
  await owner.getByLabel('Everyone in the team needs two-step sign-in').check()
  await owner.getByRole('button', { name: 'Save the settings' }).click()
  await expect(owner.getByText('Turn on two-step sign-in for yourself first')).toBeVisible()
  await go(owner, '/staff/me')
  await twoStep(owner, 'owner', state.owner.password)
  await expect(owner.getByRole('button', { name: 'Turn it off' })).toBeVisible()
  await go(owner, '/staff/settings')
  await owner.getByLabel('Everyone in the team needs two-step sign-in').check()
  await owner.getByRole('button', { name: 'Save the settings' }).click()
  await settingsSaved(owner)
  await go(staff, '/staff')
  await expect(staff.getByRole('heading', { level: 1, name: 'One step before you go on' })).toBeVisible()
  await shot(staff, '19-staff-two-step')
  await twoStep(staff, 'staff', state.staff.password)
  await expect(staff.getByRole('heading', { level: 1, name: 'Hello Wanda' })).toBeVisible()
  await staff.getByRole('button', { name: 'Sign out' }).click()
  await expect(staff.getByRole('link', { name: 'Forgot your password?' })).toBeVisible()
  await signIn(staff, '/staff', state.staff)
  await staff.getByLabel('Code from your authenticator app').fill(await freshCode('staff'))
  await staff.getByRole('button', { name: 'Continue' }).click()
  await expect(staff.getByRole('heading', { level: 1, name: 'Hello Wanda' })).toBeVisible()
  await go(owner, '/staff/people')
  await owner.locator('tr', { hasText: state.staff.email }).getByRole('button', { name: 'Lost phone: two-step off' }).click()
  await expect(owner.locator('tr', { hasText: state.staff.email }).locator('td').nth(3)).toHaveText('Off')
  delete state.secrets.staff
  await go(owner, '/staff/settings')
  await owner.getByLabel('Everyone in the team needs two-step sign-in').uncheck()
  await owner.getByRole('button', { name: 'Save the settings' }).click()
  await settingsSaved(owner)
  await go(owner, '/staff/me')
  await owner.locator('#two-password').fill(state.owner.password)
  await owner.getByRole('button', { name: 'Turn it off' }).click()
  // One connection may change 15 things about accounts a day. After many runs on one day, the second owner helps in the next step.
  const off = owner.getByRole('button', { name: 'Turn it on' })
  await expect(off.or(owner.getByText('That was a lot for one day.'))).toBeVisible()
  if (await off.isVisible()) delete state.secrets.owner
  save()
  await signIn(staff, '/staff', state.staff)
  await expect(staff.getByRole('heading', { level: 1, name: 'Hello Wanda' })).toBeVisible()
})

/** The way out for an owner who lost the phone: another owner turns the second step off. */
async function secondOwnerHelps() {
  const { owner, staff } = pages
  await go(owner, '/staff/people')
  const wanda = owner.locator('tr', { hasText: state.staff.email })
  await wanda.getByRole('button', { name: 'Make owner' }).click()
  await expect(wanda.locator('td').nth(1)).toHaveText('Owner')
  await signIn(staff, '/staff', state.staff)
  await staff.getByRole('link', { name: 'Team', exact: true }).click()
  const olive = staff.locator('tr', { hasText: state.owner.email })
  await olive.getByRole('button', { name: 'Lost phone: two-step off' }).click()
  await expect(olive.locator('td').nth(3)).toHaveText('Off')
  delete state.secrets.owner
  save()
  // The password alone is enough again, and the old windows are closed.
  await go(owner, '/staff')
  await expect(owner.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await signIn(owner, '/staff', state.owner)
  await expect(owner.getByRole('heading', { level: 1, name: /^Hello / })).toBeVisible()
  await go(owner, '/staff/people')
  await wanda.getByRole('button', { name: 'Make staff' }).click()
  await expect(wanda.locator('td').nth(1)).toHaveText('Staff')
  await signIn(staff, '/staff', state.staff)
  await expect(staff.getByRole('heading', { level: 1, name: 'Hello Wanda' })).toBeVisible()
}

test('20 owner: pauses the shop; nobody can order; opens it again', async () => {
  const { owner, visitor, staff } = pages
  if (state.secrets.owner) await secondOwnerHelps()
  await go(visitor, '/en')
  await card(visitor, 'wren').locator('.quick-add').click()
  await go(owner, '/staff/settings')
  await owner.getByLabel('The shop takes orders').uncheck()
  await owner.locator('#closedNote-en').fill('Back on Monday.')
  await owner.locator('#closedNote-fr').fill('De retour lundi.')
  await owner.getByRole('button', { name: 'Save the settings' }).click()
  await settingsSaved(owner)
  await go(visitor, '/en/checkout')
  await expect(visitor.getByText('Back on Monday.').first()).toBeVisible()
  await expect(visitor.locator('.summary .buy-button')).toBeDisabled()
  await shot(visitor, '20-visitor-paused')
  await go(visitor, '/fr')
  await expect(visitor.getByText('De retour lundi.').first()).toBeVisible()
  await go(staff, '/staff')
  await expect(staff.getByText('The shop is paused.')).toBeVisible()
  await owner.getByLabel('The shop takes orders').check()
  await owner.getByRole('button', { name: 'Save the settings' }).click()
  await settingsSaved(owner)
  await go(visitor, '/en/checkout')
  await visitor.locator('#name').fill('x')
  await expect(visitor.locator('.summary .buy-button')).toBeEnabled()
})

test('21 owner: reports, file for bookkeeping, activity', async () => {
  const { owner } = pages
  await go(owner, '/staff/reports')
  await expect(owner.locator('tr', { hasText: code() })).toBeVisible()
  await expect(owner.locator('tr', { hasText: `Siskin ${state.tag}` })).toBeVisible()
  const [download] = await Promise.all([owner.waitForEvent('download'), owner.getByRole('link', { name: /^Download all orders/ }).click()])
  const text = readFileSync(await download.path(), 'utf8')
  for (const o of [state.order, state.pickup, state.guest]) expect(text).toContain(o.number)
  for (const secret of [state.customer.name, 'example.com', 'rue des Pins']) expect(text).not.toContain(secret)
  await shot(owner, '21-owner-reports')
  await go(owner, '/staff/activity')
  for (const word of [state.staff.name, state.order.number, code()]) await expect(owner.locator('tbody')).toContainText(word)
  expect(await owner.locator('tbody').innerText()).not.toMatch(/\b[a-z]+-[a-z]+(-[a-z]+)?\b(?=\t)/)
  expect(await owner.locator('tbody').innerText(), 'internal numbers').not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
  await expect(owner.locator('tr', { hasText: 'Stock changed' }).first()).toContainText('Tern')
  await shot(owner, '21-owner-activity')
})

test('22 every page of panel and account: accessible, no broken value, fits a small phone', async () => {
  test.setTimeout(600_000)
  const { owner, customer } = pages
  await openOrder(owner, state.order.number)
  const id = /id=([\w-]+)/.exec(owner.url())![1]!
  const panel = ['', '/orders', `/order?id=${id}`, '/returns', '/stock', '/messages', '/reviews', '/customers', '/products', '/product?id=brant', `/product?id=${own()}`, '/product?new=1', '/offers', '/reports', '/people', '/settings', '/activity', '/me']
  const account = ['en', 'fr'].flatMap((l) => ['orders', 'saved', 'messages', 'details', 'security', 'data'].map((p) => `/${l}/account?part=${p}`))
  const found: string[] = []
  for (const [who, paths] of [[owner, panel.map((p) => `/staff${p}`)], [customer, [...account, state.order.link, state.order.link.replace('/en/', '/fr/')]]] as const) {
    for (const path of paths) {
      const name = path.replace(/#.*/, '').replace(/\?id=[\w-]{30,}/, '').replace(/\W+/g, '-')
      await go(who, path)
      await who.waitForLoadState('networkidle')
      const { violations } = await new AxeBuilder({ page: who }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
      found.push(...violations.map((v) => `${name} ${v.id}: ${v.nodes[0]!.target.join()}`))
      const text = await who.locator('main').innerText()
      if (/undefined|NaN|\[object|One moment|Un instant/.test(text)) found.push(`${name} shows a broken value`)
      if (/did not work|did not answer|a lot at once/.test(text)) found.push(`${name} shows an error`)
      await shot(who, `22-wide${name}`)
      for (const width of [320, 390]) {
        await who.setViewportSize({ width, height: 780 })
        const over = await who.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        if (over > 0) found.push(`${name} is ${over} px too wide at ${width}`)
        // Tables that stack on a phone show every column and button.
        await who.locator('details').evaluateAll((all) => all.forEach((d) => { (d as HTMLDetailsElement).open = true }))
        const cut = await who.locator('.table').evaluateAll((all) => all.filter((t) => t.scrollWidth > t.clientWidth + 1).length)
        if (cut) found.push(`${name} has a table that is cut off at ${width}`)
      }
      const small = await new AxeBuilder({ page: who }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
      found.push(...small.violations.map((v) => `${name} on a phone, ${v.id}: ${v.nodes[0]!.target.join()}`))
      await shot(who, `22-phone${name}`)
      await who.setViewportSize({ width: 1280, height: 720 })
    }
  }
  expect(found).toEqual([])
})

test('23 customer: a copy of the data, then the account is deleted; the owner forgets the guest', async () => {
  const { customer, owner } = pages
  await go(customer, '/en/account?part=data')
  const [download] = await Promise.all([customer.waitForEvent('download'), customer.getByRole('link', { name: 'Download my data' }).click()])
  const text = readFileSync(await download.path(), 'utf8')
  for (const word of [state.customer.email, state.order.number, state.pickup.number, 'letter box', '12 rue des Pins']) expect(text).toContain(word)
  expect(text).not.toMatch(/password_hash|totp_secret|salt/)
  const del = async (password: string) => {
    await customer.getByLabel('Your password now').fill(password)
    await customer.getByRole('button', { name: 'Delete my account' }).click()
    await customer.locator('dialog.sure[open]').getByRole('button', { name: 'Delete my account' }).click()
  }
  await del('not my password')
  await expect(customer.getByText('The password you have now is not right.')).toBeVisible()
  await del(state.customer.password)
  await expect(customer.getByText('Your account is deleted.')).toBeVisible()
  await signIn(customer, '/en/sign-in', state.customer)
  await expect(customer.getByText('The email address or the password is not right.')).toBeVisible()
  await go(owner, `/staff/customers?search=${state.customer.email}`)
  await expect(owner.getByText('Nobody found.')).toBeVisible()
  const forget = async (email: string) => {
    await owner.getByLabel('Email address').fill(email)
    await owner.getByRole('button', { name: 'Delete the data' }).click()
    await owner.locator('dialog.sure[open]').getByRole('button', { name: 'Delete it' }).click()
  }
  const luc = `luc-${state.tag}@example.com`
  await forget(luc)
  await expect(owner.getByText(`Everything about ${luc} is deleted.`)).toBeVisible()
  await forget(luc)
  await expect(owner.getByText('There is nothing about this address.')).toBeVisible()
  await openOrder(owner, state.guest.number)
  await expect(owner.getByText('Personal data deleted')).toBeVisible()
})

test('24 owner puts everything back; nothing went wrong quietly', async () => {
  const { owner, staff, visitor } = pages
  await go(owner, `/staff/product?id=${own()}`)
  await owner.getByRole('button', { name: 'Delete this product' }).click()
  await owner.locator('dialog.sure[open]').getByRole('button', { name: 'Delete it' }).click()
  await expect(owner.getByText('Orders name this product. Hide it instead')).toBeVisible()
  await owner.getByRole('checkbox', { name: 'Hangs on the wall' }).uncheck()
  await owner.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(owner)
  await usual(owner)
  for (const c of [code(), `${code()}-20`]) {
    await expect(owner.getByRole('button', { name: `Switch on ${c}`, exact: true })).toBeVisible()
  }
  await go(owner, '/staff/people')
  const row = owner.locator('tr', { hasText: state.staff.email })
  await expect(row).toBeVisible()
  // Also helpers of runs that were stopped half way.
  const active = owner.locator('tr', { hasText: /(staff-\w+|customer)@example\.com/ }).getByRole('button', { name: 'Switch off' })
  for (let n = await active.count(); n > 0; n--) {
    await active.first().click()
    await owner.locator('dialog.sure[open]').getByRole('button', { name: 'Switch off' }).click()
    await expect(active).toHaveCount(n - 1)
  }
  await expect(row.getByRole('button', { name: 'Switch on' })).toBeVisible()
  await go(staff, '/staff/orders')
  await expect(staff.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await go(visitor, '/en')
  await expect(card(visitor, 'brant')).toContainText('$129.00')
  await expect(card(visitor, own())).toHaveCount(0)
  for (const [who, s] of Object.entries(seen)) {
    // Refused requests belong to the walk: wrong passwords, closed doors, wrong codes.
    expect(s.problems.filter((p) => !/status of 4\d\d|checkout\.stripe|js\.stripe|stripe\.com/.test(p)), who).toEqual([])
    expect(s.outside.filter((u) => !u.startsWith('https://checkout.stripe.com/')), who).toEqual([])
  }
})
