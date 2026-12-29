import { SavedList } from '../features/account/saved-list'
import { langOf } from '../lib/meta'
import { pageMetaOf, usePages } from '../lib/pages'
import '../ui/pages-more.css'
import type { Route } from './+types/saved'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/saved', 'saved')

export default function Saved() {
  return <main id="content" className="page narrow"><h1>{usePages().account.part.saved}</h1><SavedList /></main>
}
