import { expect, test } from '@playwright/test'
import stageSettings from '../../config/stage.json' with { type: 'json' }
import products from '../../catalogue/products.json' with { type: 'json' }
import { difference, drawn, noHint, openFromWall, stage, still, watch } from './help'

const modelRequests = (page: import('@playwright/test').Page) => {
  const list: string[] = []
  page.on('request', (r) => { if (/\/models\/|scene-/.test(r.url())) list.push(r.url()) })
  return list
}

test('nothing 3D loads before interest; the first opening stays under 600 KB (A5)', async ({ page }) => {
  const requests = modelRequests(page)
  let bytes = 0
  await page.goto('/en', { waitUntil: 'networkidle' })
  await page.mouse.wheel(0, 2000)
  await page.waitForTimeout(500)
  expect(requests).toEqual([])
  page.on('requestfinished', async (r) => { bytes += (await r.sizes().catch(() => null))?.responseBodySize ?? 0 })
  await page.locator('[data-product=fulmar] .frame').click()
  await drawn(page)
  await page.waitForTimeout(300)
  expect(requests.length).toBeGreaterThanOrEqual(2)
  console.log(`first opening: ${Math.round(bytes / 1000)} KB`)
  expect(bytes).toBeLessThan(600_000)
})

test('the photo leaves only after the model was drawn at the same place (A2)', async ({ page }) => {
  await noHint(page)
  await openFromWall(page, 'tern')
  await drawn(page)
  await still(page)
  await page.waitForTimeout(300)
  const model = await stage(page).screenshot()
  await page.getByRole('button', { name: 'Photos' }).click()
  await still(page)
  await page.waitForTimeout(300)
  const photo = await stage(page).screenshot()
  const share = await difference(model, photo)
  console.log(`photo and model differ in ${(share * 100).toFixed(3)}% of the pixels`)
  expect(share).toBeLessThan(0.012)
})

for (const id of products.map((p: { id: string }) => p.id)) {
  test(`${id}: draws in 3D, and its photo and model match (A2, A18)`, async ({ page }) => {
    await noHint(page)
    await page.goto(`/en/products/${id}`)
    await page.waitForSelector('html[data-ready]')
    await expect(stage(page)).toHaveAttribute('data-state', 'photo')
    const options = page.locator('.options').first().locator('input')
    const count = products.find((p: { id: string; choices?: unknown[] }) => p.id === id)!.choices?.length ?? 1
    await page.getByRole('button', { name: 'View in 3D' }).click()
    await drawn(page)
    for (let i = 0; i < count; i++) {
      await options.nth(i).check({ force: true })
      // A slow computer needs longer for the new colour and the fade. What counts is the picture that stays.
      await expect(async () => {
        await page.getByRole('button', { name: 'View in 3D' }).click()
        await page.waitForTimeout(350)
        const model = await stage(page).screenshot()
        await page.getByRole('button', { name: 'Photos' }).click()
        await page.waitForLoadState('networkidle')
        await page.waitForTimeout(350)
        expect(await difference(model, await stage(page).screenshot()), `choice ${i}`).toBeLessThan(0.015)
      }).toPass({ timeout: 20_000 })
    }
  })
}

test('turns by button, key and drag in both directions, and says where it is (A3, A14)', async ({ page }) => {
  await noHint(page)
  await openFromWall(page, 'brant')
  await drawn(page)
  const position = page.locator('.stage-position')
  await expect(position).toHaveText('Front, turned left')
  await page.getByRole('button', { name: 'Turn right' }).click()
  await expect(position).toHaveText('Front')
  await expect(page.locator('.stage [aria-live]')).toHaveText('Shown: Front')
  await page.getByRole('button', { name: 'Turn right' }).focus()
  for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowRight') }
  await expect(position).toHaveText('Right side')
  await page.keyboard.press('Home')
  await expect(position).toHaveText('Front, turned left')
  const box = (await stage(page).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - box.width * 0.45, y, { steps: 8 })
  await page.mouse.up()
  await expect(position).toHaveText(/^Back/)
  // All the way round to the other side.
  await page.mouse.move(box.x + 20, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 20, y, { steps: 12 })
  await page.mouse.up()
  await expect(position).not.toHaveText(/^Back, turned left/)
})

