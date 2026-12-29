import { expect, type Page } from '@playwright/test'
import sharp from 'sharp'

export const LANGUAGES = ['en', 'fr'] as const
export const card = (page: Page, id: string) => page.locator(`[data-product="${id}"]`)
/** Name and address of the person, which every order needs. */
export async function fillWho(page: Page) {
  await page.locator('#name').fill('Test Person')
  await page.locator('#email').fill('test@example.com')
}
export const stage = (page: Page) => page.locator('.stage-view')

/** Collects everything that must never happen quietly: script errors, blocked content, requests to other sites. */
export function watch(page: Page) {
  const problems: string[] = []
  const outside: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
  page.on('request', (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && u.hostname !== 'localhost') outside.push(r.url()) })
  return { problems, outside }
}

export async function openFromWall(page: Page, id: string, path = '/en') {
  await page.goto(path)
  await page.waitForSelector('html[data-ready]')
  await card(page, id).locator('.frame').click()
  await expect(page.locator('dialog.opened')).toHaveAttribute('data-phase', 'open', { timeout: 20_000 })
}
export async function drawn(page: Page) {
  await expect(stage(page)).toHaveAttribute('data-state', 'drawn', { timeout: 20_000 })
}
/** Skips the hint turn, so the model stands still. */
export const noHint = (page: Page) => page.addInitScript(() => sessionStorage.setItem('solvane-turn-hint', '1'))

/** Share of pixels that clearly differ, and the largest difference of the average colour. */
export async function difference(a: Buffer, b: Buffer, limit = 40) {
  const [x, y] = await Promise.all([a, b].map((f) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })))
  if (x!.info.width !== y!.info.width || x!.info.height !== y!.info.height) throw new Error('different sizes')
  let far = 0
  for (let i = 0; i < x!.data.length; i += 3) {
    if (Math.max(...[0, 1, 2].map((c) => Math.abs(x!.data[i + c]! - y!.data[i + c]!))) > limit) far++
  }
  return far / (x!.info.width * x!.info.height)
}
export const still = async (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
