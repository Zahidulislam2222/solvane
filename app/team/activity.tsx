import { Link } from 'react-router'
import { useShop } from '../lib/shop'
import { useAction } from '../ui/form'
import { Empty, Page, Problem, team, teamMeta, useTeam, when } from './kit'
import { aboutOf, ACTION, whoOf, type Entry } from './words'

export const meta = () => teamMeta('Activity')
type Data = { activity: (Entry & { id: number; at: number })[]; more: number | null }

export default function Activity() {
  // Names of the owner's own products may arrive after the list.
  useShop()
  const { data, setData, error } = useTeam<Data>('/activity')
  const more = useAction()
  return (
    <Page title="Activity" ready={Boolean(data)} error={error}>
      <p>Who changed what. Kept for 180 days. Nobody can edit this list.</p><Problem code={more.error} />
      {data?.activity.length ? <div className="table is-stack"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>About</th></tr></thead>
        <tbody>{data.activity.map((a) => <tr key={a.id}><td>{when(a.at)}</td><td>{whoOf(a)}</td><td>{ACTION[a.action] ?? a.action}</td><td><About entry={a} /></td></tr>)}</tbody></table></div> : <Empty>Nothing yet.</Empty>}
      {data?.more && <p><button type="button" className="button is-quiet" disabled={more.busy} onClick={() => void more.run(async () => { const next = await team<Data>(`/activity?before=${data.more}`); setData({ activity: [...data.activity, ...next.activity], more: next.more }) })}>Show more</button></p>}
    </Page>
  )
}
function About({ entry }: { entry: Entry }) {
  const { text, link } = aboutOf(entry)
  return link ? <Link to={link}>{text}</Link> : text
}
