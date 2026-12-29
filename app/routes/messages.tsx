import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ApiError, ask } from '../lib/api'
import { langOf } from '../lib/meta'
import { pageMetaOf, usePages } from '../lib/pages'
import { useShop } from '../lib/shop'
import { TextField, Trouble, useAction } from '../ui/form'
import { moment } from '../ui/show'
import '../ui/pages-more.css'
import type { Route } from './+types/messages'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/messages', 'messages')
type Thread = { topic: string; order: string | null; state: string; messages: { team: boolean; text: string; at: number }[] }

export default function Messages() {
  const { language } = useShop()
  const w = usePages()
  const t = w.messages
  const { hash } = useLocation()
  const [thread, setThread] = useState<Thread | null>(null)
  const [missing, setMissing] = useState(false)
  const [text, setText] = useState('')
  const { busy, error, setError, run } = useAction()
  const query = new URLSearchParams(hash.slice(1))
  const [id, key] = [query.get('id') ?? '', query.get('key') ?? '']
  const call = (init: RequestInit = {}) => ask<Thread>(`/messages/${encodeURIComponent(id)}`, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` } })
  useEffect(() => {
    let here = true
    if (!hash) { setMissing(true); return }
    setMissing(false)
    call().then((x) => { if (here) setThread(x) }, (e: unknown) => { if (here) { if (e instanceof ApiError && e.code === 'not-found') setMissing(true); else setError(e instanceof ApiError ? e.code : 'closed') } })
    return () => { here = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the link decides
  }, [hash])
  return (
    <main id="content" className="page narrow">
      <h1>{t.title}</h1>
      {missing ? <><p>{t.missing}</p><p><Link className="button" to={`/${language}/help#contact`}>{w.help.contact}</Link></p></>
        : !thread ? (error ? <Trouble code={error} /> : <p role="status">{w.form.wait}</p>) : (<>
          <p className="quiet">{w.help.topics[thread.topic]}{thread.order && `. ${t.order(thread.order)}`}</p>
          <ol className="talk">
            {thread.messages.map((m, i) => <li key={i} className={m.team ? 'is-team' : ''}><p><strong>{m.team ? t.team : t.you}</strong> <span className="quiet">{moment(language, m.at)}</span></p><p className="talk-text">{m.text}</p></li>)}
          </ol>
          {thread.state === 'open' && <p className="quiet">{t.waiting}</p>}
          <form className="stack" noValidate onSubmit={(e) => {
            e.preventDefault()
            if (text.trim().length < 2) { document.getElementById('reply')?.focus(); return }
            void run(async () => { setThread(await call({ method: 'POST', body: JSON.stringify({ text: text.trim() }) })); setText((now) => (now === text ? '' : now)) })
          }}>
            <TextField id="reply" label={t.reply} value={text} onChange={(e) => setText(e.target.value)} />
            <Trouble code={error} />
            <p><button className="button" disabled={busy}>{busy ? w.form.wait : t.button}</button></p>
          </form></>)}
    </main>
  )
}
