import { Link } from 'react-router'
import { langOf, pageMeta } from '../lib/meta'
import { useShop } from '../lib/shop'
import type { Route } from './+types/lost'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '/lost', 'lost')
export default function Lost() {
  const { language, words } = useShop()
  return <main id="content" className="page narrow"><h1>{words.lost.title}</h1><p>{words.lost.text}</p><p><Link className="button" to={`/${language}`}>{words.lost.action}</Link></p></main>
}
