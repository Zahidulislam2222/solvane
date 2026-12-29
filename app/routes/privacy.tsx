import shop from '../../config/shop.json'
import site from '../../config/site.json'
import { langOf, pageMeta } from '../lib/meta'
import { useShop } from '../lib/shop'
import type { Route } from './+types/privacy'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '/privacy', 'privacy')

export default function Privacy() {
  const { words } = useShop()
  const t = words.privacy
  return (
    <main id="content" className="page narrow text">
      <h1>{t.title}</h1>
      <p className="quiet">{t.updated}</p>
      {t.body(shop.personalDataDays).map(([title, texts], i) => (
        <section key={title}><h2>{title}</h2>{texts.map((text) => <p key={text}>{text}</p>)}
          {i === 0 && <p><a href={`mailto:${site.contact}`}>{site.contact}</a></p>}</section>
      ))}
    </main>
  )
}
