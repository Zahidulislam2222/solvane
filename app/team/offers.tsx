import { useState } from 'react'
import { Field, useAction } from '../ui/form'
import { cash, cents, dollars, Empty, Page, Problem, team, teamMeta, useRules, useTeam, when } from './kit'

export const meta = () => teamMeta('Offers and codes')
type Code = { code: string; kind: 'percent' | 'amount'; value: number; min: number; ends_at: number | null; max_uses: number | null; uses: number; active: 0 | 1 }

export default function Offers() {
  const { rules, busy, error, saved, save } = useRules()
  const { data, error: codesError, reload } = useTeam<{ codes: Code[] }>('/codes')
  const act = useAction()
  const state = (c: Code) => (!c.active ? 'Off' : c.ends_at && c.ends_at < Date.now() ? 'Over' : c.max_uses !== null && c.uses >= c.max_uses ? 'Used up' : 'On')
  return (
    <Page title="Offers and codes" ready={Boolean(rules && data)} error={error ?? codesError}>
      {rules && <TwoOffer key={JSON.stringify(rules.offer)} offer={rules.offer} busy={busy} onSave={(offer) => void save({ offer }, `offer ${offer.on ? cash(offer.price) : 'off'}`)} />}
      <Problem code={error} /><p role="status">{saved && 'Saved. The shop shows it now.'}</p>
      <section><h2>Discount codes</h2><p>A code is taken off after the two sunglasses offer. It can be used by anyone who knows it.</p>
        <Problem code={act.error} />
        {data?.codes.length ? <div className="table is-stack"><table><thead><tr><th>Code</th><th>Takes off</th><th>From</th><th>Until</th><th className="num">Used</th><th>State</th><th><span className="hidden">Change</span></th></tr></thead>
          <tbody>{data.codes.map((c) => <tr key={c.code}><td><strong>{c.code}</strong></td><td data-label="Takes off">{c.kind === 'percent' ? `${c.value}%` : cash(c.value)}</td><td data-label="From">{c.min ? cash(c.min) : 'any amount'}</td><td data-label="Until">{c.ends_at ? when(c.ends_at) : 'no end'}</td><td className="num" data-label="Used">{c.uses}{c.max_uses !== null && ` of ${c.max_uses}`}</td><td data-label="State">{state(c)}</td>
            <td><button type="button" className="plain" disabled={act.busy} aria-label={`${c.active ? 'Switch off' : 'Switch on'} ${c.code}`} onClick={() => void act.run(async () => { await team(`/codes/${encodeURIComponent(c.code)}`, { active: !c.active }); await reload() })}>{c.active ? 'Switch off' : 'Switch on'}</button></td></tr>)}</tbody></table></div> : <Empty>No codes yet.</Empty>}</section>
      <NewCode onDone={() => void reload()} />
    </Page>
  )
}
function TwoOffer({ offer, busy, onSave }: { offer: { on: boolean; price: number }; busy: boolean; onSave: (o: { on: boolean; price: number }) => void }) {
  const [on, setOn] = useState(offer.on)
  const [price, setPrice] = useState(dollars(offer.price))
  const n = cents(price)
  const wrong = n === null || n < 100 ? 'Type a price of at least 1.00.' : null
  return (
    <section><h2>Two sunglasses offer</h2>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!wrong) onSave({ on, price: n! }) }}>
        <label className="tick"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />Any two sunglasses for one price</label>
        <Field id="offer-price" label="Price for two, before tax" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} problem={wrong} />
        <p><button className="button" disabled={busy || Boolean(wrong)}>Save the offer</button></p></form></section>
  )
}
function NewCode({ onDone }: { onDone: () => void }) {
  const START = { code: '', kind: 'percent' as 'percent' | 'amount', value: '10', min: '0', ends: '', uses: '' }
  const [form, setForm] = useState(START)
  const [checked, setChecked] = useState(false)
  const [done, setDone] = useState('')
  const { busy, error, run } = useAction()
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  const code = form.code.toUpperCase().replace(/\s/g, '')
  const value = form.kind === 'percent' ? (/^\d{1,2}$/.test(form.value.trim()) ? Number(form.value) : null) : cents(form.value)
  const min = cents(form.min)
  const uses = form.uses.trim() === '' ? null : Number(form.uses)
  // The last day counts in full, in the shop's own time zone or close to it: until 5:00 UTC of the next day.
  const ends = form.ends ? Date.parse(`${form.ends}T00:00:00Z`) + 29 * 3_600_000 : null
  const wrong = {
    code: !/^[A-Z0-9-]{3,20}$/.test(code) && '3 to 20 letters, numbers or dashes.', value: (value === null || value < 1 || (form.kind === 'percent' && value > 90)) && (form.kind === 'percent' ? 'From 1 to 90.' : 'Type an amount.'),
    min: min === null && 'Type an amount, or 0.', uses: uses !== null && !(Number.isInteger(uses) && uses > 0) && 'A whole number, or empty.', ends: ends !== null && ends < Date.now() && 'This day is over.',
  }
  const say = (k: keyof typeof wrong) => (checked && wrong[k]) || null
  return (
    <section><h2>Make a code</h2>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        setChecked(true)
        if (Object.values(wrong).some(Boolean)) return
        void run(async () => { await team('/codes', { code, kind: form.kind, value, min, ends_at: ends, max_uses: uses }); setDone(`${code} works now.`); setForm(START); setChecked(false); onDone() })
      }}>
        <div className="grid-3">
          <Field id="code-code" label="Code" autoComplete="off" autoCapitalize="characters" maxLength={20} value={form.code} onChange={set('code')} problem={say('code')} />
          <div className="field"><label htmlFor="code-kind">Takes off</label><select id="code-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'percent' })}><option value="percent">Percent</option><option value="amount">Dollars</option></select></div>
          <Field id="code-value" label={form.kind === 'percent' ? 'How many percent' : 'How many dollars'} inputMode="decimal" value={form.value} onChange={set('value')} problem={say('value')} />
          <Field id="code-min" label="From this amount of products" inputMode="decimal" value={form.min} onChange={set('min')} problem={say('min')} />
          <Field id="code-ends" type="date" label="Last day" optional value={form.ends} onChange={set('ends')} problem={say('ends')} />
          <Field id="code-uses" label="How often in total" optional inputMode="numeric" value={form.uses} onChange={set('uses')} problem={say('uses')} />
        </div>
        <Problem code={error} /><div className="row"><button className="button" disabled={busy}>Make the code</button><span role="status">{done}</span></div></form></section>
  )
}
