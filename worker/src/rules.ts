import * as z from 'zod'
import { allSkus, LENSES, PRODUCTS } from '../../shared/catalogue'
import { publicRules, setLive, STANDARD_RULES, type OwnProduct, type Rules } from '../../shared/live'
import { shop } from './env'

const text = (most: number) => z.strictObject({ en: z.string().trim().max(most), fr: z.string().trim().max(most) })
const cents = z.int().min(100).max(1_000_000)
const productText = z.strictObject({ line: z.string().trim().min(1).max(160), about: z.string().trim().min(1).max(900) })
const ids = PRODUCTS.map((p) => p.id)
const known = (list: string[]) => (o: Record<string, unknown>) => Object.keys(o).every((k) => list.includes(k))

export const rulesSchema: z.ZodType<Rules> = z.strictObject({
  open: z.boolean(), closedNote: text(300), banner: z.strictObject({ on: z.boolean(), text: text(200) }),
  prices: z.record(z.string(), cents).refine(known(ids)),
  extras: z.record(z.string(), z.int().min(0).max(100_000)).refine(known(allSkus())),
  hidden: z.array(z.enum(ids as [string, ...string[]])).max(ids.length),
  texts: z.record(z.string(), z.strictObject({ en: productText, fr: productText })).refine(known(ids)),
  offer: z.strictObject({ on: z.boolean(), price: cents }),
  delivery: z.strictObject({
    fees: z.record(z.string(), z.int().min(0).max(100_000)).refine((o) => Object.keys(o).sort().join() === shop.delivery.zones.map((x) => x.id).sort().join()),
    freeFrom: z.int().min(0).max(10_000_000),
  }),
  pickup: text(300), returnDays: z.int().min(0).max(shop.personalDataDays), lowStock: z.int().min(0).max(1000),
  reviews: z.boolean(), staffRefunds: z.boolean(), twoStepForTeam: z.boolean(),
})

const slug = z.string().regex(/^x-[a-z0-9-]{1,40}$/)
export const ownProductSchema: z.ZodType<OwnProduct> = z.strictObject({
  id: slug, type: z.enum(['sunglasses', 'goggles']), shown: z.boolean(), price: cents, overGlasses: z.boolean(),
  uses: z.array(z.enum(['everyday', 'driving', 'snow'])).min(1).max(3),
  names: z.strictObject(Object.fromEntries(['en', 'fr'].map((l) => [l, z.strictObject({
    name: z.string().trim().min(1).max(40), kind: z.string().trim().min(1).max(60), line: z.string().trim().min(1).max(160), about: z.string().trim().min(1).max(900),
  })])) as unknown as { en: z.ZodType<OwnProduct['names']['en']>; fr: z.ZodType<OwnProduct['names']['fr']> }),
  size: z.strictObject({
    frameWidth: z.int().min(90).max(220), lensWidth: z.int().min(20).max(200), lensHeight: z.int().min(20).max(130), bridge: z.int().min(0).max(40), temple: z.int().min(0).max(170),
  }),
  choices: z.array(z.strictObject({
    sku: slug, name: z.strictObject({ en: z.string().trim().min(1).max(40), fr: z.string().trim().min(1).max(40) }),
    lens: z.enum(Object.keys(LENSES) as [keyof typeof LENSES, ...(keyof typeof LENSES)[]]),
    colour: z.string().regex(/^#[0-9a-f]{6}$/), photos: z.array(z.uuid()).min(1).max(6),
  })).min(1).max(shop.ownColours).refine((all) => new Set(all.map((c) => c.sku)).size === all.length),
}).refine((p) => p.choices.every((c) => c.sku.startsWith(`${p.id}-`)))

/** Reads what the owner changed. Every price in this request then uses it. A setting that a new version added gets its standard value. */
export async function loadShop(db: D1Database): Promise<{ rules: Rules; version: number }> {
  const [saved, own] = await db.batch<{ value: string; version: number }>([
    db.prepare('SELECT version, value FROM shop_rules ORDER BY version DESC LIMIT 1'),
    db.prepare('SELECT value FROM own_product ORDER BY created_at'),
  ])
  const row = saved!.results[0]
  const rules = row ? { ...STANDARD_RULES, ...JSON.parse(row.value) as Partial<Rules> } : STANDARD_RULES
  setLive({ rules: publicRules(rules), own: own!.results.map((r) => JSON.parse(r.value) as OwnProduct) })
  return { rules, version: row?.version ?? 0 }
}
/** Saves only on top of the version the owner was looking at, so two owners cannot undo each other without noticing. */
export async function saveRules(db: D1Database, rules: Rules, seen: number, who: string, now: number) {
  const row = await db.prepare(`INSERT INTO shop_rules (version, value, who, created_at) SELECT ?1 + 1, ?2, ?3, ?4
    WHERE (SELECT COALESCE(MAX(version), 0) FROM shop_rules) = ?1 RETURNING version`).bind(seen, JSON.stringify(rules), who, now).first<{ version: number }>()
  return row?.version ?? null
}

type CodeRow = { code: string; kind: 'percent' | 'amount'; value: number; min: number; starts_at: number; ends_at: number | null; max_uses: number | null; uses: number; active: number }
export const cleanCode = (typed: string) => typed.trim().toUpperCase().replace(/\s+/g, '')
/** A code that counts right now, or the reason why it does not. `attempt`: someone who came back from the payment page holds the last use themself. */
export async function findCode(db: D1Database, typed: string, goods: number, now: number, attempt: string | null = null) {
  const row = await db.prepare('SELECT * FROM code WHERE code = ?').bind(cleanCode(typed)).first<CodeRow>()
  if (!row || !row.active || row.starts_at > now) return { code: null, problem: 'unknown' as const }
  if (row.ends_at && row.ends_at <= now) return { code: null, problem: 'over' as const }
  const held = async () => attempt !== null && await db.prepare("SELECT 1 FROM orders WHERE attempt_id = ? AND code = ? AND state = 'waiting'").bind(attempt, row.code).first() !== null
  if (row.max_uses && row.uses >= row.max_uses && !(await held())) return { code: null, problem: 'used-up' as const }
  if (goods < row.min) return { code: null, problem: 'minimum' as const, min: row.min }
  return { code: { code: row.code, kind: row.kind, value: row.value, min: row.min }, problem: null }
}
