import { Link } from 'react-router'
import { Empty, Page, teamMeta, TOPIC, useTeam, when } from './kit'

export const meta = () => teamMeta('Messages')
type Row = { id: string; name: string; email: string; topic: string; order_number: string | null; state: string; changed_at: number; last: string }
const STATE: Record<string, string> = { open: 'To answer', answered: 'Answered', closed: 'Finished' }

export default function Messages() {
  const { data, error } = useTeam<{ threads: Row[] }>('/messages')
  return (
    <Page title="Messages" ready={Boolean(data)} error={error}>
      {data?.threads.length ? (
        <ul className="inbox">{data.threads.map((t) => (
          <li key={t.id} className={t.state === 'open' ? 'is-open' : ''}><Link to={`/staff/message?id=${t.id}`}><strong>{t.name}</strong></Link>
            <p>{TOPIC[t.topic]}{t.order_number && ` ${t.order_number}`}: {t.last}</p><p className="quiet">{STATE[t.state]}, {when(t.changed_at)}</p></li>))}</ul>
      ) : <Empty>No messages yet.</Empty>}
    </Page>
  )
}
