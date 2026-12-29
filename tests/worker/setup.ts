import { applyD1Migrations } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach } from 'vitest'

const { DB, MIGRATIONS } = env as unknown as { DB: D1Database; MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }
await applyD1Migrations(DB, MIGRATIONS)
beforeEach(async () => {
  await DB.batch(['email_job', 'order_line_part', 'order_line', 'orders', 'stripe_event', 'notice', 'counter', 'guide_spend', 'stock']
    .map((table) => DB.prepare(`DELETE FROM ${table}`)))
})
