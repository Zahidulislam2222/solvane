import { expect, test } from '@playwright/test'
import { drawn, noHint, stage } from './help'

test('the buy button is always visible and covers no control on a small phone (A20)', async ({ page }) => {
  for (const [width, height] of [[360, 640], [412, 839]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto('/fr/products/fulmar')
    await page.waitForSelector('html[data-ready]')
    await expect(page.locator('.buy-button')).toBeInViewport({ ratio: 1 })
    // Every part can be scrolled free of the bar and tapped.
    for (const option of await page.locator('.builder .option').all()) {
      await option.scrollIntoViewIfNeeded()
      await option.tap()
    }
    await expect(page.locator('.buy-button')).toBeInViewport({ ratio: 1 })
    // Also where people read the size and the facts.
    for (const place of ['.size-list', '.facts']) {
      await page.locator(place).last().scrollIntoViewIfNeeded()
      await expect(page.locator('.buy-button'), place).toBeInViewport({ ratio: 1 })
    }
  }
})

test('the keyboard never lands on something hidden behind the buy bar (A14)', async ({ page }) => {
  await page.goto('/en/products/fulmar')
  await page.waitForSelector('html[data-ready]')
  const hidden: string[] = []
  for (let i = 0; i < 45; i++) {
    await page.keyboard.press('Tab')
    const name = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement
      const bar = document.querySelector('.buy')!
      if (e === document.body || bar.contains(e)) return null
      const [a, b] = [(e.closest('label') ?? e).getBoundingClientRect(), bar.getBoundingClientRect()]
      // Further down the page, the bar has scrolled away with its product.
      return a.top >= b.top - 1 && a.bottom <= b.bottom + 1 && a.height > 0 ? e.outerHTML.slice(0, 120) : null
    })
    if (name) hidden.push(name)
  }
  expect(hidden).toEqual([])
})

test('a finger moving up scrolls the page, a finger moving sideways turns the product (A3)', async ({ page, context }) => {
  await noHint(page)
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  await page.locator('[data-product=tern] .frame').tap()
  await drawn(page)
  const touch = await context.newCDPSession(page)
  const box = (await stage(page).boundingBox())!
  const swipe = async (dx: number, dy: number) => {
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (let i = 1; i <= 10; i++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }] })
      await page.waitForTimeout(16)
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const scrolled = () => page.locator('dialog.opened').evaluate((e) => e.scrollTop)
  await swipe(140, 0)
  await expect(page.locator('.stage-position')).not.toHaveText('Front, turned left')
  expect(await scrolled()).toBe(0)
  await swipe(0, -120)
  await expect.poll(scrolled).toBeGreaterThan(40)
})

test('touch targets are at least 24 px, main ones 44 px', async ({ page }) => {
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  const small = await page.locator('button, a, input, select').evaluateAll((all) => all.filter((e) => {
    const box = (e.closest('label') ?? e).getBoundingClientRect()
    return box.width > 0 && !e.classList.contains('skip') && (box.height < 43.5 || box.width < 24)
  }).map((e) => e.outerHTML.slice(0, 100)))
  expect(small).toEqual([])
})
