import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '../lib/browser'
import { TextField, useAction } from '../ui/form'
import { useTeamContext } from './context'
import { Page, Problem, team, teamMeta, TOPIC, useTeam, when } from './kit'

export const meta = () => teamMeta('Message')
type Data = { thread: { id: string; name: string; email: string; topic: string; order_number: string | null; state: string; language: string; account_id: string | null }; messages: { id: number; from_team: 0 | 1; who: string; text: string; created_at: number }[]; order: string | null }

export default function Message() {
  const id = useQuery()[0].get('id')
  const { data, setData, error: loadError } = useTeam<Data>(id && `/messages/${encodeURIComponent(id)}`)
  const { today, refresh } = useTeamContext()
  const [text, setText] = useState('')
  const { busy, error, run } = useAction()
  const back = <Link to="/staff/messages">All messages</Link>
  if (!data) return <Page title="Message" back={back} ready={false} error={loadError} />
  const { thread: t, messages } = data
  const post = (body: object) => run(async () => { setData(await team<Data>(`/messages/${t.id}`, body)); void refresh() })
  return (
    <Page title={t.name} back={back}>
      <p>{TOPIC[t.topic]}{t.order_number && <>, order {data.order ? <Link to={`/staff/order?id=${data.order}`}>{t.order_number}</Link> : `${t.order_number} (not found)`}</>}. <a href={`mailto:${t.email}`}>{t.email}</a>{t.account_id && <>, <Link to={`/staff/customer?id=${t.account_id}`}>customer account</Link></>}</p>
      <p className="notice">Anyone can type any name here. Before you tell someone about an order or change a password, make sure it is really that person.</p>
      <ol className="talk">{messages.map((m) => <li key={m.id} className={m.from_team ? 'is-team' : ''}><p><strong>{m.who}</strong> <span className="quiet">{when(m.created_at)}</span></p><p className="talk-text">{m.text}</p></li>)}</ol>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (text.trim().length > 1) void post({ text: text.trim() }).then((ok) => { if (ok) setText((now) => (now === text ? '' : now)) }) }}>
        <TextField id="answer" label={`Your answer (${t.language === 'fr' ? 'this person uses the French shop' : 'this person uses the English shop'})`} value={text} onChange={(e) => setText(e.target.value)} hint={today?.email ? 'It appears on their page, and they get an email.' : 'It appears on their page. The email service is not connected, so they have to look themselves.'} />
        <Problem code={error} />
        <div className="row"><button className="button" disabled={busy || text.trim().length < 2}>Send the answer</button>
          <button type="button" className="plain" disabled={busy} onClick={() => void post({ close: t.state !== 'closed' })}>{t.state === 'closed' ? 'Open it again' : 'Finish without an answer'}</button></div>
      </form>
    </Page>
  )
}
