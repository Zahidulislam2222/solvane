import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQuery } from '../lib/browser'
import { Sure, useAction } from '../ui/form'
import { useTeamContext } from './context'
import { Empty, Page, Problem, team, teamMeta, TOPIC, useTeam, when, type OrderSummary } from './kit'
import { LinkOnce } from './link-once'
import { OrderTable } from './order-table'

export const meta = () => teamMeta('Customer')
type Data = {
  customer: { id: string; name: string; email: string; confirmed: boolean; phone: string | null; street: string | null; unit: string | null; city: string | null; postal: string | null; language: string; active: 0 | 1; twoStep: 0 | 1; created_at: number; seen_at: number }
  orders: OrderSummary[]; threads: { id: string; topic: string; state: string; changed_at: number }[]
}

export default function Customer() {
  const id = useQuery()[0].get('id')
  const { data, error: loadError, reload } = useTeam<Data>(id && `/customers/${encodeURIComponent(id)}`)
  const { me, today } = useTeamContext()
  const navigate = useNavigate()
  const { busy, error, run } = useAction()
  const [link, setLink] = useState<{ link: string | null } | null>(null)
  const [erase, setErase] = useState(false)
  const [two, setTwo] = useState(false)
  const back = <Link to="/staff/customers">All customers</Link>
  if (!data) return <Page title="Customer" back={back} ready={false} error={loadError} />
  const { customer: c } = data
  const owner = me.role === 'owner'
  return (
    <Page title={c.name} back={back} tools={c.active ? undefined : <span className="tag is-needs_owner">Locked</span>}>
      <Problem code={error} />
      <div className="two">
        <section><h2>Contact</h2><p><a href={`mailto:${c.email}`}>{c.email}</a>{!c.confirmed && today?.email && <span className="quiet"> (not confirmed yet)</span>}{c.phone && <><br />{c.phone}</>}</p>
          {c.street && <address>{[c.street, c.unit].filter(Boolean).join(', ')}<br />{c.city} {c.postal}</address>}
          <p className="quiet">Uses the {c.language === 'fr' ? 'French' : 'English'} shop. Two-step sign-in {c.twoStep ? 'on' : 'off'}.<br />Account since {when(c.created_at)}, last seen {when(c.seen_at)}</p></section>
        <section><h2>Help with the account</h2>
          {link?.link ? <LinkOnce link={link.link} name={c.name} /> : link ? <p role="status">The link is on its way to {c.email}.</p> : (today?.email || owner)
            ? <><p>For someone who cannot get in. Make sure it is really that person.</p><p><button type="button" className="button is-quiet" disabled={busy} onClick={() => void run(async () => setLink(await team(`/customers/${c.id}/password-link`, {})))}>{today?.email ? 'Send a link for a new password' : 'Make a link for a new password'}</button></p></>
            : <p>Ask an owner for a link to a new password. The email service is not connected, so the link has to be handed over.</p>}
          <p><button type="button" className="plain" disabled={busy} onClick={() => void run(async () => { await team(`/customers/${c.id}/active`, { active: !c.active }); await reload() })}>{c.active ? 'Lock the account' : 'Unlock the account'}</button>
            {owner && Boolean(c.twoStep) && <button type="button" className="plain" disabled={busy} onClick={() => setTwo(true)}>Turn off two-step sign-in</button>}
            {owner && <button type="button" className="plain is-danger" onClick={() => setErase(true)}>Erase this person</button>}</p>
          <Sure open={two} title={`Turn off two-step sign-in for ${c.name}?`} text="Only when this person lost the phone and the recovery codes, and you are sure who asks. After that the password alone opens the account. The customer gets an email about it." yes="Turn it off" no="Cancel" busy={busy} onNo={() => setTwo(false)} onYes={() => { setTwo(false); void run(async () => { await team(`/customers/${c.id}/two-step-off`, {}); await reload() }) }} />
          <Sure open={erase} title={`Erase ${c.name}?`} text={c.confirmed ? 'The account, messages and reviews, and the name and address on finished orders are deleted. This cannot be undone.' : `The account and what belongs to it are deleted. Nobody has confirmed yet that ${c.email} belongs to this person, so orders and messages made without the account stay. To delete those too, use the form at the end of the customer list. This cannot be undone.`} yes="Erase" no="Cancel" busy={busy} onNo={() => setErase(false)} onYes={() => { setErase(false); void run(async () => { await team(`/customers/${c.id}/erase`, {}); await navigate('/staff/customers') }) }} /></section>
      </div>
      <section><h2>Orders</h2>{data.orders.length ? <OrderTable orders={data.orders} /> : <Empty>None in the last 30 days.</Empty>}</section>
      <section><h2>Messages</h2>{data.threads.length ? <ul className="history">{data.threads.map((t) => <li key={t.id}><Link to={`/staff/message?id=${t.id}`}>{TOPIC[t.topic]}</Link> <span className="quiet">{when(t.changed_at)}</span></li>)}</ul> : <Empty>None.</Empty>}</section>
    </Page>
  )
}
