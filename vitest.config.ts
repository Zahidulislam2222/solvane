import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

// Only `npm run guide:check` asks the real AI, which costs money. Every other run has no key at all.
const live: Record<string, string> = process.env.GUIDE_LIVE === '1'
  ? { GUIDE_LIVE: '1', GUIDE_ONLY: process.env.GUIDE_ONLY ?? '', ANTHROPIC_API_KEY: readFileSync('.dev.vars', 'utf8').match(/^ANTHROPIC_API_KEY=(.+)$/m)![1]! } : {}

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], environment: 'node' } },
      {
        plugins: [cloudflareTest(async () => ({
          main: './worker/src/index.ts',
          miniflare: {
            compatibilityDate: '2026-12-01',
            compatibilityFlags: ['nodejs_compat'],
            d1Databases: ['DB'],
            bindings: {
              MIGRATIONS: await readD1Migrations('./migrations'),
              SITE_URL: 'https://shop.test', SITE_ENV: 'test',
              // Invented values with the right shape. They open nothing.
              STRIPE_SECRET_KEY: ['sk', 'test', 'fakefakefake'].join('_'), STRIPE_WEBHOOK_SECRET: ['whsec', 'fakefakefake'].join('_'),
              ORDER_TOKEN_SECRET: 'only-for-tests-'.repeat(3), ACCOUNT_SECRET: 'also-only-for-tests-'.repeat(2), ...live,
            },
          },
        }))],
        test: { name: 'worker', include: ['tests/worker/**/*.test.ts'], setupFiles: ['tests/worker/setup.ts'],
          // These packages use old-style modules; the Workers runtime needs them bundled.
          deps: { optimizer: { ssr: { enabled: true, include: ['@anthropic-ai/sdk', '@anthropic-ai/sdk/helpers/zod', 'stripe'] } } } },
      },
    ],
  },
})
