import { useAction } from '../ui/form'
import { Empty, Page, Problem, team, teamMeta, useTeam, when } from './kit'
import { ACTION } from './words'

export const meta = () => teamMeta('Activity')
type Data = { activity: { id: number; at: number; who: string; action: string; subject: string; detail: string }[]; more: number | null }

export default function Activity() {
  const { data, setData, error } = useTeam<Data>('/activity')
  const more = useAction()
  return (
    <Page title="Activity" ready={Boolean(data)} error={error}>
      <p>Who changed what. Kept for 180 days. Nobody can edit this list.</p><Problem code={more.error} />
      {data?.activity.length ? <div className="table"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>About</th></tr></thead>
        <tbody>{data.activity.map((a) => <tr key={a.id}><td>{when(a.at)}</td><td>{a.who}</td><td>{ACTION[a.action] ?? a.action}</td><td>{[a.subject, a.detail].filter(Boolean).join(': ')}</td></tr>)}</tbody></table></div> : <Empty>Nothing yet.</Empty>}
      {data?.more && <p><button type="button" className="button is-quiet" disabled={more.busy} onClick={() => void more.run(async () => { const next = await team<Data>(`/activity?before=${data.more}`); setData({ activity: [...data.activity, ...next.activity], more: next.more }) })}>Show more</button></p>}
    </Page>
  )
}
