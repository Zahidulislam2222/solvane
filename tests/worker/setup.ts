import { applyD1Migrations } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach } from 'vitest'
import { setLive, STANDARD } from '../../shared/live'

const { DB, MIGRATIONS } = env as unknown as { DB: D1Database; MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }
await applyD1Migrations(DB, MIGRATIONS)
const { sql: LAST_OWNER } = (await DB.prepare("SELECT sql FROM sqlite_master WHERE name = 'account_last_owner_gone'").first<{ sql: string }>())!
beforeEach(async () => {
  setLive(STANDARD)
  // The last owner can only leave a test database without this rule.
  await DB.prepare('DROP TRIGGER IF EXISTS account_last_owner_gone').run()
  await DB.batch(['mail', 'refund', 'return_request', 'order_note', 'review', 'order_line_part', 'order_line', 'orders', 'account', 'thread', 'code', 'activity', 'stripe_event', 'notice', 'counter',
    'guide_spend', 'stock_change', 'stock_alert', 'stock', 'shop_rules', 'own_product', 'photo', 'sign_in_try']
    .map((table) => DB.prepare(`DELETE FROM ${table}`)))
  await DB.prepare(LAST_OWNER).run()
})
