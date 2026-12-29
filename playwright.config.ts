import { defineConfig, devices } from '@playwright/test'

const port = process.env.PORT ?? '8788'
/** SITE=https://... runs the real payment against the test site instead of this computer. */
const site = process.env.SITE
/** Software drawing: the same picture on every computer, no graphics card needed. */
const software = { launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } }

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: 'test-results',
  // One at a time: 3D drawing in software is heavy, and parallel runs would measure each other.
  workers: 1,
  timeout: 90_000,
  // Answers can take seconds when the computer is busy. Speed itself is measured in builder.spec.ts and by the sizes.
  expect: { timeout: 12_000 },
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: { baseURL: site ?? `http://localhost:${port}`, trace: 'retain-on-failure' },
  webServer: site ? undefined : { command: 'node tools/browser-server.mjs', url: `http://localhost:${port}/api/health`, timeout: 240_000, reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'desktop', testIgnore: ['phone.spec.ts', 'other-browsers.spec.ts', 'real-payment.spec.ts'], use: { ...devices['Desktop Chrome'], ...software } },
    { name: 'phone', testMatch: ['phone.spec.ts', 'stage.spec.ts'], use: { ...devices['Pixel 7'], ...software } },
    { name: 'firefox', testMatch: 'other-browsers.spec.ts', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testMatch: 'other-browsers.spec.ts', use: { ...devices['iPhone 15'] } },
    ...(process.env.REAL_STRIPE ? [{ name: 'real-payment', testMatch: 'real-payment.spec.ts', use: { ...devices['Desktop Chrome'], ...software } }] : []),
  ],
})
