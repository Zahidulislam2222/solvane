import { live } from '../../shared/live'
import { langOf } from '../lib/meta'
import { pageMetaOf, usePages } from '../lib/pages'
import type { Route } from './+types/terms'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/terms', 'terms')

export default function Terms() {
  const t = usePages().terms
  return (
    <main id="content" className="page narrow text">
      <h1>{t.title}</h1>
      {t.body({ days: live().rules.returnDays }).map(([title, texts]) => <section key={title}><h2>{title}</h2>{texts.map((x) => <p key={x}>{x}</p>)}</section>)}
    </main>
  )
}
