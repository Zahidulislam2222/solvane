import { expect, test } from '@playwright/test'
import { card, openFromWall, watch } from './help'

test('a frame opens in place and closes back into its frame, with the focus on it', async ({ page }) => {
  const seen = watch(page)
  await openFromWall(page, 'wren')
  await expect(page).toHaveURL(/\/en\/products\/wren$/)
  await expect(page).toHaveTitle(/^Wren/)
  await expect(card(page, 'wren')).toHaveClass(/is-empty/)
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog.opened')).toHaveCount(0)
  await expect(page).toHaveURL(/\/en$/)
  await expect(card(page, 'wren').locator('.frame')).toBeFocused()
  await expect(card(page, 'wren')).not.toHaveClass(/is-empty/)

  await card(page, 'wren').locator('.frame').press('Enter')
  await expect(page.locator('dialog.opened')).toHaveAttribute('data-phase', 'open', { timeout: 20_000 })
  await page.goBack()
  await expect(page.locator('dialog.opened')).toHaveCount(0)
  await page.goForward()
  await expect(page.getByRole('heading', { level: 1, name: 'Wren' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Take it off the wall.' })).toBeVisible()
  expect(seen.problems).toEqual([])
})

test('the picture leaves its frame soon after the click, even when no 3D file arrives (A1)', async ({ page }) => {
  await page.route('**/models/**', () => { /* never answers */ })
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  const times = await page.evaluate(async () => {
    const link = document.querySelector<HTMLElement>('[data-product=brant] .frame')!
    const start = performance.now()
    link.click()
    let moved = 0
    let placed = ''
    for (;;) {
      await new Promise(requestAnimationFrame)
      const flight = document.querySelector<HTMLElement>('.opened .flight')
      const now = flight ? getComputedStyle(flight).transform : ''
      // Standing at the start position is not yet a movement.
      if (!placed) placed = now
      else if (!moved && now !== placed) moved = performance.now() - start
      // A very slow computer can draw nothing between the start and the end. Then the end is the first movement.
      if (document.querySelector('.opened[data-phase=open]')) return { moved: moved || performance.now() - start, done: performance.now() - start }
      if (performance.now() - start > 5000) return { moved, done: Infinity }
    }
  })
  expect(times.moved).toBeGreaterThan(0)
  // Only a guard against a big slowdown: test browsers draw by software. The real limit of A1 (100 ms) is measured
  // on a graphics card with tools/first-movement.mjs, not proven here.
  console.log(`moved after ${Math.round(times.moved)} ms, open after ${Math.round(times.done)} ms`)
  expect(times.moved).toBeLessThan(500)
  // Waiting for the file that never comes would take 8 seconds (loadTimeoutMs).
  expect(times.done).toBeLessThan(2500)
})

test('Back in the very moment the address changes still closes the product', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  // Only a very slow device shows it: at normal speed the page catches up in time.
  const slow = await page.context().newCDPSession(page)
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 12 })
  for (const id of ['tern', 'wren', 'brant']) {
    await page.evaluate(async (product) => {
      const push = history.pushState.bind(history)
      // Straight after the address was written, before the page could draw it.
      history.pushState = (...args) => { push(...args); history.pushState = push; setTimeout(() => history.back(), 20) }
      document.querySelector<HTMLElement>(`[data-product=${product}] .frame`)!.click()
    }, id)
    await page.waitForTimeout(3000)
    await expect(page.locator('dialog.opened')).toHaveCount(0)
    await expect(page).toHaveURL(/\/en$/)
    await expect(card(page, id)).not.toHaveClass(/is-empty/)
  }
})

test('closing during the flight works', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await card(page, 'tern').locator('.frame').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog.opened')).toHaveCount(0)
  await expect(page).toHaveURL(/\/en$/)
  await openFromWall(page, 'tern')
})

test('with reduced motion nothing flies', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  const moved = await page.evaluate(async () => {
    document.querySelector<HTMLElement>('[data-product=brant] .frame')!.click()
    let any = false
    const end = performance.now() + 500
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame)
      const f = document.querySelector('.opened .flight')
      if (f && getComputedStyle(f).transform !== 'none') any = true
    }
    return any
  })
  expect(moved).toBe(false)
  await expect(page.locator('dialog.opened')).toBeVisible()
})

test('filters live in the address and the light filter shows a fitting lens', async ({ page }) => {
  const seen = watch(page)
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await page.getByLabel('Light', { exact: true }).selectOption('flat')
  await expect(page).toHaveURL(/light=flat/)
  await expect(page.locator('.card')).toHaveCount(2)
  await expect(page.locator('.filter-count')).toHaveText('2 products')
  await page.getByLabel('Type').selectOption('sunglasses')
  await expect(page.getByText('Nothing on the wall fits all of this.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear the filters' }).click()
  await expect(page.locator('.card')).toHaveCount(6)
  await page.goto('/en?type=goggles&width=wide')
  await expect(page.locator('.card')).toHaveCount(1)
  // A filter survives opening and closing a product.
  await card(page, 'fulmar').locator('.frame').click()
  await expect(page.locator('dialog.opened')).toHaveAttribute('data-phase', 'open', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page).toHaveURL(/type=goggles&width=wide/)
  // The finished HTML knows nothing of the address. The page must still start without throwing anything away.
  await page.goto('/en/products/fulmar?lens=fulmar-lens-moss&frame=fulmar-frame-ink&strap=fulmar-strap-ink')
  await page.waitForSelector('html[data-ready]')
  expect(seen.problems).toEqual([])
})

test('a colour picked on the wall is the colour that opens, and "+" adds it without leaving (A20)', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  const brant = card(page, 'brant')
  await brant.locator('.swatches label').nth(1).click()
  await brant.getByRole('button', { name: /^Add Brant to the cart/ }).click()
  await expect(page.locator('.drawer')).toBeVisible()
  await expect(page.locator('.drawer .lines li')).toHaveCount(1)
  await expect(page).toHaveURL(/\/en$/)
  await page.keyboard.press('Escape')
  await brant.locator('.frame').click()
  await expect(page).toHaveURL(/colour=brant-/)
  // The builder needs choices, so it has no "+".
  await expect(card(page, 'fulmar').locator('.quick-add')).toHaveCount(0)
})
