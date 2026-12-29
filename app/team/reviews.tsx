import { useState } from 'react'
import { Sure, TextField, useAction } from '../ui/form'
import { useTeamContext } from './context'
import { Empty, Page, Problem, team, teamMeta, useTeam, when } from './kit'

export const meta = () => teamMeta('Reviews')
type Row = { id: string; product: string; name: string; stars: number; text: string; language: string; state: 'waiting' | 'shown' | 'hidden'; answer: string; created_at: number }
const STATE = { waiting: 'Waiting for you', shown: 'On the product page', hidden: 'Hidden' }

export default function Reviews() {
  const { data, error, reload } = useTeam<{ reviews: Row[] }>('/reviews')
  return (
    <Page title="Reviews" ready={Boolean(data)} error={error}>
      <p>Only people with a finished order can write one. Hide what is insulting, not about the product, or shows private details. Leave honest criticism: it is what makes the good ones believable.</p>
      {data?.reviews.length ? <ul className="inbox">{data.reviews.map((r) => <Review key={r.id + r.state + r.answer} r={r} onDone={() => void reload()} />)}</ul> : <Empty>No reviews yet.</Empty>}
    </Page>
  )
}
function Review({ r, onDone }: { r: Row; onDone: () => void }) {
  const { refresh } = useTeamContext()
  const [answer, setAnswer] = useState(r.answer)
  const { busy, error, run } = useAction()
  const [sure, setSure] = useState(false)
  const set = (state: 'shown' | 'hidden') => void run(async () => { await team(`/reviews/${r.id}`, { state, answer: answer.trim() }); void refresh(); onDone() })
  return (
    <li className={r.state === 'waiting' ? 'is-open' : ''}><p><strong>{r.product}</strong>, {r.stars} of 5 stars, {r.name} <span className="quiet">{when(r.created_at)}, {STATE[r.state]}</span></p><p lang={r.language}>{r.text}</p>
      <TextField id={`reply-${r.id}`} label="Your public answer" optional rows={2} maxLength={1000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <Problem code={error} />
      <div className="row"><button type="button" className="button" disabled={busy} onClick={() => set('shown')}>{r.state === 'shown' ? 'Save the answer' : 'Show it'}</button>
        {r.state !== 'hidden' && <button type="button" className="button is-quiet" disabled={busy} onClick={() => set('hidden')}>Hide it</button>}
        <button type="button" className="plain is-danger" disabled={busy} onClick={() => setSure(true)}>Delete it</button></div>
      <Sure open={sure} title="Delete this review?" text="Do this when the writer asks for it. This cannot be undone." yes="Delete it" no="Keep it" busy={busy} onNo={() => setSure(false)} onYes={() => { setSure(false); void run(async () => { await team(`/reviews/${r.id}/delete`, {}); void refresh(); onDone() }) }} /></li>
  )
}