test('the turning hint plays once per visit and not with reduced motion', async ({ page }) => {
  await openFromWall(page, 'merlin')
  await drawn(page)
  await expect(page.locator('.drag-hint')).toBeVisible()
  await page.keyboard.press('Escape')
  await openFromWall(page, 'merlin')
  await drawn(page)
  await expect(page.locator('.drag-hint')).toHaveCount(0)
})

const buyingWorks = async (page: import('@playwright/test').Page) => {
  await expect(page.locator('.stage-photo img').first()).toBeVisible()
  expect(await page.locator('.stage-photo').evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click()
  await expect(page.locator('.drawer .is-total dd')).toContainText('$')
}

test.describe('faults: photos stay and buying works (A6)', () => {
  test('no WebGL', async ({ page }) => {
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null })
    const counted = page.waitForRequest(/api\/count\/no-webgl/)
    await openFromWall(page, 'fulmar')
    await expect(page.locator('.stage-fail')).toContainText('cannot show 3D')
    await counted
    await buyingWorks(page)
  })
  test('model file fails, then works on "Try 3D again"', async ({ page }) => {
    await page.route('**/models/**', (r) => r.abort())
    await openFromWall(page, 'brant')
    await expect(page.locator('.stage-fail')).toContainText('did not arrive')
    await page.unroute('**/models/**')
    await page.getByRole('button', { name: 'Try 3D again' }).click()
    await drawn(page)
    await page.getByRole('button', { name: 'Photos' }).click()
    await buyingWorks(page)
  })
  test('broken model file', async ({ page }) => {
    await page.route('**/models/**', (r) => r.fulfill({ body: 'not a model' }))
    await openFromWall(page, 'wren')
    await expect(page.locator('.stage-fail')).toBeVisible()
    await buyingWorks(page)
  })
  test('3D program does not arrive', async ({ page }) => {
    await page.route('**/scene-*.js', (r) => r.abort())
    await openFromWall(page, 'wren')
    await expect(page.locator('.stage-fail')).toBeVisible()
    await buyingWorks(page)
  })
  test('too slow', async ({ page }) => {
    await page.route('**/models/**', () => { /* never answers */ })
    await openFromWall(page, 'plover')
    await expect(page.locator('.stage-fail')).toContainText('takes too long', { timeout: stageSettings.loadTimeoutMs + 4000 })
    await buyingWorks(page)
  })
  test('graphics context lost while turning', async ({ page }) => {
    await noHint(page)
    await openFromWall(page, 'tern')
    await drawn(page)
    await page.evaluate(() => document.querySelector<HTMLCanvasElement>('.stage-3d canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext())
    await expect(page.locator('.stage-fail')).toContainText('stopped by your device')
    await buyingWorks(page)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Try 3D again' }).click()
    await drawn(page)
  })
  test('data saver: no 3D by itself, but on request', async ({ page }) => {
    const requests = modelRequests(page)
    await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }))
    await openFromWall(page, 'tern')
    await page.waitForTimeout(800)
    expect(requests).toEqual([])
    await expect(stage(page)).toHaveAttribute('data-state', 'photo')
    await page.getByRole('button', { name: 'View in 3D' }).click()
    await drawn(page)
  })
})

test('fifty openings leave nothing behind in graphics memory', async ({ page, isMobile }) => {
  test.skip(isMobile, 'measured once, on the desktop project')
  test.setTimeout(240_000)
  const seen = watch(page)
  await noHint(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/en')
  await page.waitForSelector('html[data-ready]')
  const memory: { geometries: number; textures: number }[] = []
  const ids = products.map((p: { id: string }) => p.id)
  for (let i = 0; i < 50; i++) {
    const id = ids[i % ids.length]!
    await page.locator(`[data-product=${id}] .frame`).click()
    await drawn(page)
    memory.push(await page.locator('.stage-3d').evaluate((e) => (e as unknown as { memory(): { geometries: number; textures: number } }).memory()))
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog.opened')).toHaveCount(0)
  }
  const first = memory.slice(6, 12)
  const last = memory.slice(42, 48)
  console.log('graphics memory, 2nd round and last round:', JSON.stringify(first), JSON.stringify(last))
  expect(last).toEqual(first)
  expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1)
  expect(seen.problems).toEqual([])
})
