import { useState } from 'react'
import { Field, Sure, useAction } from '../ui/form'
import { looksLikeEmail } from '../features/account/sign-in-form'
import { Page, Problem, team, teamMeta, useTeam, when } from './kit'
import { LinkOnce } from './link-once'

export const meta = () => teamMeta('Team')
type Person = { id: string; name: string; email: string; role: 'staff' | 'owner'; active: 0 | 1; totp_on: 0 | 1; ready: 0 | 1; seen_at: number }
type Handed = { link: string | null; name: string }

export default function People() {
  const { data, error: loadError, reload } = useTeam<{ people: Person[]; me: string }>('/people')
  const { busy, error, run } = useAction()
  const [handed, setHanded] = useState<Handed | null>(null)
  const [off, setOff] = useState<Person | null>(null)
  const step = (p: Person, name: string) => void run(async () => {
    const r = await team<{ link?: string | null }>(`/people/${p.id}`, { step: name })
    if (name === 'link') setHanded({ link: r.link ?? null, name: p.name })
    await reload()
  })
  return (
    <Page title="Team" ready={Boolean(data)} error={loadError}>
      <p>Staff handle orders, stock, returns, messages and reviews. Owners also change prices, codes, settings and the team, and see reports. Give every person their own access, so the activity list shows who did what.</p>
      <Problem code={error} />
      {handed && (handed.link ? <LinkOnce {...{ link: handed.link, name: handed.name }} /> : <p className="notice" role="status">The link is on its way to {handed.name} by email.</p>)}
      <div className="table is-stack"><table><thead><tr><th>Name</th><th>Role</th><th>Access</th><th>Two-step</th><th>Last seen</th><th><span className="hidden">Change</span></th></tr></thead>
        <tbody>{data?.people.map((p) => (
          <tr key={p.id}><td><strong>{p.name}</strong><br /><span className="quiet">{p.email}</span></td><td>{p.role === 'owner' ? 'Owner' : 'Staff'}</td><td data-label="Access">{!p.active ? 'Off' : p.ready ? 'On' : 'Invited'}</td><td data-label="Two-step">{p.totp_on ? 'On' : 'Off'}</td><td data-label="Last seen">{p.ready ? when(p.seen_at) : ''}</td>
            <td>{p.id === data.me ? <span className="quiet">You</span> : <span className="row">
              {p.active ? <button type="button" className="plain" disabled={busy} onClick={() => step(p, 'link')}>{p.ready ? 'New password link' : 'New invitation'}</button> : null}
              {p.active ? <button type="button" className="plain" disabled={busy} onClick={() => step(p, p.role === 'owner' ? 'staff' : 'owner')}>{p.role === 'owner' ? 'Make staff' : 'Make owner'}</button> : null}
              {p.totp_on ? <button type="button" className="plain" disabled={busy} onClick={() => step(p, 'two-step-off')}>Lost phone: two-step off</button> : null}
              {p.active ? <button type="button" className="plain is-danger" disabled={busy} onClick={() => setOff(p)}>Switch off</button> : <button type="button" className="plain" disabled={busy} onClick={() => step(p, 'on')}>Switch on</button>}</span>}</td></tr>))}</tbody></table></div>
      <Sure open={off !== null} title={`Switch off ${off?.name ?? ''}?`} text="This person is signed out everywhere at once and cannot come back in until you switch the access on again." yes="Switch off" no="Cancel" onNo={() => setOff(null)} onYes={() => { const p = off!; setOff(null); step(p, 'off') }} />
      <Invite onDone={(h) => { setHanded(h); void reload() }} />
    </Page>
  )
}
function Invite({ onDone }: { onDone: (h: Handed) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'staff' | 'owner'>('staff')
  const [checked, setChecked] = useState(false)
  const { busy, error, run } = useAction()
  const wrong = { name: !name.trim() && 'Type the name.', email: !looksLikeEmail(email) && 'Type a full email address.' }
  return (
    <section><h2>Invite someone</h2>
      <form className="stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        setChecked(true)
        if (wrong.name || wrong.email) return
        void run(async () => { const { link } = await team<{ link: string | null }>('/people', { name: name.trim(), email: email.trim(), role }); onDone({ link, name: name.trim() }); setName(''); setEmail(''); setRole('staff'); setChecked(false) })
      }}>
        <Field id="person-name" label="Name" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} problem={(checked && wrong.name) || null} />
        <Field id="person-email" type="email" label="Email address" maxLength={200} autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} problem={(checked && wrong.email) || null} />
        <div className="field"><label htmlFor="person-role">Role</label><select id="person-role" value={role} onChange={(e) => setRole(e.target.value as 'staff')}><option value="staff">Staff</option><option value="owner">Owner</option></select></div>
        <Problem code={error} /><p><button className="button" disabled={busy}>Invite</button></p></form></section>
  )
}
