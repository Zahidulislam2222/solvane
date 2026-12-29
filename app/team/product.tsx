import { useState } from 'react'
import { Link } from 'react-router'
import { PART_KINDS, PRODUCTS, type Product } from '../../shared/catalogue'
import type { OwnProduct } from '../../shared/live'
import { namesOf, partName } from '../../shared/naming'
import { NAMES } from '../../content/names'
import { useQuery } from '../lib/browser'
import { useShop } from '../lib/shop'
import { Field, TextField } from '../ui/form'
import { cash, cents, dollars, Page, Problem, teamMeta, useRules, useTeam } from './kit'
import { OwnForm } from './own-form'

export const meta = () => teamMeta('Product')
const back = <Link to="/staff/products">All products</Link>

export default function ProductPage() {
  useShop()
  const [query] = useQuery()
  const id = query.get('id')
  const built = PRODUCTS.find((p) => p.id === id)
  if (query.get('new')) return <Page title="Add a product" back={back}><OwnForm first={null} /></Page>
  if (built) return <Built product={built} />
  return id ? <Own id={id} /> : <Page title="Product" back={back} ready={false} />
}
function Own({ id }: { id: string }) {
  const { data, error } = useTeam<{ own: OwnProduct[] }>('/products')
  const found = data?.own.find((p) => p.id === id)
  return <Page title={found?.names.en.name ?? 'Product'} back={back} ready={Boolean(found)} error={data && !found ? 'not-found' : error}>{found && <OwnForm first={found} />}</Page>
}

function Built({ product }: { product: Product }) {
  const { rules, busy, error, saved, save } = useRules()
  const names = NAMES.en.product[product.id as keyof typeof NAMES.en.product]
  return (
    <Page title={names.name} back={back} ready={Boolean(rules)} error={error}>
      {rules && <BuiltForm key={JSON.stringify(rules)} product={product} rules={rules} busy={busy} save={save} />}
      <Problem code={error} /><p role="status">{saved && 'Saved. The shop shows it now.'}</p>
    </Page>
  )
}
function BuiltForm({ product: p, rules, busy, save }: { product: Product; rules: NonNullable<ReturnType<typeof useRules>['rules']>; busy: boolean; save: ReturnType<typeof useRules>['save'] }) {
  const parts = p.builder ? PART_KINDS.flatMap((k) => p.builder![k].map((x) => ({ kind: k, sku: x.sku, extra: x.extra }))) : []
  const [price, setPrice] = useState(dollars(rules.prices[p.id] ?? p.price))
  const [shown, setShown] = useState(!rules.hidden.includes(p.id))
  const [extras, setExtras] = useState<Record<string, string>>(Object.fromEntries(parts.map((x) => [x.sku, dollars(rules.extras[x.sku] ?? x.extra)])))
  const first = (l: 'en' | 'fr') => { const { line, about } = { ...namesOf(l, p.id), ...rules.texts[p.id]?.[l] }; return { line, about } }
  const [texts, setTexts] = useState({ en: first('en'), fr: first('fr') })
  const n = cents(price)
  const wrong = n === null || n < 100 ? 'Type a price of at least 1.00.' : null
  const wrongExtra = parts.some((x) => cents(extras[x.sku]!) === null)
  const emptyText = (['en', 'fr'] as const).some((l) => !texts[l].line.trim() || !texts[l].about.trim())
  const submit = () => {
    const prices = { ...rules.prices }
    if (n === p.price) delete prices[p.id]
    else prices[p.id] = n!
    const next = { ...rules.extras }
    for (const x of parts) { const v = cents(extras[x.sku]!)!; if (v === x.extra) delete next[x.sku]; else next[x.sku] = v }
    const same = (['en', 'fr'] as const).every((l) => texts[l].line.trim() === first(l).line && texts[l].about.trim() === first(l).about)
    const nextTexts = same ? rules.texts : { ...rules.texts, [p.id]: { en: { line: texts.en.line.trim(), about: texts.en.about.trim() }, fr: { line: texts.fr.line.trim(), about: texts.fr.about.trim() } } }
    void save({ prices, extras: next, texts: nextTexts, hidden: shown ? rules.hidden.filter((h) => h !== p.id) : [...new Set([...rules.hidden, p.id])] }, `${NAMES.en.product[p.id as 'brant'].name}: ${cash(n!)}${shown ? '' : ', hidden'}`)
  }
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!wrong && !wrongExtra && !emptyText) submit() }}>
      <label className="tick"><input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />Hangs on the wall</label>
      <Field id="price" label="Price in dollars, before tax" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} problem={wrong} hint={`Started at ${cash(p.price)}`} />
      {parts.length > 0 && <fieldset><legend>What each part adds to the price</legend><div className="grid-3">{parts.map((x) => <Field key={x.sku} id={x.sku} label={`${NAMES.en.part[x.kind]} ${partName('en', x.kind, x.sku, p.id)}`} inputMode="decimal" value={extras[x.sku]!} onChange={(e) => setExtras({ ...extras, [x.sku]: e.target.value })} problem={cents(extras[x.sku]!) === null ? 'Type an amount, or 0.' : null} />)}</div></fieldset>}
      {(['en', 'fr'] as const).map((l) => <fieldset key={l} className="stack"><legend>{l === 'en' ? 'English' : 'French'}</legend>
        <Field id={`line-${l}`} label="One line under the name" maxLength={160} lang={l} value={texts[l].line} onChange={(e) => setTexts({ ...texts, [l]: { ...texts[l], line: e.target.value } })} />
        <TextField id={`about-${l}`} label="Description" maxLength={900} lang={l} value={texts[l].about} onChange={(e) => setTexts({ ...texts, [l]: { ...texts[l], about: e.target.value } })} /></fieldset>)}
      {emptyText && <p className="problem">Every text is needed in both languages.</p>}
      <p><button className="button" disabled={busy || Boolean(wrong) || wrongExtra || emptyText}>Save</button></p>
    </form>
  )
}
