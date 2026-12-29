import site from '../../config/site.json'
import { langOf, pageMeta } from '../lib/meta'
import { useShop } from '../lib/shop'
import type { Route } from './+types/about'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '/about', 'about')

export default function About() {
  const { words } = useShop()
  const t = words.about
  return (
    <main id="content" className="page narrow text">
      <h1>{t.title}</h1>
      {t.body.map(([title, text]) => <section key={title}><h2>{title}</h2><p>{text}</p></section>)}
      <p><a href={site.portfolio}>{site.owner}</a>, <a href={`mailto:${site.contact}`}>{site.contact}</a></p>
    </main>
  )
}
