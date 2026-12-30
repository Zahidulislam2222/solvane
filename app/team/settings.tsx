import { useState } from 'react'
import { Link } from 'react-router'
import shop from '../../config/shop.json'
import { WORDS } from '../../content/ui'
import type { Rules } from '../../shared/live'
import { Field, TextField } from '../ui/form'
import { cents, dollars, Page, Problem, teamMeta, useRules, when } from './kit'
import { settingsChange } from './words'

export const meta = () => teamMeta('Settings')

export default function Settings() {
  const { rules, history, busy, error, saved, save } = useRules()
  return (
    <Page title="Settings" ready={Boolean(rules)} error={error}>
      {rules && <Form key={history[0]?.version ?? 0} rules={rules} busy={busy} save={save} />}
      <Problem code={error} /><p role="status">{saved && 'Saved. The shop follows it now.'}</p>
      {history.length > 0 && <section><h2>Last changes</h2><p><Link to="/staff/activity">See what was changed</Link></p><ul className="history">{history.map((h) => <li key={h.version}><span className="quiet">{when(h.created_at)}</span> {h.who}</li>)}</ul></section>}
    </Page>
  )
}
function Form({ rules, busy, save }: { rules: Rules; busy: boolean; save: ReturnType<typeof useRules>['save'] }) {
  const [r, setR] = useState(rules)
  const [fees, setFees] = useState<Record<string, string>>(Object.fromEntries(Object.entries(rules.delivery.fees).map(([k, v]) => [k, dollars(v)])))
  const [free, setFree] = useState(dollars(rules.delivery.freeFrom))
  const [days, setDays] = useState(String(rules.returnDays))
  const [low, setLow] = useState(String(rules.lowStock))
  const both = (key: 'closedNote' | 'pickup', label: string, max: number) => (['en', 'fr'] as const).map((l) => <TextField key={l} id={`${key}-${l}`} label={`${label} (${l === 'en' ? 'English' : 'French'})`} lang={l} rows={2} maxLength={max} value={r[key][l]} onChange={(e) => setR({ ...r, [key]: { ...r[key], [l]: e.target.value } })} />)
  const tick = (key: 'open' | 'reviews' | 'staffRefunds' | 'twoStepForTeam', label: string) => <label className="tick"><input type="checkbox" checked={r[key]} onChange={(e) => setR({ ...r, [key]: e.target.checked })} />{label}</label>
  const whole = (t: string, max: number) => (/^\d+$/.test(t.trim()) && Number(t) <= max ? null : `A whole number up to ${max}.`)
  const wrongFee = Object.values(fees).some((f) => cents(f) === null) || cents(free) === null
  const wrongBanner = r.banner.on && !(r.banner.text.en.trim() && r.banner.text.fr.trim())
  const wrong = wrongFee || wrongBanner || whole(days, shop.personalDataDays) || whole(low, 1000)
  return (
    <form className="settings" onSubmit={(e) => {
      e.preventDefault()
      if (wrong) return
      const next = { ...r, delivery: { fees: Object.fromEntries(Object.entries(fees).map(([k, v]) => [k, cents(v)!])), freeFrom: cents(free)! }, returnDays: Number(days), lowStock: Number(low) }
      void save(next, settingsChange(rules, next))
    }}>
      <section><h2>Orders</h2>{tick('open', 'The shop takes orders')}<p className="quiet">Switch this off for holidays or stocktaking. People can still look around.</p>{!r.open && both('closedNote', 'What people read meanwhile', 300)}</section>
      <section><h2>Line at the top of the shop</h2><label className="tick"><input type="checkbox" checked={r.banner.on} onChange={(e) => setR({ ...r, banner: { ...r.banner, on: e.target.checked } })} />Show a line at the top</label>
        {r.banner.on && (['en', 'fr'] as const).map((l) => <Field key={l} id={`banner-${l}`} label={l === 'en' ? 'English' : 'French'} lang={l} maxLength={200} value={r.banner.text[l]} onChange={(e) => setR({ ...r, banner: { ...r.banner, text: { ...r.banner.text, [l]: e.target.value } } })} />)}
        {wrongBanner && <p className="problem">Write it in both languages.</p>}</section>
      <section><h2>Delivery and pickup</h2><div className="grid-3">{shop.delivery.zones.map((z) => <Field key={z.id} id={`fee-${z.id}`} label={`Fee, ${WORDS.en.checkout.zone[z.id]}`} hint={`Postal codes with ${z.prefixes.join(', ')}`} inputMode="decimal" value={fees[z.id]!} onChange={(e) => setFees({ ...fees, [z.id]: e.target.value })} problem={cents(fees[z.id]!) === null ? 'Type an amount, or 0.' : null} />)}
        <Field id="free-from" label="Free from" inputMode="decimal" value={free} onChange={(e) => setFree(e.target.value)} problem={cents(free) === null ? 'Type an amount.' : null} /></div>{both('pickup', 'Where and when to pick up', 300)}</section>
      <section><h2>Returns and reviews</h2><Field id="return-days" label="Days to ask for a return" hint={`0 switches returns off. At most ${shop.personalDataDays}, because orders are deleted then.`} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} problem={whole(days, shop.personalDataDays)} />{tick('reviews', 'Customers can write reviews')}</section>
      <section><h2>Stock</h2><Field id="low" label="Warn when this many are left" inputMode="numeric" value={low} onChange={(e) => setLow(e.target.value)} problem={whole(low, 1000)} /></section>
      <section><h2>Team</h2>{tick('staffRefunds', 'Staff may cancel paid orders and pay money back')}{tick('twoStepForTeam', 'Everyone in the team needs two-step sign-in')}</section>
      <p><button className="button" disabled={busy || Boolean(wrong)}>Save the settings</button></p>
    </form>
  )
}
