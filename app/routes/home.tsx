import { langOf, pageMeta } from '../lib/meta'
import type { Route } from './+types/home'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '', 'home')
/** The wall itself is drawn by shop.tsx, because it stays while a product is open. */
export default function Home() { return null }
